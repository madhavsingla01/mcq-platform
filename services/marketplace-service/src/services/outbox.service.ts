import mongoose, { Schema, type Document, type Model } from 'mongoose';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { MarketplaceNotificationEvent } from '@quizfocus/contracts/v1/marketplace.js';

export interface IOutboxEvent extends Document {
  _id: mongoose.Types.ObjectId;
  eventId: string;
  eventType: string;
  version: string;
  producer: string;
  timestamp: Date;
  traceId?: string;
  data: Record<string, unknown>;
  status: 'pending' | 'processing' | 'published' | 'failed';
  retryCount: number;
  nextRetryAt: Date;
  leaseId?: string;
  publishedAt?: Date;
  lastError?: string;
  createdAt: Date;
  updatedAt: Date;
}

const outboxEventSchema = new Schema<IOutboxEvent>(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    eventType: { type: String, required: true, index: true },
    version: { type: String, default: '1.0.0' },
    producer: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
    traceId: { type: String },
    data: { type: Schema.Types.Mixed, required: true },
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

export const OutboxEvent: Model<IOutboxEvent> =
  mongoose.models.OutboxEvent || mongoose.model<IOutboxEvent>('OutboxEvent', outboxEventSchema);

const ANALYTICS_SERVICE_URL = process.env.ANALYTICS_SERVICE_URL || 'http://127.0.0.1:5015';
const PRODUCER = 'marketplace-service';
const notificationTypes = ['marketplace.moderation.v1', 'marketplace.commerce.v1', 'marketplace.seller.v1'];
async function notificationAccepted(response: globalThis.Response): Promise<boolean> {
  if (!response.body) return false;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2048) return false;
      chunks.push(chunk.value);
    }
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return Boolean(body && typeof body === 'object' && 'success' in body && body.success === true);
  } finally { await reader.cancel(); }
}
const ownedEvents = { producer: PRODUCER };
let workerIntervalId: NodeJS.Timeout | null = null;

export interface StageOutboxEventOptions {
  eventType: string;
  producer?: string;
  data: Record<string, unknown>;
  traceId?: string;
  eventId?: string;
  session?: mongoose.ClientSession | null;
}

export async function stageOutboxEvent({
  eventType,
  producer = 'marketplace-service',
  data,
  traceId,
  eventId = crypto.randomUUID(),
  session = null,
}: StageOutboxEventOptions): Promise<IOutboxEvent | null> {
  try {
    const envelope = {
      eventId,
      eventType,
      version: '1.0.0',
      producer,
      timestamp: new Date(),
      traceId: traceId || `trace_${crypto.randomUUID()}`,
      data,
      status: 'pending' as const,
      retryCount: 0,
      nextRetryAt: new Date(),
    };

    let doc: IOutboxEvent | undefined;
    if (session) {
      [doc] = await OutboxEvent.create([envelope], { session });
    } else {
      doc = await OutboxEvent.create(envelope);
    }

    setImmediate(() => {
      if (doc?._id) {
        publishOutboxEvent(doc._id).catch(() => {});
      }
    });

    return doc ?? null;
  } catch (error) {
    console.error(`[Outbox] Failed to stage event ${eventType}:`, error instanceof Error ? error.name : 'UnknownError');
    return null;
  }
}

export async function publishOutboxEvent(outboxId: mongoose.Types.ObjectId | string): Promise<void> {
  const credential = process.env.ANALYTICS_INGEST_KEY;
  const queued = await OutboxEvent.findById(outboxId).select('eventType').lean();
  const notification = notificationTypes.includes(queued?.eventType ?? '');
  if (!notification && !credential) return;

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
      let url = `${ANALYTICS_SERVICE_URL}/api/v1/analytics/events/ingest`;
      let authorization = `Bearer ${credential}`;
      let body = JSON.stringify(payload);
      if (notification) {
        const message = MarketplaceNotificationEvent.parse({ eventId: event.eventId, eventType: event.eventType,
          producer: PRODUCER, version: event.version, timestamp: event.timestamp.toISOString(), data: event.data });
        const origin = new URL(process.env.SOCIAL_FEED_SERVICE_URL || 'http://127.0.0.1:5010');
        if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Invalid notification service origin');
        const secret = process.env.MARKETPLACE_NOTIFICATION_SIGNING_KEY;
        if (!secret || Buffer.byteLength(secret) < 32 || secret === process.env.JWT_SECRET) throw new Error('Notification signing is unavailable');
        body = JSON.stringify(message);
        authorization = `Bearer ${jwt.sign({ scope: 'marketplace-notifications', requestHash: crypto.createHash('sha256').update(body).digest('hex') }, secret,
          { algorithm: 'HS256', issuer: 'quizfocus-marketplace-service', audience: 'quizfocus-social-events', expiresIn: '30s' })}`;
        url = new URL('/internal/marketplace-events', origin).href;
      }
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', Authorization: authorization },
        body,
        signal: AbortSignal.timeout(5000),
      });
      status = response.status;
      if (notification && status === 200 && !await notificationAccepted(response)) status = 502;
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
        lastError: status === undefined ? 'Event delivery unavailable' : `HTTP ${status}`,
      },
      $unset: { leaseId: 1 },
    });
  } catch {
    // A failed queue update leaves the claim available for recovery after expiry.
    console.error('[Outbox] Failed to update Analytics delivery state');
  }
}

function dueEvents(now: Date) {
  return {
    ...ownedEvents,
    status: { $in: ['pending', 'processing'] },
    nextRetryAt: { $lte: now },
  };
}

export async function processOutboxQueue(batchSize = 20): Promise<void> {
  try {
    const events = await OutboxEvent.find({ ...dueEvents(new Date()),
      ...(process.env.ANALYTICS_INGEST_KEY ? {} : { eventType: { $in: notificationTypes } }) })
      .select('_id')
      .sort({ nextRetryAt: 1, _id: 1 })
      .limit(batchSize);
    for (const event of events) await publishOutboxEvent(event._id);
  } catch {
    console.error('[OutboxWorker] Failed to read due Analytics events');
  }
}

export function startOutboxWorker(intervalMs = 5000, beforeTick: () => Promise<unknown> = async () => {}): void {
  if (workerIntervalId) return;
  workerIntervalId = setInterval(() => {
    beforeTick().then(() => processOutboxQueue()).catch(() => { console.error('[OutboxWorker] Event delivery deferred'); });
  }, intervalMs);
  if (workerIntervalId.unref) workerIntervalId.unref();
}

export function stopOutboxWorker(): void {
  if (workerIntervalId) {
    clearInterval(workerIntervalId);
    workerIntervalId = null;
  }
}
