import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { MarketplaceModerationEvent, type MarketplaceModerationData } from '@quizfocus/contracts/v1/marketplace.js';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import SellerProfile from '../models/SellerProfile.model.js';
import MarketplaceListingRevision from '../models/MarketplaceListingRevision.model.js';
import { OutboxEvent } from './outbox.service.js';

export function createModerationReceipt(data: MarketplaceModerationData, eventId: string = randomUUID()) {
  const event = MarketplaceModerationEvent.parse({ eventId, eventType: 'marketplace.moderation.v1',
    producer: 'marketplace-service', version: '1.0.0', timestamp: new Date().toISOString(), data });
  return { ...event.data, eventId: event.eventId, timestamp: new Date(event.timestamp) };
}

/** State and this receipt are saved atomically in their owning document before delivery is attempted. */
export async function flushModerationReceipts(batchSize = 20): Promise<number> {
  const db = mongoose.connection.db;
  if (!db) return 0;
  let delivered = 0;
  for (const collectionName of [MarketplaceListing.collection.name, SellerProfile.collection.name]) {
    const collection = db.collection<{ pendingModerationEvents?: unknown[] }>(collectionName);
    const subjects = await collection.find({ 'pendingModerationEvents.eventId': { $exists: true } },
      { projection: { pendingModerationEvents: 1 } }).limit(batchSize).toArray();
    for (const subject of subjects) {
      for (const receipt of subject.pendingModerationEvents || []) {
        if (delivered >= batchSize) return delivered;
        try {
          if (!receipt || typeof receipt !== 'object' || !('eventId' in receipt) || !('timestamp' in receipt)) throw new Error('Invalid pending moderation receipt');
          const { eventId, timestamp, ...data } = receipt;
          const event = MarketplaceModerationEvent.parse({ eventId, eventType: 'marketplace.moderation.v1', producer: 'marketplace-service',
            version: '1.0.0', timestamp: timestamp instanceof Date ? timestamp.toISOString() : timestamp, data });
          const auditId = new mongoose.Types.ObjectId(createHash('sha256').update(event.eventId).digest('hex').slice(0, 24));
          const action = event.data.subjectType === 'organization' ? `seller_verification_${event.data.decision === 'approved' ? 'verified' : 'rejected'}` : event.data.decision;
          const restrictionDecision = ['suspended', 'taken_down', 'reinstated'].includes(event.data.decision);
          const caseDecision = ['report_resolved', 'appeal_accepted', 'appeal_rejected'].includes(event.data.decision);
          if (event.data.subjectType === 'listing' && event.data.revisionNumber !== undefined) {
            const revision = await MarketplaceListingRevision.findOneAndUpdate({ listingId: event.data.subjectId, revisionNumber: event.data.revisionNumber },
              { $set: { reviewStatus: event.data.decision, reviewedBy: event.data.actorId, reviewedAt: new Date(event.timestamp), reviewNotes: event.data.notes } });
            if (!revision) throw new Error('Moderation revision is unavailable');
          }
          await db.collection('marketplaceauditlogs').updateOne({ _id: auditId }, { $setOnInsert: {
            ...(event.data.subjectType === 'listing' ? { listingId: new mongoose.Types.ObjectId(event.data.subjectId) }
              : { sellerId: new mongoose.Types.ObjectId(event.data.subjectId) }),
            actorId: new mongoose.Types.ObjectId(event.data.actorId), action, occurredAt: new Date(event.timestamp), notes: event.data.notes,
            caseId: event.data.caseId,
            fromStatus: caseDecision ? null : restrictionDecision ? event.data.previousRestriction : event.data.subjectType === 'listing' ? 'pending_review' : 'pending',
            category: event.data.category,
            toStatus: caseDecision ? event.data.decision : restrictionDecision ? event.data.decision === 'reinstated' ? 'none' : event.data.decision : event.data.subjectType === 'listing' ? event.data.decision === 'approved' ? 'published' : event.data.decision === 'rejected' ? 'rejected' : 'draft'
              : event.data.decision === 'approved' ? 'verified' : 'rejected', revisionNumber: event.data.revisionNumber,
          } }, { upsert: true });
          const queued = await OutboxEvent.findOneAndUpdate({ eventId: event.eventId }, { $setOnInsert: {
            ...event, timestamp: new Date(event.timestamp), status: 'pending', retryCount: 0, nextRetryAt: new Date(),
          } }, { upsert: true, new: true, runValidators: true });
          const stored = queued && MarketplaceModerationEvent.safeParse({ eventId: queued.eventId, eventType: queued.eventType, producer: queued.producer,
            version: queued.version, timestamp: queued.timestamp.toISOString(), data: queued.data });
          if (!stored?.success || stored.data.timestamp !== event.timestamp || JSON.stringify(stored.data.data) !== JSON.stringify(event.data)) throw new Error('Conflicting moderation event');
          await collection.updateOne({ _id: subject._id }, { $pull: { pendingModerationEvents: { eventId: event.eventId } } });
          delivered++;
        } catch {
          // Keep the receipt when either audit or outbox persistence fails; a later tick retries the same ID.
          console.error('[Marketplace] Moderation delivery deferred');
        }
      }
    }
  }
  return delivered;
}
