import mongoose from 'mongoose';
import type { QuizId } from '../domain/repositories/IQuizRepository.js';
import { AppError } from '../middleware/error.middleware.js';

interface ListingAccess {
  _id: mongoose.Types.ObjectId;
  sellerId?: QuizId;
  restriction?: { state?: string } | null;
}

/** Gate a quiz after it has been sold or claimed through a marketplace listing. */
export async function assertMarketplaceQuizAccess(quiz: { _id: QuizId }, viewer?: { _id?: QuizId } | null) {
  const quizId = String(quiz._id);
  const objectId = quiz._id;
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Marketplace access is temporarily unavailable', 503);
  const listings = await db.collection<ListingAccess>('marketplacelistings').find({
    $and: [
      { publishedAt: { $type: 'date' } },
      { $or: [{ quizId: objectId }, { 'contentRef.contentType': 'quiz', 'contentRef.contentId': { $in: [quizId, objectId] } },
        { contents: { $elemMatch: { contentType: 'quiz', contentId: { $in: [quizId, objectId] } } } }] },
    ],
  }, { projection: { _id: 1, sellerId: 1, 'restriction.state': 1 } }).limit(100).toArray();
  if (!listings.length) return;
  const viewerObjectId = viewer?._id;
  const viewerId = viewerObjectId && String(viewerObjectId);
  if (viewerId && listings.some(listing => String(listing.sellerId) === viewerId)) return;
  if (!viewerId) throw new AppError('Sign in and claim or purchase this marketplace quiz', 401);
  const available = listings.filter(listing => listing.restriction?.state !== 'taken_down');
  if (!available.length) throw new AppError('Marketplace access is unavailable while this listing is taken down', 403);
  const entitlement = await db.collection('marketplaceentitlements').findOne({
    userId: viewerObjectId, listingId: { $in: available.map(listing => listing._id) }, status: 'active',
    $or: [{ validUntil: null }, { validUntil: { $exists: false } }, { validUntil: { $gt: new Date() } }],
  }, { projection: { _id: 1 } });
  if (!entitlement) throw new AppError('Marketplace access is unavailable', 403);
}
