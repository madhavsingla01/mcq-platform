import mongoose from 'mongoose';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { discoverableListingFilter } from './listing-restriction.service.js';

/** Freeze the terms seen by the first buyer before a claim/order can race an archive/edit. */
export async function reserveListingTerms(listing: { _id: mongoose.Types.ObjectId; __v?: number }) {
  const version = listing.__v ?? 0;
  const reserved = await MarketplaceListing.findOneAndUpdate({ _id: listing._id, status: 'published', ...discoverableListingFilter,
    termsLockedAt: null, ...(version === 0 ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] } : { __v: version }) },
  { $set: { termsLockedAt: new Date() }, $inc: { __v: 1 } });
  if (reserved) return;
  const current = await MarketplaceListing.findOne({ _id: listing._id, status: 'published', ...discoverableListingFilter,
    termsLockedAt: { $type: 'date' } }).select('__v').lean();
  // Simultaneous buyers can share the first reservation. A lifecycle/edit change must be reread.
  if (!current || ![version, version + 1].includes(current.__v ?? 0)) {
    throw new AppError('Listing availability changed. Refresh before acquiring it.', 409);
  }
}
