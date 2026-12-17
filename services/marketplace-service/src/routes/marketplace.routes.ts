import { Router, type RequestHandler } from 'express';
import { MarketplaceReviewDecisionRequest, MarketplaceVerificationDecisionRequest, MarketplaceDuplicateRequest,
  MarketplaceDuplicateKey, MarketplaceDuplicateResponse } from '@quizfocus/contracts/v1/marketplace.js';
import mongoose from 'mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { optionalAuth, protect } from '../middleware/auth.middleware.js';
import env from '../config/env.js';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import MarketplaceListingRevision from '../models/MarketplaceListingRevision.model.js';
import MarketplaceEntitlement from '../models/MarketplaceEntitlement.model.js';
import MarketplaceOrder from '../models/MarketplaceOrder.model.js';
import SellerProfile from '../models/SellerProfile.model.js';
import { verifyQuizOwnershipWithDb, verifyEducationalAssetOwnershipWithDb } from '../services/ownership.service.js';
import { transitionListing } from '../services/state-machine.service.js';
import { accessFor, claimFree, isEffective } from '../services/access.service.js';
import { sellerIsDiscoverable, visibleSellerLookup } from '../services/seller-visibility.service.js';
import { recordMarketplacePreview, recordMarketplaceVisit } from '../services/listing-visits.service.js';
import { reserveListingTerms } from '../services/listing-terms.service.js';
import { assertMarketplacePermission } from '../services/reviewer-permissions.service.js';
import { createModerationReceipt, flushModerationReceipts } from '../services/moderation-delivery.service.js';
import { marketplaceMediaDb as mediaDb } from '../services/marketplace-media-db.js';
import { publicResourceCounts } from '../services/resource-metadata.service.js';
import { sellerRegistrationRoutes } from './seller-registration.routes.js';
import { sellerCenterRoutes } from './seller-center.routes.js';
import { publicListingView } from '../services/public-listing-view.service.js';
import { assertApprovedActiveSeller, approvedSellerLookupStages } from '../services/seller-capability.service.js';
import { reserveListingDuplicate } from '../services/listing-action-limit.service.js';
import { recordDuplicateAudit } from '../services/listing-duplicate-audit.service.js';
import { readPurchaseVersion } from '../services/purchase-version.service.js';
import { MarketplacePurchaseVersionResponse } from '@quizfocus/contracts/v1/marketplace-version.js';
import { MarketplaceSourcePreparationResponse } from '@quizfocus/contracts/v1/marketplace-source-preparation.js';
import { prepareListingSources, readListingSourcePreparation } from '../services/source-preparation.service.js';
import commerceRoutes from './commerce.routes.js';
import { restrictionRoutes } from './restrictions.routes.js';
import { assertListingUnrestricted, discoverableListingFilter, isListingRestricted, isListingTakenDown } from '../services/listing-restriction.service.js';

const router = Router();
const Listings = MarketplaceListing as mongoose.Model<any>;
const oid = (value: unknown): value is string => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const clean = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, max) : '';
const id = (value: unknown) => String(value || '');
const safe = publicListingView;
const mine = (doc: any) => ({ ...safe(doc), status: doc.status, contents: doc.contents,
  contentRef: doc.contentRef, coverAssetId: doc.coverAssetId, createdAt: doc.createdAt,
  updatedAt: doc.updatedAt, currentRevision: doc.currentRevision, version: doc.__v ?? 0,
  publishedBefore: Boolean(doc.publishedAt), previewPages: doc.previewPages || [],
  moderationFeedback: doc.moderationFeedback || null, verificationResponse: doc.verificationResponse || '', restriction: doc.restriction || null });

function assertListingVersion(listing: { __v?: number }, body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError('Invalid listing request', 400);
  if ('expectedVersion' in body) {
    if (typeof body.expectedVersion !== 'number' || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
      throw new AppError('Invalid listing version', 400);
    }
    if (body.expectedVersion !== (listing.__v ?? 0)) {
      throw new AppError('This listing changed in another session. Refresh before trying again.', 409);
    }
  }
}

async function termsAreLocked(listingId: mongoose.Types.ObjectId | string) {
  return Boolean(await Listings.exists({ _id: listingId, termsLockedAt: { $type: 'date' } }) ||
    await MarketplaceEntitlement.exists({ listingId }) || await MarketplaceOrder.exists({ listingId }));
}

type ListingDocument = InstanceType<typeof MarketplaceListing>;
async function ensureReviewRevision(listing: ListingDocument) {
  await MarketplaceListingRevision.updateOne({ listingId: listing._id, revisionNumber: listing.currentRevision },
    { $setOnInsert: { snapshot: { title: listing.title, description: listing.description, summary: listing.summary,
      price: listing.price, currency: listing.currency, isFree: listing.isFree, tags: listing.tags, category: listing.category,
      subject: listing.subject, difficulty: listing.difficulty, coverAssetId: listing.coverAssetId,
      licenseType: listing.licenseType, allowDownload: listing.allowDownload, allowReuse: listing.allowReuse,
      contents: listing.contents?.map(ref => ({ contentType: ref.contentType, contentId: id(ref.contentId) })),
      previewPages: listing.previewPages, verificationResponse: listing.verificationResponse } } }, { upsert: true, runValidators: true });
  await recordAudit(listing, id(listing.sellerId), 'transitioned', 'draft');
}

async function recordAudit(listing: any, actorId: string, action: string, fromStatus?: string) {
  const auditId = new mongoose.Types.ObjectId(createHash('sha256')
    .update(`${id(listing._id)}:${listing.__v ?? 0}:${actorId}:${action}`).digest('hex').slice(0, 24));
  await mongoose.connection.db!.collection('marketplaceauditlogs').updateOne({ _id: auditId }, { $setOnInsert: {
    listingId: listing._id, actorId: new mongoose.Types.ObjectId(actorId), action,
    fromStatus: fromStatus || null, toStatus: listing.status, revisionNumber: listing.currentRevision,
    occurredAt: new Date(),
  } }, { upsert: true });
}

async function assertActiveAccount(req: Parameters<RequestHandler>[0]) {
  const user = await mongoose.connection.db!.collection('users').findOne(
    { _id: new mongoose.Types.ObjectId(req.user!.id) },
    { projection: { isActive: 1, isDeleted: 1, isSuspended: 1, tokenVersion: 1, sessions: 1, role: 1 } }
  );
  const sessionCurrent = !req.authSessionId || user?.sessions?.some((session: any) =>
    session.sessionId === req.authSessionId && new Date(session.expiresAt).getTime() > Date.now());
  if (!user || user.isActive === false || user.isDeleted || user.isSuspended ||
      (user.tokenVersion ?? 0) !== (req.user?.tokenVersion ?? 0) || !sessionCurrent) {
    throw new AppError('Authentication session is unavailable', 401);
  }
  req.user!.role = user.role || 'user';
}

