import { createHash } from 'node:crypto';
import mongoose, { mongo } from 'mongoose';
import { AppError } from '../middleware/error.middleware.js';
import { AnalyticsEvent, ProcessedEvent } from '../models/index.js';
import type { IngestionEnvelope } from '../validators/events.validator.js';
import { aggregationService } from './aggregation.service.js';
import { supportsAnalyticsTransactions } from '../config/db.js';

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map(key => [key, sortJson(Reflect.get(value, key))]),
    );
  }
  return value;
}

export function fingerprintAnalyticsEvent(event: IngestionEnvelope): string {
  return createHash('sha256').update(JSON.stringify(sortJson({
    ...event,
    timestamp: new Date(event.timestamp).toISOString(),
    traceId: undefined,
  }))).digest('hex');
}

export async function recordAnalyticsEvent(event: IngestionEnvelope): Promise<{ duplicate: boolean }> {
  if (!supportsAnalyticsTransactions()) {
    throw new AppError('Analytics storage is unavailable', 503);
  }

  const timestamp = new Date(event.timestamp);
  const fingerprint = fingerprintAnalyticsEvent(event);
  const { eventId, eventType, producer, traceId, version, data } = event;
  const key = { eventId };

  // The driver retries transient transaction errors. A concurrent upsert can
  // also raise a duplicate key error without a retry label.
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await mongoose.connection.transaction(async session => {
        const processed = await ProcessedEvent.findOne(key).session(session).lean();
        if (processed?.status === 'processed' || processed?.status === 'duplicate') {
          if (processed.fingerprint && processed.fingerprint !== fingerprint) {
            throw new AppError('Analytics event ID already identifies a different event', 409);
          }
          if (!processed.fingerprint && !(await AnalyticsEvent.exists(key).session(session))) {
            throw new AppError('Analytics event requires historical reconciliation', 409);
          }
          return { duplicate: true };
        }
        if (await AnalyticsEvent.exists(key).session(session)) {
          // Pre-transaction failures could leave a raw event and partial counters.
          throw new AppError('Analytics event requires historical reconciliation', 409);
        }

        const creatorId = typeof data.creatorId === 'string' ? data.creatorId :
          typeof data.sellerId === 'string' ? data.sellerId : undefined;
        await new AnalyticsEvent({
          eventId, eventType, version, timestamp, producer, traceId, creatorId,
          quizId: typeof data.quizId === 'string' ? data.quizId : undefined,
          challengeId: typeof data.challengeId === 'string' ? data.challengeId : undefined,
          data,
          receivedAt: new Date(),
        }).save({ session });
        await aggregationService.processEvent(event, session);
        await ProcessedEvent.updateOne(key, {
          $set: { eventType, producer, traceId, fingerprint, processedAt: new Date(), status: 'processed' },
        }, { session, upsert: true });
        return { duplicate: false };
      }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
    } catch (error) {
      if (!(error instanceof mongo.MongoServerError) || error.code !== 11000 || attempt >= 4) throw error;
    }
  }
}
