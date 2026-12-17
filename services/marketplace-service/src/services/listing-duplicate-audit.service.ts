import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import { AppError } from '../middleware/error.middleware.js';

type Duplicate = { _id: mongoose.Types.ObjectId; sellerId: mongoose.Types.ObjectId; createdAt: Date;
  duplication?: { keyHash: string } | null };

/** Creation and its pending receipt commit together. Audit upsert precedes clearing the receipt. */
export async function recordDuplicateAudit(listing: Duplicate) {
  const db = mongoose.connection.db;
  if (!db || !listing.duplication) throw new AppError('Listing audit is unavailable', 503);
  const auditId = new mongoose.Types.ObjectId(createHash('sha256').update(`${listing._id}:0:${listing.sellerId}:duplicated`).digest('hex').slice(0, 24));
  await db.collection('marketplaceauditlogs').updateOne({ _id: auditId }, { $setOnInsert: {
    listingId: listing._id, actorId: listing.sellerId, action: 'duplicated', fromStatus: null, toStatus: 'draft',
    revisionNumber: 1, occurredAt: listing.createdAt,
  } }, { upsert: true });
  await MarketplaceListing.updateOne({ _id: listing._id, sellerId: listing.sellerId, 'duplication.keyHash': listing.duplication.keyHash,
    duplicateAuditPending: true }, { $set: { duplicateAuditPending: false } });
}

export async function flushDuplicateAuditReceipts() {
  const rows = await MarketplaceListing.find({ duplicateAuditPending: true, duplication: { $ne: null } }).select('+duplication').sort({ createdAt: 1 }).limit(25).lean();
  for (const row of rows) {
    try { await recordDuplicateAudit(row); }
    catch { console.error('[Marketplace] Duplicate listing audit deferred'); }
  }
}
