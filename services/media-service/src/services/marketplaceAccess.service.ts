import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import { getContentDb } from '../config/db.js';
import { AppError } from '../middleware/error.middleware.js';
import { MarketplaceLicenseBinding } from '@quizfocus/contracts/v1/marketplace-version.js';
import type { MediaAssetRecord } from '../models/MediaAsset.model.js';

interface Listing {
  _id: Types.ObjectId;
  sellerId: Types.ObjectId;
  allowDownload?: boolean;
}

interface Entitlement {
  listingId: Types.ObjectId;
  source?: string;
  purchaseVersionId?: Types.ObjectId | string | null;
  purchaseVersionHash?: unknown;
  allowDownload?: boolean;
  allowReuse?: boolean;
  licensedContents?: unknown;
}

export async function assertMarketplaceAssetAccess(
  asset: Pick<MediaAssetRecord, '_id' | 'ownerId'>, viewer: { id?: string } | undefined,
  download = false, listingId?: unknown,
): Promise<{ listingId: Types.ObjectId; sellerId: Types.ObjectId; source: 'free' | 'purchase' | 'other' } | null> {
  if (listingId !== undefined && (typeof listingId !== 'string' || !/^[a-f\d]{24}$/i.test(listingId))) {
    throw new AppError('Invalid Marketplace listing ID', 400);
  }
  if (String(asset.ownerId) === String(viewer?.id)) return null;
  if (!viewer?.id || !mongoose.isValidObjectId(viewer.id)) throw new AppError('Asset access denied', 403);
  const db = getContentDb();
  if (!db) throw new AppError('Content authorization unavailable', 503);
  const listings = await db.collection<Listing>('marketplacelistings').find({
    ...(listingId ? { _id: new mongoose.Types.ObjectId(listingId) } : {}),
    'restriction.state': { $ne: 'taken_down' },
    $and: [
      { publishedAt: { $type: 'date' } },
      { $or: [{ 'contentRef.contentType': 'educational_resource', 'contentRef.contentId': asset._id },
        { contents: { $elemMatch: { contentType: 'educational_resource', contentId: asset._id } } }] },
    ],
  }, { projection: { _id: 1, allowDownload: 1, sellerId: 1 } }).limit(100).toArray();
  if (!listings.length) throw new AppError('Asset access denied', 403);
  const entitlements = await db.collection<Entitlement>('marketplaceentitlements').find({
    userId: new mongoose.Types.ObjectId(viewer.id),
    listingId: { $in: listings.map(listing => listing._id) }, status: 'active',
    $or: [{ validUntil: null }, { validUntil: { $exists: false } }, { validUntil: { $gt: new Date() } }],
  }, { projection: { listingId: 1, source: 1, purchaseVersionId: 1, purchaseVersionHash: 1, allowDownload: 1, allowReuse: 1, licensedContents: 1 } }).limit(100).toArray();
  if (!entitlements.length) throw new AppError('Marketplace entitlement is unavailable', 403);
  const eligible = entitlements.filter(entitlement => {
    if (entitlement.purchaseVersionId != null || entitlement.purchaseVersionHash != null) {
      const binding = MarketplaceLicenseBinding.safeParse({ versionId: String(entitlement.purchaseVersionId || ''), hash: entitlement.purchaseVersionHash,
        allowDownload: entitlement.allowDownload, allowReuse: entitlement.allowReuse, contents: entitlement.licensedContents });
      if (!binding.success) throw new AppError('Marketplace license binding is unavailable', 503);
      return binding.data.contents.some(ref => ref.contentType === 'educational_resource' && ref.contentId === String(asset._id)) && (!download || binding.data.allowDownload);
    }
    return !download || listings.some(listing => String(listing._id) === String(entitlement.listingId) && listing.allowDownload === true);
  });
  if (!eligible.length) throw new AppError(download ? 'Download is not permitted by this license' : 'Marketplace entitlement is unavailable', 403);
  if (!download || eligible.length !== 1) return null;
  const [entitlement] = eligible;
  if (!entitlement) return null;
  const listing = listings.find(candidate => String(candidate._id) === String(entitlement.listingId));
  if (!listing || String(listing.sellerId) !== String(asset.ownerId)) return null;
  return { listingId: listing._id, sellerId: listing.sellerId,
    source: entitlement.source === 'free' || entitlement.source === 'purchase' ? entitlement.source : 'other' };
}
