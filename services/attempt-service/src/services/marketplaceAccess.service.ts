import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import { AppError } from '../middleware/error.middleware.js';

type Id = Types.ObjectId | string;
interface MarketplaceListing {
  sellerId: Id;
  restriction?: { state?: string };
}

/** Gate a quiz after it has been sold or claimed through a marketplace listing. */
export async function assertMarketplaceQuizAccess(quiz: { _id: Id } | Types.ObjectId, viewer?: { _id: Id } | null) {
  const objectId = quiz instanceof mongoose.Types.ObjectId ? quiz : quiz._id;
  const quizId = String(objectId);
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Marketplace access is temporarily unavailable', 503);
  const listings = await db.collection<MarketplaceListing>('marketplacelistings').find({
    $and: [
      { publishedAt: { $type: 'date' } },
      { $or: [{ quizId: objectId }, { 'contentRef.contentType': 'quiz', 'contentRef.contentId': { $in: [quizId, objectId] } },
        { contents: { $elemMatch: { contentType: 'quiz', contentId: { $in: [quizId, objectId] } } } }] },
    ],
  }, { projection: { _id: 1, sellerId: 1, 'restriction.state': 1 } }).limit(100).toArray();
  if (!listings.length) return;
  if (!viewer?._id) throw new AppError('Sign in and claim or purchase this marketplace quiz', 401);
  const viewerId = String(viewer._id);
  if (listings.some(listing => String(listing.sellerId) === viewerId)) return;
  const available = listings.filter(listing => listing.restriction?.state !== 'taken_down');
  if (!available.length) throw new AppError('Marketplace access is unavailable while this listing is taken down', 403);
  const entitlement = await db.collection('marketplaceentitlements').findOne({
    userId: viewer._id, listingId: { $in: available.map(listing => listing._id) }, status: 'active',
    $or: [{ validUntil: null }, { validUntil: { $exists: false } }, { validUntil: { $gt: new Date() } }],
  }, { projection: { _id: 1 } });
  if (!entitlement) throw new AppError('Marketplace access is unavailable', 403);
}