const activeAccountGuard: RequestHandler = catchAsync(async (req, _res, next) => {
  await assertActiveAccount(req);
  next();
});

const mutationGuard: RequestHandler = catchAsync(async (req, _res, next) => {
  const origin = req.get('origin');
  if (origin && !env.CLIENT_URL.includes(origin)) throw new AppError('Request origin is not allowed', 403);
  if (req.cookies?.accessToken && (!req.cookies?.csrfToken || req.cookies.csrfToken !== req.get('x-csrf-token'))) {
    throw new AppError('Invalid CSRF token', 403);
  }
  await assertActiveAccount(req);
  next();
});

router.use(sellerRegistrationRoutes({ activeAccountGuard, mutationGuard }));
router.use(sellerCenterRoutes({ activeAccountGuard, mutationGuard }));

async function assertSellerEligibility(sellerId: string, forPublication: boolean) {
  await assertApprovedActiveSeller(sellerId);
  const seller = await SellerProfile.findOne({ userId: sellerId }).select('status accountType').lean();
  if (forPublication && seller?.accountType === 'organization' && seller.status !== 'verified') {
    throw new AppError('Organization verification is required before submitting a listing for review', 403);
  }
}

async function verifyContents(contents: unknown, sellerId: string) {
  if (!Array.isArray(contents) || contents.length < 1 || contents.length > 20) throw new AppError('Choose 1 to 20 resources', 400);
  const result: { contentType: 'quiz' | 'educational_resource'; type: 'quiz' | 'educational_resource'; contentId: string }[] = [];
  const seen = new Set<string>();
  let assetKind = 'quiz';
  for (const item of contents) {
    if (!item || typeof item !== 'object') throw new AppError('Invalid content reference', 400);
    const type = (item as { contentType?: unknown }).contentType;
    const contentId = (item as { contentId?: unknown }).contentId;
    if (type !== 'quiz' && type !== 'educational_resource') throw new AppError('Unsupported content reference', 400);
    if (typeof contentId !== 'string' || (type === 'quiz' ? !oid(contentId) : !/^[\da-f-]{36}$/i.test(contentId))) throw new AppError('Invalid content ID', 400);
    const key = `${type}:${contentId}`;
    if (seen.has(key)) throw new AppError('Duplicate content reference', 400);
    seen.add(key);
    if (type === 'quiz') {
      await verifyQuizOwnershipWithDb(contentId, sellerId);
      const quiz = await mongoose.connection.db!.collection('quizzes').findOne({ _id: new mongoose.Types.ObjectId(contentId) },
        { projection: { questionCount: 1, 'metadata.savedAsDraft': 1, isChallenge: 1 } });
      if (!quiz || !quiz.questionCount || quiz.metadata?.savedAsDraft) throw new AppError('Quiz must be complete before listing', 400);
      if (quiz.isChallenge) throw new AppError('Competitive challenges cannot be listed as quiz resources', 400);
    } else {
      await verifyEducationalAssetOwnershipWithDb(contentId, sellerId);
      const asset = await mediaDb().collection<any>('mediaassets').findOne({ _id: contentId }, { projection: { originalName: 1 } });
      const ext = String(asset?.originalName || '').split('.').pop()?.toLowerCase();
      assetKind = ext === 'pdf' || ext === 'xlsx' || ext === 'csv' || ext === 'json' ? ext : 'mixed';
    }
    result.push({ contentType: type, type, contentId });
  }
  return { result, assetKind: result.length > 1 ? 'mixed' : assetKind };
}

async function verifyCover(coverAssetId: unknown, sellerId: string) {
  if (!coverAssetId) return { coverAssetId: null, thumbnailUrl: null };
  if (typeof coverAssetId !== 'string' || !/^[\da-f-]{36}$/i.test(coverAssetId)) throw new AppError('Invalid cover asset', 400);
  const cover = await mediaDb().collection<any>('mediaassets').findOne({ _id: coverAssetId,
    ownerId: sellerId, purpose: 'marketplace-cover', kind: 'image', status: 'ready', deletedAt: null },
    { projection: { _id: 1 } });
  if (!cover) throw new AppError('Cover asset is unavailable', 400);
  return { coverAssetId, thumbnailUrl: `/api/v1/media/assets/${coverAssetId}/thumbnail` };
}

function fields(body: any) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError('Invalid listing', 400);
  const title = clean(body.title, 201);
  if (title.length < 3 || title.length > 200) throw new AppError('Title must be 3 to 200 characters', 400);
  if (typeof body.price !== 'number' && typeof body.price !== 'string') throw new AppError('Invalid price', 400);
  const price = Number(body.price);
  if (!Number.isFinite(price) || price < 0 || price > 100000 || Math.abs(Math.round(price * 100) - price * 100) > 1e-6) throw new AppError('Invalid price', 400);
  const currency = clean(body.currency || 'USD', 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new AppError('Invalid currency', 400);
  const tags = Array.isArray(body.tags) ? [...new Set(body.tags.map((tag: unknown) => clean(tag, 50).toLowerCase()).filter(Boolean))] : [];
  if (tags.length > 12) throw new AppError('Too many tags', 400);
  const difficulty = body.difficulty || 'All Levels';
  if (!['Beginner', 'Intermediate', 'Advanced', 'All Levels'].includes(difficulty)) throw new AppError('Invalid difficulty', 400);
  const previewPages = body.previewPages === undefined ? [] : body.previewPages;
  if (!Array.isArray(previewPages) || previewPages.length > 60 || previewPages.some(page =>
    !page || typeof page !== 'object' || typeof page.assetId !== 'string' ||
    !/^[0-9a-f-]{36}$/i.test(page.assetId) || !Number.isInteger(page.pageNumber) ||
    page.pageNumber < 1 || page.pageNumber > 3 || typeof page.textSnippet !== 'string' ||
    page.textSnippet.length > 300 || !page.textSnippet.trim())) throw new AppError('Invalid PDF preview excerpts', 400);
  return { title, description: clean(body.description, 2000), summary: clean(body.summary, 500),
    category: clean(body.category, 100) || 'General', tags, subject: clean(body.subject, 100),
    difficulty, price, currency, isFree: price === 0,
    licenseType: ['single_user', 'team', 'institutional'].includes(body.licenseType) ? body.licenseType : 'single_user',
    allowDownload: body.allowDownload === true, allowReuse: body.allowReuse === true,
    previewPages: previewPages.map(page => ({ assetId: page.assetId, pageNumber: page.pageNumber,
      textSnippet: clean(page.textSnippet, 300) })) };
}

