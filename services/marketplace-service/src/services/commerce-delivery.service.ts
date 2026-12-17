import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { MarketplaceCommerceEvent, type MarketplaceCommerceData } from '@quizfocus/contracts/v1/marketplace.js';
import MarketplaceOrder from '../models/MarketplaceOrder.model.js';
import { OutboxEvent } from './outbox.service.js';

interface OrderNoticeSource {
  _id: unknown; listingId: unknown; buyerId: unknown; sellerId: unknown;
  listingTitle: unknown; amountMinor: unknown; currency: unknown;
}

/** Only callers that have verified the provider transition may persist these receipts. */
export function createCommerceReceipts(order: OrderNoticeSource, decision: MarketplaceCommerceData['decision'], timestamp: Date) {
  return (['buyer', 'seller'] as const).map(role => {
    const event = MarketplaceCommerceEvent.parse({ eventId: randomUUID(), eventType: 'marketplace.commerce.v1',
      producer: 'marketplace-service', version: '1.0.0', timestamp: timestamp.toISOString(), data: {
        recipientId: String(role === 'buyer' ? order.buyerId : order.sellerId), role, orderId: String(order._id),
        listingId: String(order.listingId), title: order.listingTitle, decision,
        amountMinor: order.amountMinor, currency: order.currency, mode: 'test',
      } });
    return { eventId: event.eventId, timestamp, data: event.data };
  });
}

export async function flushCommerceReceipts(batchSize = 20): Promise<number> {
  const db = mongoose.connection.db;
  if (!db) return 0;
  const collection = db.collection<{ pendingCommerceEvents?: unknown[] }>(MarketplaceOrder.collection.name);
  const orders = await collection.find({ 'pendingCommerceEvents.eventId': { $exists: true } },
    { projection: { pendingCommerceEvents: 1 }, maxTimeMS: 5000 }).limit(batchSize).toArray();
  let delivered = 0;
  for (const order of orders) {
    for (const receipt of order.pendingCommerceEvents || []) {
      if (delivered >= batchSize) return delivered;
      try {
        if (!receipt || typeof receipt !== 'object' || !('eventId' in receipt) || !('timestamp' in receipt) || !('data' in receipt)) {
          throw new Error('Invalid commerce receipt');
        }
        const event = MarketplaceCommerceEvent.parse({ eventId: receipt.eventId, timestamp: receipt.timestamp instanceof Date
          ? receipt.timestamp.toISOString() : receipt.timestamp, data: receipt.data,
          eventType: 'marketplace.commerce.v1', producer: 'marketplace-service', version: '1.0.0' });
        const queued = await OutboxEvent.findOneAndUpdate({ eventId: event.eventId }, { $setOnInsert: {
          ...event, timestamp: new Date(event.timestamp), status: 'pending', retryCount: 0, nextRetryAt: new Date(),
        } }, { upsert: true, new: true, runValidators: true });
        const stored = queued && MarketplaceCommerceEvent.safeParse({ eventId: queued.eventId, eventType: queued.eventType,
          producer: queued.producer, version: queued.version, timestamp: queued.timestamp.toISOString(), data: queued.data });
        if (!stored?.success || JSON.stringify(stored.data) !== JSON.stringify(event)) throw new Error('Conflicting commerce event');
        await collection.updateOne({ _id: order._id }, { $pull: { pendingCommerceEvents: { eventId: event.eventId } } });
        delivered++;
      } catch {
        // Keep the receipt if persistence fails; retry with exactly the same event ID and body.
        console.error('[Marketplace] Commerce delivery deferred');
      }
    }
  }
  return delivered;
}
