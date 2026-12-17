import { mongo } from 'mongoose';
import { connectDB, disconnectDB, supportsAnalyticsTransactions } from '../config/db.js';
import { initializeAnalyticsModels } from '../models/index.js';
import { fingerprintAnalyticsEvent, recordAnalyticsEvent } from '../services/event-ingestion.service.js';
import { IngestionEnvelopeSchema } from '../validators/events.validator.js';

async function replay(sourceUri: string, targetUri: string) {
  const source = new mongo.MongoClient(sourceUri, { serverSelectionTimeoutMS: 5000 });
  const target = new mongo.MongoClient(targetUri);
  const sourceDb = source.db();
  const targetName = target.db().databaseName;
  if (sourceDb.databaseName === targetName || !/^quizfocus_analytics_replay_[a-z0-9_]+$/.test(targetName)) {
    throw new Error('Replay requires a separate Analytics rebuild database');
  }

  const session = source.startSession({ snapshot: true });
  try {
    await source.connect();
    await connectDB(targetUri);
    if (!supportsAnalyticsTransactions()) throw new Error('Replay storage requires transactions');
    await initializeAnalyticsModels();

    const summary = { replayed: 0, duplicates: 0, skippedUnverified: 0 };
    const events = sourceDb.collection('analytics_events')
      .find({}, { session })
      .sort({ timestamp: 1, _id: 1 })
      .batchSize(100);
    for await (const raw of events) {
      const event = IngestionEnvelopeSchema.safeParse({
        eventId: raw.eventId,
        eventType: raw.eventType,
        version: raw.version,
        timestamp: raw.timestamp instanceof Date ? raw.timestamp.toISOString() : raw.timestamp,
        producer: raw.producer,
        traceId: raw.traceId,
        data: raw.data,
      });
      if (!event.success) {
        summary.skippedUnverified += 1;
        continue;
      }
      const receipt = await sourceDb.collection('processed_events').findOne({
        eventId: event.data.eventId, status: 'processed',
      }, { projection: { fingerprint: 1 }, session });
      if (receipt?.fingerprint !== fingerprintAnalyticsEvent(event.data)) {
        summary.skippedUnverified += 1;
        continue;
      }

      const result = await recordAnalyticsEvent(event.data);
      if (result.duplicate) summary.duplicates += 1;
      else summary.replayed += 1;
    }
    return summary;
  } finally {
    await session.endSession();
    await Promise.all([source.close(), disconnectDB()]);
  }
}

const sourceUri = process.env.ANALYTICS_REPLAY_SOURCE_URI;
const targetUri = process.env.ANALYTICS_REPLAY_TARGET_URI;
if (!sourceUri || !targetUri) {
  console.error('Set ANALYTICS_REPLAY_SOURCE_URI and ANALYTICS_REPLAY_TARGET_URI.');
  process.exitCode = 1;
} else {
  try {
    console.log(JSON.stringify(await replay(sourceUri, targetUri), null, 2));
  } catch {
    console.error('Unable to replay Analytics events. Check storage configuration and permissions.');
    process.exitCode = 1;
  }
}