async function validatePreviewReferences(contents: any[], pages: any[], sellerId: string) {
  const ids = new Set(contents.filter(ref => ref.contentType === 'educational_resource').map(ref => id(ref.contentId)));
  if (pages.some(page => !ids.has(page.assetId))) throw new AppError('PDF preview asset is not in this listing', 400);
  const keys = pages.map(page => `${page.assetId}:${page.pageNumber}`);
  if (new Set(keys).size !== keys.length) throw new AppError('Duplicate PDF preview page', 400);
  if (!pages.length) return;
  const assets = await mediaDb().collection<any>('mediaassets').find({ _id: { $in: [...new Set(pages.map(page => page.assetId))] },
    ownerId: sellerId, purpose: 'educational-resource', status: 'ready', deletedAt: null },
  { projection: { _id: 1, metadata: 1 } }).toArray();
  const byId = new Map(assets.map(asset => [id(asset._id), asset]));
  if (pages.some(page => byId.get(page.assetId)?.metadata?.detectedType !== 'pdf' ||
    page.pageNumber > Number(byId.get(page.assetId)?.metadata?.pageCount || 0))) {
    throw new AppError('PDF preview page is unavailable', 400);
  }
}

async function ownedListing(listingId: string, sellerId: string) {
  if (!oid(listingId)) throw new AppError('Listing not found', 404);
  const listing = await Listings.findOne({ _id: listingId, sellerId, deletedAt: null });
  if (!listing) throw new AppError('Listing not found', 404);
  return listing;
}

async function previewsFor(listing: any) {
  const refs = listing.contents?.length ? listing.contents : [listing.contentRef];
  const previews: any[] = [];
  for (const ref of refs.slice(0, 3)) {
    if (ref?.contentType === 'educational_resource') {
      const asset = await mediaDb().collection<any>('mediaassets').findOne({ _id: id(ref.contentId), ownerId: id(listing.sellerId),
        purpose: 'educational-resource', status: 'ready', deletedAt: null }, { projection: { previewRef: 1, metadata: 1 } });
      if (asset) {
        const preview = asset.previewRef?.artifact?.previewData || null;
        for (const page of preview?.pdf?.pages || []) {
          const approved = listing.previewPages?.find((entry: any) => entry.assetId === id(ref.contentId) &&
            entry.pageNumber === page.pageNumber);
          if (approved) page.textSnippet = clean(approved.textSnippet, 300);
        }
        previews.push({ contentType: 'educational_resource', metadata: publicResourceCounts(asset.metadata), preview });
      }
    } else if (ref?.contentType === 'quiz' && oid(ref.contentId)) {
      const quiz = await mongoose.connection.db!.collection('quizzes').findOne({ _id: new mongoose.Types.ObjectId(id(ref.contentId)),
        uploader: listing.sellerId, isDeleted: { $ne: true }, isRestricted: { $ne: true } },
      { projection: { _id: 1, questionCount: 1 } });
      if (!quiz) continue;
      const questions = await mongoose.connection.db!.collection('questions').find({ quizId: quiz._id },
        { projection: { questionText: 1, 'options.text': 1, _id: 0 } }).limit(3).toArray();
      previews.push({ contentType: 'quiz', metadata: { questionCount: quiz.questionCount },
        preview: questions.map(question => ({ prompt: clean(question.questionText, 300),
          options: (question.options || []).slice(0, 6).map((option: any) => clean(option.text, 150)), answerRedacted: true })) });
    }
  }
  return previews;
}

async function contentSummariesFor(listing: any) {
  const refs = listing.contents?.length ? listing.contents : [listing.contentRef];
  const summaries: any[] = [];
  for (const ref of refs.slice(0, 20)) {
    if (ref?.contentType === 'quiz' && oid(ref.contentId)) {
      const quiz = await mongoose.connection.db!.collection('quizzes').findOne({ _id: new mongoose.Types.ObjectId(id(ref.contentId)),
        uploader: listing.sellerId, isDeleted: { $ne: true } }, { projection: { title: 1, questionCount: 1 } });
      if (quiz) summaries.push({ contentType: 'quiz', title: clean(quiz.title, 200), questionCount: quiz.questionCount });
    } else if (ref?.contentType === 'educational_resource') {
      const asset = await mediaDb().collection<any>('mediaassets').findOne({ _id: id(ref.contentId), ownerId: id(listing.sellerId),
        purpose: 'educational-resource', status: 'ready', deletedAt: null },
      { projection: { originalName: 1, sourceSize: 1, metadata: 1 } });
      if (asset) summaries.push({ contentType: 'educational_resource', title: clean(asset.originalName, 200),
        kind: clean(asset.metadata?.detectedType, 12), fileSize: asset.sourceSize,
        ...publicResourceCounts(asset.metadata) });
    }
  }
  return summaries;
}

router.get('/health', (_req, res) => res.json({ service: 'marketplace-service', status: 'healthy', timestamp: new Date().toISOString() }));
router.get('/ready', (_req, res) => res.json({ service: 'marketplace-service', status: 'healthy', timestamp: new Date().toISOString() }));

