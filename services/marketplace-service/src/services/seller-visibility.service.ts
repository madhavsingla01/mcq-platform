import mongoose from 'mongoose';
import { assertApprovedActiveSeller } from './seller-capability.service.js';
import { AppError } from '../middleware/error.middleware.js';

export const visibleSellerFilter = {
  isActive: { $ne: false }, isDeleted: { $ne: true }, isSuspended: { $ne: true },
  isPrivate: { $ne: true }, isProfilePublic: { $ne: false },
  'preferences.searchDiscovery': { $ne: false },
};

export async function discoverableSellerAccount(sellerId: unknown) {
  const owner = sellerId instanceof mongoose.Types.ObjectId ? sellerId.toHexString() : typeof sellerId === 'string' ? sellerId : '';
  if (!/^[a-f\d]{24}$/i.test(owner)) return null;
  let account;
  try { account = await assertApprovedActiveSeller(owner); } catch (error: unknown) {
    if (error instanceof AppError && error.statusCode === 403) return null;
    throw error;
  }
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Marketplace database is unavailable', 503);
  const visible = await db.collection('users').findOne(
    { _id: new mongoose.Types.ObjectId(owner), ...visibleSellerFilter },
    { projection: { _id: 1 } },
  );
  return visible ? account : null;
}
export async function sellerIsDiscoverable(sellerId: unknown) { return Boolean(await discoverableSellerAccount(sellerId)); }

export const visibleSellerLookup = { $lookup: {
  from: 'users', localField: 'sellerId', foreignField: '_id',
  pipeline: [{ $match: visibleSellerFilter }, { $project: { displayName: 1, name: 1, username: 1 } }],
  as: 'visibleSeller',
} };
