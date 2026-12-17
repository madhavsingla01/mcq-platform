import SellerAccount from '../models/SellerAccount.model.js';
import { AppError } from '../middleware/error.middleware.js';

/** Durable per-owner admission, shared by service replicas. A retry of an existing copy does not consume it. */
async function reserveAction(ownerId: string, atField: string, countField: string, message: string, now: Date) {
  const cutoff = new Date(now.getTime() - 60_000);
  const reset = { $or: [{ $eq: [{ $ifNull: [`$${atField}`, null] }, null] }, { $lte: [`$${atField}`, cutoff] }] };
  const result = await SellerAccount.updateOne({ userId: ownerId, state: 'ACTIVE', $or: [
    { [atField]: null }, { [atField]: { $lte: cutoff } }, { [countField]: { $lt: 20 } },
  ] }, [{ $set: {
    [atField]: { $cond: [reset, now, `$${atField}`] },
    [countField]: { $cond: [reset, 1, { $add: [{ $ifNull: [`$${countField}`, 0] }, 1] }] },
  } }]);
  if (!result.matchedCount) throw new AppError(message, 429);
}
export async function reserveListingDuplicate(ownerId: string, now = new Date()) {
  return reserveAction(ownerId, 'listingDuplicateWindowAt', 'listingDuplicateWindowCount', 'Duplication is unavailable. Check your seller account or wait a minute before trying again.', now);
}
export async function reserveSourcePreparation(ownerId: string, now = new Date()) {
  return reserveAction(ownerId, 'sourcePreparationWindowAt', 'sourcePreparationWindowCount', 'Source preparation is unavailable. Check your seller account or wait a minute before retrying.', now);
}