router.get('/catalog', catchAsync(async (req, res) => {
  const page = Math.min(10000, Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1));
  const limit = Math.min(48, Math.max(1, Number.parseInt(String(req.query.limit || '20'), 10) || 20));
  const filter: Record<string, any> = { status: 'published', ...discoverableListingFilter };
  const q = clean(req.query.q, 100);
  if (q) filter.$text = { $search: q };
  if (req.query.category) filter.category = clean(req.query.category, 100);
  if (req.query.subject) filter.subject = clean(req.query.subject, 100);
  if (req.query.difficulty) filter.difficulty = clean(req.query.difficulty, 40);
  if (req.query.contentType) {
    const type = String(req.query.contentType);
    if (type === 'mcq') filter.$or = [{ contentType: 'quiz' }, { contentType: 'educational_resource', assetKind: 'json' }];
    else if (type === 'pdf') { filter.contentType = 'educational_resource'; filter.assetKind = 'pdf'; }
    else if (type === 'spreadsheet') { filter.contentType = 'educational_resource'; filter.assetKind = { $in: ['xlsx', 'csv'] }; }
    else if (type === 'bundle') filter.contentType = 'bundle';
    else throw new AppError('Invalid content type filter', 400);
  }
  if (req.query.priceType === 'free') filter.price = 0;
  if (req.query.priceType === 'paid') filter.price = { $gt: 0 };
  const minPrice = req.query.priceMin === undefined ? undefined : Number(req.query.priceMin);
  const maxPrice = req.query.priceMax === undefined ? undefined : Number(req.query.priceMax);
  if ((minPrice !== undefined && (!Number.isFinite(minPrice) || minPrice < 0)) ||
      (maxPrice !== undefined && (!Number.isFinite(maxPrice) || maxPrice < 0))) throw new AppError('Invalid price range', 400);
  if (minPrice !== undefined || maxPrice !== undefined) filter.price = {
    ...(minPrice !== undefined ? { $gte: minPrice } : {}), ...(maxPrice !== undefined ? { $lte: maxPrice } : {}),
    ...(req.query.priceType === 'paid' ? { $gt: 0 } : {}),
    ...(req.query.priceType === 'free' ? { $eq: 0 } : {}),
  };
  if (req.query.tags) filter.tags = { $in: String(req.query.tags).split(',').slice(0, 8).map(v => clean(v, 50).toLowerCase()) };
  if (req.query.sellerId) {
    if (typeof req.query.sellerId !== 'string' || !oid(req.query.sellerId)) throw new AppError('Invalid seller ID', 400);
    filter.sellerId = new mongoose.Types.ObjectId(req.query.sellerId);
  } else if (req.query.creator) {
    const term = clean(req.query.creator, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const users = await mongoose.connection.db!.collection('users').find({ $or: [
      { username: { $regex: term, $options: 'i' } }, { name: { $regex: term, $options: 'i' } },
      { displayName: { $regex: term, $options: 'i' } },
    ] }, { projection: { _id: 1 } }).limit(100).toArray();
    filter.sellerId = { $in: users.map(user => user._id) };
  }
  const sortBy = String(req.query.sortBy || 'latest');
  const sort: Record<string, 1 | -1> = sortBy === 'relevance' && q ? { score: -1, publishedAt: -1, _id: -1 }
    : sortBy === 'popularity' ? { salesCount: -1, publishedAt: -1 }
    : sortBy === 'price_asc' ? { price: 1, _id: 1 }
    : sortBy === 'price_desc' ? { price: -1, _id: -1 } : { publishedAt: -1, _id: -1 };
  const [result]: any[] = await Listings.aggregate([
    { $match: filter },
    ...(q && sortBy === 'relevance' ? [{ $addFields: { score: { $meta: 'textScore' } } }] : []),
    { $sort: sort },
    visibleSellerLookup,
    { $match: { 'visibleSeller.0': { $exists: true } } },
    ...approvedSellerLookupStages('sellerId'),
    { $facet: { items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
      totals: [{ $count: 'count' }] } },
  ]).option({ maxTimeMS: 5000 });
  const items = result?.items || [];
  const total = result?.totals?.[0]?.count || 0;
  res.set('Cache-Control', 'no-store').json({ success: true, data: { items: items.map((item: any) => ({ ...safe(item),
    authorName: clean(item.visibleSeller?.[0]?.displayName || item.visibleSeller?.[0]?.name || item.visibleSeller?.[0]?.username, 80) || 'Creator' })), pagination: {
    page, limit, total, totalPages: Math.ceil(total / limit), hasNext: page * limit < total,
  } } });
}));

router.get('/seller/profile', protect, activeAccountGuard, catchAsync(async (req, res) => {
  const profile = await SellerProfile.findOne({ userId: req.user!.id }).select('accountType organizationName status').lean();
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { profile: {
    accountType: profile?.accountType || 'creator', organizationName: profile?.organizationName || '',
    status: profile?.status || 'pending',
  } } });
}));

router.put('/seller/profile', protect, mutationGuard, catchAsync(async (req, res) => {
  const body: unknown = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['accountType', 'organizationName'].includes(key))) {
    throw new AppError('Only account type and organization name can be updated', 400);
  }
  const accountType = 'accountType' in body ? body.accountType : undefined;
  const organizationName = 'organizationName' in body ? body.organizationName : '';
  if (accountType !== 'creator' && accountType !== 'organization') throw new AppError('Invalid seller account type', 400);
  if (typeof organizationName !== 'string' || organizationName.length > 100 ||
      (accountType === 'organization' && clean(organizationName, 100).length < 2)) {
    throw new AppError('Enter an organization name between 2 and 100 characters', 400);
  }
  const profile = await SellerProfile.findOne({ userId: req.user!.id });
  if (profile?.status === 'suspended') throw new AppError('Marketplace seller access is suspended', 403);
  const name = accountType === 'organization' ? clean(organizationName, 100) : '';
  const changed = profile?.accountType !== accountType || profile?.organizationName !== name;
  const update = { accountType, organizationName: name, ...(changed ? {
    status: 'pending', verificationNotes: '', verificationReviewedBy: null, verificationReviewedAt: null,
  } : {}) };
  const saved = await SellerProfile.findOneAndUpdate({ userId: req.user!.id, ...(profile ? { status: { $ne: 'suspended' } } : {}) }, {
    $set: update, $setOnInsert: { displayName: name.slice(0, 50) || 'Creator' }, $inc: { __v: 1 },
  }, { upsert: !profile, new: true, runValidators: true });
  if (!saved) throw new AppError('Seller identity could not be saved', 503);
  await mongoose.connection.db!.collection('marketplaceauditlogs').insertOne({
    actorId: new mongoose.Types.ObjectId(req.user!.id), action: 'seller_identity_updated',
    sellerId: new mongoose.Types.ObjectId(req.user!.id),
    accountType, occurredAt: new Date(),
  });
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { profile: {
    accountType: saved.accountType, organizationName: saved.organizationName, status: saved.status,
  } } });
}));

router.get('/creator/listings', protect, activeAccountGuard, catchAsync(async (req, res) => {
  const status = req.query.status;
  if (status !== undefined && (typeof status !== 'string' ||
      !['all', 'draft', 'pending_review', 'published', 'archived', 'rejected'].includes(status))) {
    throw new AppError('Invalid listing status filter', 400);
  }
  const page = Math.max(1, Math.min(10000, Number.parseInt(String(req.query.page || 1), 10) || 1));
  const limit = Math.max(1, Math.min(100, Number.parseInt(String(req.query.limit || 100), 10) || 100));
  const filter = { sellerId: req.user!.id, deletedAt: null,
    ...(status && status !== 'all' ? { status: status === 'draft' ? { $in: ['draft', 'rejected'] } : status } : {}) };
  const [items, total] = await Promise.all([
    Listings.find(filter).sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Listings.countDocuments(filter),
  ]);
  const listingIds = items.map(item => item._id);
  const [licensedIds, orderedIds] = await Promise.all([
    MarketplaceEntitlement.distinct('listingId', { listingId: { $in: listingIds } }),
    MarketplaceOrder.distinct('listingId', { listingId: { $in: listingIds } }),
  ]);
  const locked = new Set([...licensedIds, ...orderedIds].map(id));
  const views = items.map(item => ({ ...mine(item), termsLocked: Boolean(item.termsLockedAt) || locked.has(id(item._id)) }));
  res.set('Cache-Control', 'no-store').json({ success: true, data: { items: views,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit), hasNext: page * limit < total } } });
}));

