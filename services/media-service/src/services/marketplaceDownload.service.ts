import { createHmac } from 'node:crypto';
import mongoose, { mongo, type Types } from 'mongoose';
import env from '../config/env.js';

type DownloadListing = { listingId: Types.ObjectId; sellerId: Types.ObjectId; source: 'free' | 'purchase' | 'other' };
type DownloadRecord = DownloadListing & { _id: string; day: string; verifiedAt: Date; expiresAt: Date };
const retentionMs = 400 * 86_400_000;

export async function recordMarketplaceDownload(attribution: DownloadListing, assetId: string, viewerId: string) {
  const db = mongoose.connection.db;
  if (!db) return;
  const verifiedAt = new Date();
  const day = verifiedAt.toISOString().slice(0, 10);
  const id = createHmac('sha256', env.JWT_SECRET).update(
    `marketplace-download-v1:${attribution.listingId}:${assetId}:${viewerId}:${day}`,
  ).digest('hex');
  try {
    await db.collection<DownloadRecord>('marketplacedownloads').updateOne({ _id: id }, {
      $setOnInsert: { ...attribution, day, verifiedAt, expiresAt: new Date(verifiedAt.getTime() + retentionMs) },
    }, { upsert: true, maxTimeMS: 650 });
  } catch (error) {
    if (!(error instanceof mongo.MongoServerError && error.code === 11000)) {
      console.warn('Marketplace download recording unavailable');
    }
  }
}
