import { createHmac } from 'node:crypto';
import { mongo, Types } from 'mongoose';
import MarketplaceVisit from '../models/MarketplaceVisit.model.js';
import env from '../config/env.js';
import { logger } from '../utils/logger.js';

const dayMs = 86_400_000;
export const visitAttributionDays = 7;
const keyFor = (listingId: string, viewerId: string) =>
  createHmac('sha256', env.JWT_SECRET).update(`marketplace-visit-v1:${listingId}:${viewerId}`).digest('hex');

export async function recordMarketplaceVisit(listingId: string, sellerId: string, viewerId: string, canPreview: boolean) {
  if (viewerId === sellerId) return;
  const now = new Date();
  const viewerKey = keyFor(listingId, viewerId);
  const day = now.toISOString().slice(0, 10);
  const key = { listingId: new Types.ObjectId(listingId), viewerKey, day };
  try {
    await MarketplaceVisit.updateOne(key, {
      $setOnInsert: { sellerId: new Types.ObjectId(sellerId), expiresAt: new Date(now.getTime() + 400 * dayMs) },
      $min: { firstSeenAt: now },
      ...(canPreview ? { $set: { canPreview: true } } : {}),
    }, { upsert: true, maxTimeMS: 650 });
  } catch (error) {
    if (error instanceof mongo.MongoServerError && error.code === 11000) {
      await MarketplaceVisit.updateOne(key, {
        $min: { firstSeenAt: now },
        ...(canPreview ? { $set: { canPreview: true } } : {}),
      }, { maxTimeMS: 650 }).catch(() => logger.warn('Marketplace visit retry unavailable'));
      return;
    }
    logger.warn('Marketplace visit recording unavailable');
  }
}

export async function findMarketplaceVisit(listingId: string, sellerId: string, viewerId: string) {
  const now = Date.now();
  try {
    return await MarketplaceVisit.findOne({
      listingId, sellerId, viewerKey: keyFor(listingId, viewerId),
      firstSeenAt: { $gte: new Date(now - visitAttributionDays * dayMs), $lte: new Date(now) },
    }).sort({ firstSeenAt: -1 }).select('_id').lean().maxTimeMS(650);
  } catch {
    logger.warn('Marketplace visit attribution unavailable');
    return null;
  }
}

export async function recordMarketplacePreview(listingId: string, sellerId: string, viewerId: string) {
  const visit = await findMarketplaceVisit(listingId, sellerId, viewerId);
  if (!visit) return;
  await MarketplaceVisit.updateOne({
    _id: visit._id, sellerId, canPreview: true, previewedAt: { $exists: false },
  }, { $set: { previewedAt: new Date() } }, { maxTimeMS: 650 })
    .catch(() => logger.warn('Marketplace preview recording unavailable'));
}