router.get('/creator/listings/:id', protect, activeAccountGuard, catchAsync(async (req, res) => {
  const listing = await ownedListing(req.params.id || '', req.user!.id);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { listing: { ...mine(listing), termsLocked: await termsAreLocked(listing._id) } } });
}));

router.get('/listings/:id/purchase-versions/:versionId', protect, activeAccountGuard, catchAsync(async (req, res) => {
  const actor = req.user;
  if (!actor || !oid(req.params.id) || !oid(req.params.versionId)) throw new AppError('Purchase version not found', 404);
  const listingId = req.params.id, versionId = req.params.versionId;
  const owner = await MarketplaceListing.exists({ _id: listingId, sellerId: actor.id });
  const buyer = owner || await MarketplaceEntitlement.exists({ listingId, userId: actor.id, purchaseVersionId: versionId }) ||
    await MarketplaceOrder.exists({ listingId, buyerId: actor.id, purchaseVersionId: versionId });
  if (!buyer) throw new AppError('Purchase version not found', 404);
  const version = await readPurchaseVersion(versionId, undefined, listingId);
  if (version.snapshot.listingId !== listingId) throw new AppError('Purchase version not found', 404);
  res.set('Cache-Control', 'private, no-store').json(MarketplacePurchaseVersionResponse.parse({ success: true, data: { version } }));
}));

router.get('/entitlements', protect, activeAccountGuard, catchAsync(async (req, res) => {
  const page = Math.min(10000, Math.max(1, Number.parseInt(String(req.query.page || 1), 10) || 1));
  const limit = Math.min(48, Math.max(1, Number.parseInt(String(req.query.limit || 20), 10) || 20));
  const status = req.query.status ? String(req.query.status) : undefined;
  if (status && !['active', 'expired', 'revoked'].includes(status)) throw new AppError('Invalid entitlement status', 400);
  const now = new Date();
  const filter = { userId: req.user!.id,
    ...(status === 'active' ? { status: 'active', $or: [{ validUntil: null }, { validUntil: { $gt: now } }] }
      : status === 'expired' ? { $or: [{ status: 'expired' }, { status: 'active', validUntil: { $lte: now } }] }
        : status ? { status } : {}) };
  const [items, total] = await Promise.all([
    MarketplaceEntitlement.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    MarketplaceEntitlement.countDocuments(filter),
  ]);
  const listings = await Listings.find({ _id: { $in: items.map((item: any) => item.listingId) } }).lean();
  const byId = new Map(listings.map((listing: any) => [id(listing._id), listing]));
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { entitlements: items.map((item: any) => ({
    entitlementId: id(item._id), listingId: id(item.listingId), status: isEffective(item) ? 'active' : item.status === 'active' ? 'expired' : item.status,
    purchaseVersionId: item.purchaseVersionId ? id(item.purchaseVersionId) : null,
    licenseType: item.licenseType, source: item.source, validUntil: item.validUntil,
    availability: byId.has(id(item.listingId)) && isListingTakenDown(byId.get(id(item.listingId))) ? 'taken_down' : 'available',
    listing: byId.has(id(item.listingId)) ? safe(byId.get(id(item.listingId))) : null,
  })), pagination: { page, limit, total, totalPages: Math.ceil(total / limit), hasNext: page * limit < total } } });
}));

router.post('/listings/:id/claim', protect, mutationGuard, catchAsync(async (req, res) => {
  if (!oid(req.params.id)) throw new AppError('Listing not found', 404);
  const listing: any = await Listings.findOne({ _id: req.params.id, status: 'published', ...discoverableListingFilter });
  if (!listing) throw new AppError('Listing not found', 404);
  if (!(await sellerIsDiscoverable(listing.sellerId))) throw new AppError('Listing not found', 404);
  if (listing.price !== 0) throw new AppError('Paid listing requires checkout', 403);
  if (id(listing.sellerId) === req.user!.id) throw new AppError('You already own this content', 409);
  await reserveListingTerms(listing);
  const { entitlement, created } = await claimFree(listing, req.user!.id);
  if (!isEffective(entitlement)) throw new AppError('Access was revoked or expired', 403);
  if (created) await recordAudit(listing, req.user!.id, 'free_claimed');
  res.set('Cache-Control', 'no-store').json({ success: true, data: { access: await accessFor(listing, req.user!.id) } });
}));

router.get('/listings/:id/access', protect, activeAccountGuard, catchAsync(async (req, res) => {
  if (!oid(req.params.id)) throw new AppError('Listing not found', 404);
  const listing: any = await Listings.findOne({ _id: req.params.id, deletedAt: null }).lean();
  if (!listing) throw new AppError('Listing not found', 404);
  const access = await accessFor(listing, req.user!.id);
  if (!(listing.status === 'published' && !isListingRestricted(listing) && await sellerIsDiscoverable(listing.sellerId)) && !access.canView &&
      !(isListingTakenDown(listing) && (id(listing.sellerId) === req.user!.id || isEffective(await MarketplaceEntitlement.findOne({ listingId: listing._id, userId: req.user!.id }).lean())))) {
    throw new AppError('Listing not found', 404);
  }
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: {
    access, contents: access.canView ? (listing.contents?.length ? listing.contents : [listing.contentRef]).map((ref: any) => ({
      contentType: ref.contentType || ref.type, contentId: id(ref.contentId),
    })) : [],
  } });
}));

router.get('/listings/:id/preview', protect, activeAccountGuard, catchAsync(async (req, res) => {
  if (!oid(req.params.id)) throw new AppError('Listing not found', 404);
  const listing: any = await Listings.findOne({ _id: req.params.id, deletedAt: null }).lean();
  if (!listing) throw new AppError('Listing not found', 404);
  const access = await accessFor(listing, req.user!.id);
  if (!(listing.status === 'published' && !isListingRestricted(listing) && await sellerIsDiscoverable(listing.sellerId)) && !access.canView) {
    throw new AppError('Listing not found', 404);
  }
  if (!access.canView) throw new AppError('Preview access denied', 403);
  const viewer = await mongoose.connection.db!.collection('users').findOne({ _id: new mongoose.Types.ObjectId(req.user!.id) },
    { projection: { username: 1, displayName: 1 } });
  const label = clean(viewer?.displayName || viewer?.username || req.user!.id.slice(-8), 40);
  const previews = await previewsFor(listing);
  for (const item of previews) for (const page of item.preview?.pdf?.pages || []) page.watermark = `Licensed to ${label}`;
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { previews } });
}));

