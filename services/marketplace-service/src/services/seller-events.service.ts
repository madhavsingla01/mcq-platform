import { randomUUID, createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { SellerNotificationEvent, type SellerNotificationData } from '@quizfocus/contracts/v1/seller.js';
import { OutboxEvent } from './outbox.service.js';
import SellerApplication from '../models/SellerApplication.model.js';
import SellerAccount from '../models/SellerAccount.model.js';

export function createSellerReceipt(data: SellerNotificationData, actorId: string, eventId = randomUUID(), at = new Date()) {
  if (!/^[a-f\d]{24}$/i.test(actorId)) throw new Error('Invalid seller event actor');
  const event = SellerNotificationEvent.parse({ eventId, eventType: 'marketplace.seller.v1', producer: 'marketplace-service',
    version: '1.0.0', timestamp: at.toISOString(), data });
  return { eventId: event.eventId, timestamp: at, actorId, data: event.data };
}
/** Embedded receipts commit with state; this repairable bridge reuses the existing leased delivery queue. */
export async function flushSellerReceipts(batchSize = 20): Promise<number> {
  const db = mongoose.connection.db;
  if (!db) return 0;
  let staged = 0, examined = 0;
  for (const name of [SellerApplication.collection.name, SellerAccount.collection.name]) {
    const collection = db.collection<{ userId?: mongoose.Types.ObjectId; applicationId?: mongoose.Types.ObjectId; pendingSellerEvents?: unknown[] }>(name);
    const subjects = await collection.find({ 'pendingSellerEvents.eventId': { $exists: true } }, { projection: { userId: 1, applicationId: 1, pendingSellerEvents: 1 } }).limit(batchSize).toArray();
    for (const subject of subjects) for (const receipt of subject.pendingSellerEvents || []) {
      if (++examined > batchSize) return staged;
      try {
        if (!receipt || typeof receipt !== 'object' || !('eventId' in receipt) || !('timestamp' in receipt) || !('data' in receipt) ||
            !('actorId' in receipt) || typeof receipt.actorId !== 'string' || !/^[a-f\d]{24}$/i.test(receipt.actorId)) throw new Error('Invalid receipt');
        const event = SellerNotificationEvent.parse({ eventId: receipt.eventId, eventType: 'marketplace.seller.v1', producer: 'marketplace-service',
          version: '1.0.0', timestamp: receipt.timestamp instanceof Date ? receipt.timestamp.toISOString() : receipt.timestamp, data: receipt.data });
        if (String(subject.userId) !== event.data.recipientId || (name === SellerApplication.collection.name
          ? event.data.subjectType !== 'application' || String(subject._id) !== event.data.applicationId
          : event.data.subjectType !== 'account' || String(subject._id) !== event.data.accountId || String(subject.applicationId) !== event.data.applicationId)) throw new Error('Seller event ownership mismatch');
        const auditId = new mongoose.Types.ObjectId(createHash('sha256').update(event.eventId).digest('hex').slice(0, 24));
        await db.collection('marketplaceauditlogs').updateOne({ _id: auditId }, { $setOnInsert: { subjectType: `seller_${event.data.subjectType}`,
          subjectId: subject._id, actorId: new mongoose.Types.ObjectId(receipt.actorId), action: event.data.action,
          revision: event.data.revision, occurredAt: new Date(event.timestamp), eventId: event.eventId } }, { upsert: true });
        const queued = await OutboxEvent.findOneAndUpdate({ eventId: event.eventId }, { $setOnInsert: {
          ...event, timestamp: new Date(event.timestamp), status: 'pending', retryCount: 0, nextRetryAt: new Date(),
        } }, { upsert: true, new: true, runValidators: true });
        const stored = queued && SellerNotificationEvent.safeParse({ eventId: queued.eventId, eventType: queued.eventType, producer: queued.producer,
          version: queued.version, timestamp: queued.timestamp.toISOString(), data: queued.data });
        if (!stored?.success || JSON.stringify(stored.data) !== JSON.stringify(event)) throw new Error('Conflicting seller event');
        await collection.updateOne({ _id: subject._id }, { $pull: { pendingSellerEvents: { eventId: event.eventId } } });
        staged++;
      } catch { console.error('[Marketplace] Seller event delivery deferred'); }
    }
  }
  return staged;
}
