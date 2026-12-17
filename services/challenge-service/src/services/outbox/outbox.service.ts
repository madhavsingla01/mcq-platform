import mongoose from 'mongoose';
import type { ClientSession, FilterQuery, InferSchemaType, Types } from 'mongoose';
import crypto from 'node:crypto';

const outboxEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    eventType: { type: String, required: true, index: true },
    version: { type: String, default: '1.0.0' },
    producer: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
    traceId: { type: String },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ['pending', 'processing', 'published', 'failed'],
      default: 'pending',
      index: true,
    },
    retryCount: { type: Number, default: 0 },
    nextRetryAt: { type: Date, default: Date.now, index: true },
    leaseId: { type: String },
    publishedAt: { type: Date },
    lastError: { type: String },
  },
  {
    timestamps: true,
    collection: 'outbox_events',
  }
);

outboxEventSchema.index({ producer: 1, status: 1, nextRetryAt: 1 });

type OutboxFields = Omit<InferSchemaType<typeof outboxEventSchema>, 'data'> & { data: unknown };
export const OutboxEvent = mongoose.modelNames().includes('OutboxEvent')
  ? mongoose.model<OutboxFields>('OutboxEvent') : mongoose.model<OutboxFields>('OutboxEvent', outboxEventSchema);

const ANALYTICS_SERVICE_URL = process.env.ANALYTICS_SERVICE_URL || 'http://127.0.0.1:5015';
const PRODUCER = 'challenge-service';
const ownedEvents = { producer: PRODUCER, eventType: 'challenge.created.v1' };
let workerIntervalId: NodeJS.Timeout | null = null;

interface StageEvent {
  eventType: 'challenge.created.v1';
  producer?: string;
  data: {
    challengeId: string; creatorId: string; title: string; category: string; difficulty: string;
    durationMinutes: number; deadlineAt: string; accessType: 'public' | 'invite_only';
    totalQuestions: number; totalMarks: number; tags: string[]; createdAt: string;
  };
  traceId?: string;
  eventId?: string;
  session?: ClientSession | null;
  strict?: boolean;
  deferPublish?: boolean;
}

export async function stageOutboxEvent({
  eventType,
  producer = 'challenge-service',
  data,
  traceId,
  eventId = crypto.randomUUID(),
  session = null,
  strict = false,
  deferPublish = false,
}: StageEvent) {
  try {
    const envelope = {
      eventId,
      eventType,
      version: '1.0.0',
      producer,
      timestamp: new Date(),
      traceId: traceId || `trace_${crypto.randomUUID()}`,
      data,
      status: 'pending',
      retryCount: 0,
      nextRetryAt: new Date(),
    };

    let doc;
    if (session) {
      [doc] = await OutboxEvent.create([envelope], { session });
    } else {
      doc = await OutboxEvent.create(envelope);
    }

    if (!deferPublish) setImmediate(() => {
      if (doc?._id) {
        publishOutboxEvent(doc._id).catch(() => {});
      }
    });

    return doc;
  } catch (error) {
    if (strict) throw error;
    console.error(`[Outbox] Failed to stage event ${eventType}:`, error instanceof Error ? error.message : 'Unknown error');
    return null;
  }
}

export async function publishOutboxEvent(outboxId: Types.ObjectId | string) {
  const credential = process.env.ANALYTICS_INGEST_KEY;
  if (!credential) return;

  const leaseId = crypto.randomUUID();
  const claim = { _id: outboxId, leaseId, status: 'processing' };
  try {
    const event = await OutboxEvent.findOneAndUpdate(
      { _id: outboxId, ...dueEvents(new Date()) },
      { $set: { status: 'processing', leaseId, nextRetryAt: new Date(Date.now() + 30_000) } },
      { new: true },
    );
    if (!event) return;

    const payload = {
      eventId: event.eventId,
      eventType: event.eventType,
      version: event.version,
      producer: PRODUCER,
      timestamp: event.timestamp.toISOString(),
      traceId: event.traceId,
      data: event.data,
    };

    let status;
    try {
      const response = await fetch(`${ANALYTICS_SERVICE_URL}/api/v1/analytics/events/ingest`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${credential}` },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });
      status = response.status;
      await response.body?.cancel().catch(() => {});
    } catch {
      // A timeout can happen after Analytics commits the event. Retry its original ID.
    }

    if (status === 200) {
      await OutboxEvent.updateOne(claim, {
        $set: { status: 'published', publishedAt: new Date(), lastError: null },
        $unset: { leaseId: 1 },
      });
      return;
    }

    const retryCount = (event.retryCount || 0) + 1;
    const terminal = status !== undefined && [400, 409, 413, 422].includes(status);
    const backoffMs = Math.min(60_000, 1000 * 2 ** Math.min(retryCount, 6)) + Math.random() * 500;
    await OutboxEvent.updateOne(claim, {
      $set: {
        status: terminal ? 'failed' : 'pending',
        retryCount,
        nextRetryAt: new Date(Date.now() + backoffMs),
        lastError: status === undefined ? 'Analytics delivery unavailable' : `HTTP ${status}`,
      },
      $unset: { leaseId: 1 },
    });
  } catch {
    // A failed queue update leaves the claim available for recovery after expiry.
    console.error('[Outbox] Failed to update Analytics delivery state');
  }
}

function dueEvents(now: Date): FilterQuery<OutboxFields> {
  return {
    ...ownedEvents,
    status: { $in: ['pending', 'processing'] },
    nextRetryAt: { $lte: now },
  };
}

export async function processOutboxQueue(batchSize = 20) {
  if (!process.env.ANALYTICS_INGEST_KEY) return;
  try {
    const events = await OutboxEvent.find(dueEvents(new Date()))
      .select('_id')
      .sort({ nextRetryAt: 1, _id: 1 })
      .limit(batchSize);
    for (const event of events) await publishOutboxEvent(event._id);
  } catch {
    console.error('[OutboxWorker] Failed to read due Analytics events');
  }
}

export function startOutboxWorker(intervalMs = 5000) {
  if (workerIntervalId) return;
  workerIntervalId = setInterval(() => {
    processOutboxQueue().catch(() => {});
  }, intervalMs);
  workerIntervalId.unref();
}

export function stopOutboxWorker() {
  if (workerIntervalId) {
    clearInterval(workerIntervalId);
    workerIntervalId = null;
  }
}