router.post('/listings', protect, mutationGuard, catchAsync(async (req, res) => {
  await assertSellerEligibility(req.user!.id, false);
  const payload = fields(req.body);
  const { result, assetKind } = await verifyContents((req.body as any).contents, req.user!.id);
  await validatePreviewReferences(result, payload.previewPages, req.user!.id);
  const cover = await verifyCover((req.body as any).coverAssetId, req.user!.id);
  const slug = `${payload.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90) || 'listing'}-${randomUUID().slice(0, 8)}`;
  const listing = await Listings.create({ ...payload, ...cover, slug, sellerId: req.user!.id,
    contentRef: result[0], contents: result, contentType: result.length > 1 ? 'bundle' : result[0]!.contentType,
    assetKind, status: 'draft' });
  await recordAudit(listing, req.user!.id, 'created');
  res.status(201).set('Cache-Control', 'no-store').json({ success: true, data: { listing: mine(listing) } });
}));

router.post('/listings/:id/duplicate', protect, mutationGuard, catchAsync(async (req, res) => {
  const actor = req.user;
  if (!actor) throw new AppError('Authentication required', 401);
  await assertSellerEligibility(actor.id, false);
  if (!oid(req.params.id)) throw new AppError('Listing not found', 404);
  const input = MarketplaceDuplicateRequest.safeParse(req.body), key = MarketplaceDuplicateKey.safeParse(req.get('idempotency-key'));
  if (!input.success || !key.success) throw new AppError('Use the current listing version and a UUID Idempotency-Key', 400);
  const keyHash = createHash('sha256').update(key.data).digest('hex');
  const fingerprint = createHash('sha256').update(`${req.params.id}:${input.data.expectedVersion}`).digest('hex');
  const duplicateId = new mongoose.Types.ObjectId(createHash('sha256').update(`listing-duplicate-v1:${actor.id}:${keyHash}`).digest('hex').slice(0, 24));
  let listing = await MarketplaceListing.findById(duplicateId).select('+duplication'), created = false;
  if (!listing) {
    const source = await MarketplaceListing.findOne({ _id: req.params.id, sellerId: actor.id, deletedAt: null });
    if (!source) throw new AppError('Listing not found', 404);
    assertListingUnrestricted(source);
    assertListingVersion(source, input.data);
    if (source.licenseType === 'subscription') throw new AppError('Draft duplication does not support this legacy subscription license. Create a listing with a supported license instead.', 409);
    const payload = fields({ ...source.toObject(), title: `Copy of ${source.title}`.slice(0, 200) });
    const references = (source.contents?.length ? source.contents : source.contentRef ? [source.contentRef] : [])
      .map(ref => ({ contentType: ref.contentType || ref.type, contentId: id(ref.contentId) }));
    const { result, assetKind } = await verifyContents(references, actor.id);
    await validatePreviewReferences(result, payload.previewPages, actor.id);
    const cover = await verifyCover(source.coverAssetId, actor.id);
    await reserveListingDuplicate(actor.id);
    const slug = `${payload.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'listing'}-${duplicateId}`;
    try {
      listing = await MarketplaceListing.create({ ...payload, ...cover, _id: duplicateId, sellerId: actor.id, slug,
        contentRef: result[0], contents: result, contentType: result.length > 1 ? 'bundle' : result[0]?.contentType,
        assetKind, status: 'draft', duplicateAuditPending: true, duplication: { schemaVersion: 1, sourceListingId: source._id,
          sourceVersion: input.data.expectedVersion, keyHash, fingerprint } });
      created = true;
    } catch (error: unknown) {
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 11000) throw error;
      listing = await MarketplaceListing.findById(duplicateId).select('+duplication');
    }
  }
  if (!listing || String(listing.sellerId) !== actor.id || listing.duplication?.keyHash !== keyHash || listing.duplication.fingerprint !== fingerprint) {
    throw new AppError('This duplication key was already used for another request', 409);
  }
  if (listing.deletedAt) throw new AppError('This duplicated draft was deleted. Use a new operation key to create another copy.', 409);
  // Recover a lost audit acknowledgement without changing the cloned draft or repeating its creation.
  await recordDuplicateAudit(listing);
  res.status(created ? 201 : 200).set('Cache-Control', 'private, no-store')
    .json(MarketplaceDuplicateResponse.parse({ success: true, data: { listingId: String(duplicateId), created } }));
}));

router.post('/listings/:id/source-preparations', protect, mutationGuard, catchAsync(async (req, res) => {
  const actor = req.user;
  if (!actor) throw new AppError('Authentication required', 401);
  const listing = await ownedListing(req.params.id || '', actor.id);
  assertListingUnrestricted(listing);
  const cookies: unknown = req.cookies;
  const cookie = cookies && typeof cookies === 'object' && 'accessToken' in cookies ? cookies.accessToken : undefined;
  const token = typeof cookie === 'string' ? cookie : req.get('authorization')?.replace(/^Bearer /, '') || '';
  const result = await prepareListingSources(listing, actor.id, token, req.get('Idempotency-Key') || '', req.body);
  res.set('Cache-Control', 'private, no-store').status(result.created ? 201 : 200)
    .json(MarketplaceSourcePreparationResponse.parse({ success: true, data: result.preparation }));
}));
router.get('/listings/:id/source-preparations/:preparationId', protect, activeAccountGuard, catchAsync(async (req, res) => {
  const actor = req.user; if (!actor) throw new AppError('Authentication required', 401);
  const preparation = await readListingSourcePreparation(req.params.id || '', req.params.preparationId || '', actor.id);
  res.set('Cache-Control', 'private, no-store').json(MarketplaceSourcePreparationResponse.parse({ success: true, data: preparation }));
}));

router.patch('/listings/:id', protect, mutationGuard, catchAsync(async (req, res) => {
  await assertSellerEligibility(req.user!.id, false);
  const listing = await ownedListing(req.params.id || '', req.user!.id);
  assertListingUnrestricted(listing);
  assertListingVersion(listing, req.body);
  if (!['draft', 'rejected', 'archived'].includes(listing.status)) throw new AppError('Listing cannot be edited in this state', 409);
  const body = req.body as any;
  const existingEntitlement = await termsAreLocked(listing._id);
  if (existingEntitlement && (body.contents || body.price !== undefined || body.currency !== undefined ||
    body.licenseType !== undefined || body.allowDownload !== undefined || body.allowReuse !== undefined)) {
    throw new AppError('Entitled listing content and pricing cannot be changed', 409);
  }
  Object.assign(listing, fields({ ...listing.toObject(), ...body }));
  if (Object.hasOwn(body, 'verificationResponse')) {
    if (typeof body.verificationResponse !== 'string' || body.verificationResponse.length > 2000) throw new AppError('Verification response must be at most 2000 characters', 400);
    listing.verificationResponse = clean(body.verificationResponse, 2000);
  }
  if (Object.hasOwn(body, 'coverAssetId')) Object.assign(listing, await verifyCover(body.coverAssetId, req.user!.id));
  if (body.contents) {
    const { result, assetKind } = await verifyContents(body.contents, req.user!.id);
    listing.contents = result;
    listing.contentRef = result[0]!;
    listing.contentType = result.length > 1 ? 'bundle' : result[0]!.contentType;
    listing.assetKind = assetKind;
  }
  await validatePreviewReferences(listing.contents?.length ? listing.contents : [listing.contentRef], listing.previewPages || [], req.user!.id);
  await listing.save();
  await recordAudit(listing, req.user!.id, 'edited');
  res.set('Cache-Control', 'no-store').json({ success: true, data: { listing: mine(listing) } });
}));

