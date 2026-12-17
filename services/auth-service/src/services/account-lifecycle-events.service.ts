import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import env from '../config/env.js';
import User from '../models/User.model.js';

const producer = 'auth-service';
const analyticsEndpoint = new URL('/api/v1/analytics/events/ingest', env.ANALYTICS_SERVICE_URL).toString();
let worker: NodeJS.Timeout | null = null;

type AccountEventType = 'user.registered.v1' | 'user.email_verified.v1';
interface AccountEvent {
  eventId: string;
  eventType: AccountEventType;
  timestamp: Date;
  traceId?: string | null;
}
interface PendingAccountEvents {
  _id: Types.ObjectId;
  lifecycleEventsPending?: AccountEvent[];
}
interface OutboxEvent extends AccountEvent {
  version: '1.0.0';
  producer: typeof producer;
  data: { userId: string };
  status: 'pending' | 'processing' | 'published';
  retryCount: number;
  nextAttemptAt: Date;
  leaseId?: string;
  publishedAt?: Date;
  lastError?: string | null;
}

function database() {
  if (!mongoose.connection.db) throw new Error('Account lifecycle event storage is unavailable');
  return mongoose.connection.db;
}

function outbox() {
  return database().collection<OutboxEvent>('authaccountlifecycleoutbox');
}

function accounts() {
  return database().collection<PendingAccountEvents>(User.collection.name);
}

export async function initializeAccountLifecycleEvents() {
  await Promise.all([
    outbox().createIndex({ eventId: 1 }, { unique: true }),
    outbox().createIndex({ status: 1, nextAttemptAt: 1 }),
    accounts().createIndex({ 'lifecycleEventsPending.eventId': 1 }),
  ]);
}

export function stageAccountLifecycleEvent(
  user: Pick<PendingAccountEvents, 'lifecycleEventsPending'>,
  eventType: AccountEventType,
  requestId?: string,
) {
  user.lifecycleEventsPending = [...(user.lifecycleEventsPending || []), {
    eventId: randomUUID(),
    eventType,
    timestamp: new Date(),
    ...(typeof requestId === 'string' && /^[\w.-]{1,100}$/.test(requestId) ? { traceId: requestId } : {}),
  }];
}

async function drainAccountEvents() {
  const pendingAccounts = await accounts().find({ 'lifecycleEventsPending.0': { $exists: true } })
    .project<PendingAccountEvents>({ _id: 1, lifecycleEventsPending: 1 }).limit(50).toArray();
  for (const account of pendingAccounts) {
    for (const event of account.lifecycleEventsPending || []) {
      await outbox().updateOne({ eventId: event.eventId }, {
        $setOnInsert: {
          eventId: event.eventId,
          eventType: event.eventType,
          version: '1.0.0',
          producer,
          timestamp: event.timestamp,
          ...(event.traceId === undefined ? {} : { traceId: event.traceId }),
          data: { userId: String(account._id) },
          status: 'pending',
          retryCount: 0,
          nextAttemptAt: new Date(),
        },
      }, { upsert: true });
      await accounts().updateOne({ _id: account._id, 'lifecycleEventsPending.eventId': event.eventId }, {
        $pull: { lifecycleEventsPending: { eventId: event.eventId } },
      });
    }
  }
}

async function publishDueEvents() {
  const key = env.ANALYTICS_AUTH_INGEST_KEY;
  if (!key) return;
  const events = await outbox().find({
    status: 'pending',
    nextAttemptAt: { $lte: new Date() },
  }).sort({ nextAttemptAt: 1 }).limit(10).toArray();

  for (const event of events) {
    const leaseId = randomUUID();
    const claimed = await outbox().findOneAndUpdate({
      _id: event._id,
      status: 'pending',
      nextAttemptAt: { $lte: new Date() },
    }, {
      $set: { status: 'processing', leaseId, nextAttemptAt: new Date(Date.now() + 30000) },
    }, { returnDocument: 'after' });
    if (!claimed) continue;

    let responseStatus: number | undefined;
    try {
      const response = await fetch(analyticsEndpoint, {
        method: 'POST',
        redirect: 'error',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: event.eventId,
          eventType: event.eventType,
          version: event.version,
          producer,
          timestamp: event.timestamp.toISOString(),
          traceId: event.traceId,
          data: event.data,
        }),
        signal: AbortSignal.timeout(5000),
      });
      responseStatus = response.status;
      await response.body?.cancel().catch(() => {});
    } catch {
      responseStatus = undefined;
    }

    if (responseStatus === 200) {
      await outbox().updateOne({ _id: event._id, status: 'processing', leaseId }, {
        $set: { status: 'published', publishedAt: new Date(), lastError: null },
        $unset: { leaseId: 1 },
      });
      continue;
    }

    const retryCount = (event.retryCount || 0) + 1;
    const backoffMs = Math.min(300000, 1000 * 2 ** Math.min(retryCount, 8)) + Math.random() * 1000;
    await outbox().updateOne({ _id: event._id, status: 'processing', leaseId }, {
      $set: {
        status: 'pending',
        retryCount,
        nextAttemptAt: new Date(Date.now() + backoffMs),
        lastError: responseStatus === undefined ? 'Analytics delivery unavailable' : `HTTP ${responseStatus}`,
      },
      $unset: { leaseId: 1 },
    });
  }
}

export async function processAccountLifecycleEvents() {
  await drainAccountEvents();
  await publishDueEvents();
}

export function startAccountLifecycleEventWorker(intervalMs = 5000) {
  if (worker) return;
  worker = setInterval(() => {
    void processAccountLifecycleEvents().catch(() => {
      console.error(JSON.stringify({ category: 'account-lifecycle', event: 'outbox_worker_failed' }));
    });
  }, intervalMs);
  worker.unref();
}

export function stopAccountLifecycleEventWorker() {
  if (worker) clearInterval(worker);
  worker = null;
}