router.post('/listings/:id/transition', protect, mutationGuard, catchAsync(async (req, res) => {
  const listing = await ownedListing(req.params.id || '', req.user!.id);
  assertListingUnrestricted(listing);
  assertListingVersion(listing, req.body);
  const target = (req.body as any)?.status;
  if (!['pending_review', 'draft', 'archived'].includes(target)) throw new AppError('Creator cannot perform this transition', 403);
  if (target === 'pending_review') {
    if (listing.moderationFeedback?.decision === 'verification_required' && !listing.verificationResponse?.trim()) {
      throw new AppError('Respond to the verification request before resubmitting', 400);
    }
    await assertSellerEligibility(req.user!.id, true);
    await verifyContents(listing.contents?.length ? listing.contents : [listing.contentRef], req.user!.id);
    await validatePreviewReferences(listing.contents?.length ? listing.contents : [listing.contentRef], listing.previewPages || [], req.user!.id);
    await verifyCover(listing.coverAssetId, req.user!.id);
  }
  const fromStatus = listing.status;
  // Recover a submission whose listing save succeeded before its revision write failed.
  if (target === 'pending_review' && fromStatus === 'pending_review') {
    await ensureReviewRevision(listing);
    res.set('Cache-Control', 'no-store').json({ success: true, data: { listing: mine(listing) } });
    return;
  }
  transitionListing(listing, target);
  if (target === 'pending_review') {
    listing.currentRevision += 1;
  }
  await listing.save();
  if (target === 'pending_review') await ensureReviewRevision(listing);
  await recordAudit(listing, req.user!.id, 'transitioned', fromStatus);
  res.set('Cache-Control', 'no-store').json({ success: true, data: { listing: mine(listing) } });
}));

router.delete('/listings/:id', protect, mutationGuard, catchAsync(async (req, res) => {
  const listing = await ownedListing(req.params.id || '', req.user!.id);
  assertListingUnrestricted(listing);
  assertListingVersion(listing, req.body);
  if (listing.status !== 'draft' || listing.publishedAt || await termsAreLocked(listing._id)) {
    throw new AppError('Only an unpublished draft without orders or licenses can be deleted. Archive published listings instead.', 409);
  }
  listing.deletedAt = new Date();
  await listing.save();
  await recordAudit(listing, req.user!.id, 'draft_deleted');
  res.set('Cache-Control', 'no-store').json({ success: true, data: { listingId: id(listing._id), deleted: true } });
}));

router.get('/review/sellers', protect, activeAccountGuard, catchAsync(async (req, res) => {
  await assertMarketplacePermission(req, 'manage_users');
  const profiles = await SellerProfile.find({ accountType: 'organization', status: 'pending' })
    .select('userId displayName organizationName status updatedAt __v').sort({ updatedAt: 1 }).limit(100).lean();
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { profiles: profiles.map(profile => ({ ...profile, version: profile.__v ?? 0 })) } });
}));

router.post('/review/sellers/:id', protect, mutationGuard, catchAsync(async (req, res) => {
  await assertMarketplacePermission(req, 'manage_users');
  if (!oid(req.params.id)) throw new AppError('Seller not found', 404);
  const input = MarketplaceVerificationDecisionRequest.safeParse(req.body);
  if (!input.success) throw new AppError('Invalid verification decision', 400);
  const { notes, decision, expectedVersion } = input.data;
  const status = decision === 'verify' ? 'verified' : 'rejected';
  const currentProfile = await SellerProfile.findOne({ userId: req.params.id, accountType: 'organization', status: 'pending' }).select('organizationName').lean();
  if (!currentProfile) throw new AppError('Organization is no longer awaiting verification', 409);
  const receipt = createModerationReceipt({ recipientId: req.params.id!, actorId: req.user!.id, subjectId: req.params.id!,
    subjectType: 'organization', title: currentProfile.organizationName || 'Organization', decision: decision === 'verify' ? 'approved' : 'rejected', notes: clean(notes, 500) });
  const profile = await SellerProfile.findOneAndUpdate({
    userId: req.params.id, accountType: 'organization', status: 'pending',
    organizationName: currentProfile.organizationName, 'pendingModerationEvents.99': { $exists: false },
    ...(expectedVersion === undefined ? {} : expectedVersion === 0 ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] } : { __v: expectedVersion }),
  }, { $set: { status, verificationNotes: clean(notes, 500),
    verificationReviewedBy: req.user!.id, verificationReviewedAt: new Date() }, $inc: { __v: 1 },
    $push: { pendingModerationEvents: receipt } }, { new: true, runValidators: true });
  if (!profile) throw new AppError('Organization changed or is no longer awaiting verification. Refresh before reviewing.', 409);
  await flushModerationReceipts().catch(() => { console.error('[Marketplace] Moderation delivery deferred'); });
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { profile: {
    userId: id(profile.userId), accountType: profile.accountType, organizationName: profile.organizationName, status: profile.status,
  } } });
}));

router.get('/review/queue', protect, activeAccountGuard, catchAsync(async (req, res) => {
  await assertMarketplacePermission(req, 'manage_content');
  const items = await Listings.find({ status: 'pending_review', ...discoverableListingFilter }).sort({ updatedAt: 1 }).limit(50).lean();
  res.set('Cache-Control', 'private, no-store').json({ success: true,
    data: { items: items.map(mine) } });
}));

router.get('/review/:id', protect, activeAccountGuard, catchAsync(async (req, res) => {
  await assertMarketplacePermission(req, 'manage_content');
  if (!oid(req.params.id)) throw new AppError('Listing not found', 404);
  const listing: any = await Listings.findOne({ _id: req.params.id, status: 'pending_review' }).lean();
  if (!listing) throw new AppError('Listing not found', 404);
  res.set('Cache-Control', 'private, no-store').json({ success: true,
    data: { listing: { ...mine(listing), previews: await previewsFor(listing) } } });
}));

router.post('/review/:id', protect, mutationGuard, catchAsync(async (req, res) => {
  await assertMarketplacePermission(req, 'manage_content');
  if (!oid(req.params.id)) throw new AppError('Listing not found', 404);
  const input = MarketplaceReviewDecisionRequest.safeParse(req.body);
  if (!input.success) throw new AppError('Invalid review decision', 400);
  const listing = await Listings.findById(req.params.id);
  if (!listing || listing.status !== 'pending_review') throw new AppError('Listing is not awaiting review', 409);
  assertListingUnrestricted(listing);
  assertListingVersion(listing, input.data);
  await ensureReviewRevision(listing);
  const target = input.data.decision === 'approve' ? 'published' : input.data.decision === 'request_verification' ? 'draft' : 'rejected';
  if (target === 'published') {
    await assertSellerEligibility(id(listing.sellerId), true);
    if (!(await sellerIsDiscoverable(listing.sellerId))) throw new AppError('Creator cannot publish a discoverable listing', 403);
    await verifyContents(listing.contents?.length ? listing.contents : [listing.contentRef], id(listing.sellerId));
    await validatePreviewReferences(listing.contents?.length ? listing.contents : [listing.contentRef], listing.previewPages || [], id(listing.sellerId));
    await verifyCover(listing.coverAssetId, id(listing.sellerId));
  }
  if (listing.pendingModerationEvents.length >= 100) throw new AppError('Moderation delivery is busy. Try again shortly.', 503);
  const receipt = createModerationReceipt({ recipientId: id(listing.sellerId), actorId: req.user!.id, subjectId: id(listing._id),
    subjectType: 'listing', title: listing.title, decision: target === 'published' ? 'approved' : target === 'draft' ? 'verification_required' : 'rejected',
    notes: clean(input.data.notes, 500), revisionNumber: listing.currentRevision });
  listing.pendingModerationEvents.push(receipt);
  listing.moderationFeedback = { decision: receipt.decision, notes: receipt.notes, decidedAt: receipt.timestamp };
  if (target === 'draft') listing.verificationResponse = '';
  transitionListing(listing, target);
  await listing.save();
  await flushModerationReceipts().catch(() => { console.error('[Marketplace] Moderation delivery deferred'); });
  res.json({ success: true, data: { listing: mine(listing) } });
}));

router.post('/listings/:id/preview-opened', protect, mutationGuard, catchAsync(async (req, res) => {
  if (!oid(req.params.id)) throw new AppError('Listing not found', 404);
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Marketplace is temporarily unavailable', 503);
  const listing = await db.collection<{ sellerId: mongoose.Types.ObjectId; status: string }>(MarketplaceListing.collection.name)
    .findOne({ _id: new mongoose.Types.ObjectId(req.params.id), status: 'published', ...discoverableListingFilter }, { projection: { sellerId: 1 } });
  if (!listing || !(await sellerIsDiscoverable(listing.sellerId))) throw new AppError('Listing not found', 404);
  if (req.user && id(listing.sellerId) !== req.user.id) {
    await recordMarketplacePreview(id(listing._id), id(listing.sellerId), req.user.id);
  }
  res.set('Cache-Control', 'no-store').status(204).end();
}));

router.get('/listings/:id', optionalAuth, catchAsync(async (req, res) => {
  if (!oid(req.params.id)) throw new AppError('Listing not found', 404);
  const listing: any = await Listings.findOne({ _id: req.params.id, deletedAt: null }).lean();
  if (!listing) throw new AppError('Listing not found', 404);
  const publicListing = listing.status === 'published' && !isListingRestricted(listing) && await sellerIsDiscoverable(listing.sellerId);
  const owner = id(listing.sellerId) === req.user?.id;
  if (!publicListing && !owner && !(req.user?.id && ((await accessFor(listing, req.user.id)).canView ||
    isListingTakenDown(listing) && isEffective(await MarketplaceEntitlement.findOne({ listingId: listing._id, userId: req.user.id }).lean())))) {
    throw new AppError('Listing not found', 404);
  }
  if (!publicListing) await assertActiveAccount(req);
  const response: any = publicListing || !owner ? safe(listing) : mine(listing);
  response.shareable = publicListing;
  const author = await mongoose.connection.db!.collection('users').findOne({ _id: listing.sellerId },
    { projection: { displayName: 1, name: 1, username: 1 } });
  response.authorName = clean(author?.displayName || author?.name || author?.username, 80) || 'Creator';
  response.contents = await contentSummariesFor(listing);
  response.previews = isListingTakenDown(listing) ? [] : await previewsFor(listing);
  const prefetch = /prefetch|prerender/i.test(`${req.get('sec-purpose') ?? ''} ${req.get('purpose') ?? ''}`);
  if (publicListing && !owner && req.user && req.method === 'GET' && !prefetch) {
    const viewer = req.user.id;
    const active = await assertActiveAccount(req).then(() => true, () => false);
    if (active) {
      const canPreview = response.previews.some((item: { preview?: unknown }) =>
        Array.isArray(item.preview) ? item.preview.length > 0 : Boolean(item.preview));
      await recordMarketplaceVisit(id(listing._id), id(listing.sellerId), viewer, canPreview);
    }
  }
  res.set('Cache-Control', publicListing ? 'no-store' : 'private, no-store').json({ success: true, data: { listing: response } });
}));

router.get('/listings/:id/related', catchAsync(async (req, res) => {
  if (!oid(req.params.id)) throw new AppError('Listing not found', 404);
  const listing: any = await Listings.findOne({ _id: req.params.id, status: 'published', ...discoverableListingFilter }).lean();
  if (!listing || !(await sellerIsDiscoverable(listing.sellerId))) throw new AppError('Listing not found', 404);
  const relatedFilters = [{ category: listing.category },
    ...(listing.tags?.length ? [{ tags: { $in: listing.tags } }] : []),
    ...(listing.subject ? [{ subject: listing.subject }] : [])];
  const related = await Listings.aggregate([{ $match: { _id: { $ne: listing._id }, status: 'published', ...discoverableListingFilter, $or: relatedFilters } },
    visibleSellerLookup, { $match: { 'visibleSeller.0': { $exists: true } } }, ...approvedSellerLookupStages('sellerId'),
    { $sort: { salesCount: -1, publishedAt: -1, _id: -1 } }, { $limit: 6 }]).option({ maxTimeMS: 5000 });
  res.set('Cache-Control', 'no-store').json({ success: true, data: { items: related.map(safe) } });
}));

router.use('/moderation', restrictionRoutes(activeAccountGuard, mutationGuard));
router.use(commerceRoutes);
router.all('*', (_req, res) => res.status(404).json({ success: false, message: 'Route not found', data: null, errors: [] }));
export default router;
