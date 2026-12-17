import mongoose from 'mongoose';
import { MarketplaceSourcePreparationRequest, MarketplaceSourcePreparationSnapshot, MarketplaceSourcePreparation, type MarketplacePreparedSource } from '@quizfocus/contracts/v1/marketplace-source-preparation.js';
import Listings from '../models/MarketplaceListing.model.js';
import Preparations from '../models/MarketplaceSourcePreparation.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { captureListingSource } from './source-capture-client.js';
import { preparationDigest, preparationHash } from './source-preparation-hash.js';
import { reserveSourcePreparation } from './listing-action-limit.service.js';
import { assertApprovedActiveSeller } from './seller-capability.service.js';

type Listing = InstanceType<typeof Listings>;
const oid = /^[a-f\d]{24}$/, uuid = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
function identifier(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof mongoose.Types.ObjectId) return value.toHexString();
  throw new AppError('Invalid listing source identity', 409);
}
function references(listing: Listing) {
  return (listing.contents.length ? listing.contents : listing.contentRef ? [listing.contentRef] : []).map(ref => {
    const contentType = ref.contentType || ref.type;
    if (contentType !== 'quiz' && contentType !== 'educational_resource') throw new AppError('Unsupported listing source', 409);
    return { contentType, contentId: identifier(ref.contentId).toLowerCase() };
  });
}
/** Metadata hash excludes changing engagement/operational counters, but includes every seller-editable term/sample. */
export function listingPreparationFingerprint(listing: Listing): string {
  const values: Record<string, unknown> = {};
  for (const field of ['title', 'description', 'summary', 'price', 'currency', 'isFree', 'licenseType', 'allowDownload', 'allowReuse',
    'tags', 'category', 'subject', 'difficulty', 'coverAssetId', 'thumbnailUrl', 'verificationResponse']) values[field] = listing.get(field) ?? null;
  values.contents = references(listing);
  values.previewPages = listing.previewPages.map(page => ({ assetId: page.assetId, pageNumber: page.pageNumber, textSnippet: page.textSnippet }));
  return preparationDigest(JSON.stringify(values));
}
function view(record: { _id: mongoose.Types.ObjectId; listingId: mongoose.Types.ObjectId; sellerId: mongoose.Types.ObjectId;
  keyHash: string; hash: string; snapshot: MarketplaceSourcePreparationSnapshot; createdAt: Date }): MarketplaceSourcePreparation {
  const parsed = MarketplaceSourcePreparationSnapshot.safeParse(record.snapshot);
  if (!parsed.success || parsed.data.listingId !== String(record.listingId) || parsed.data.sellerId !== String(record.sellerId) ||
    preparationHash(parsed.data) !== record.hash || !/^[a-f\d]{64}$/.test(record.keyHash) || record.keyHash.slice(0, 24) !== String(record._id) ||
    !(record.createdAt instanceof Date) || !Number.isFinite(record.createdAt.getTime())) throw new AppError('Source preparation integrity check failed', 503);
  return MarketplaceSourcePreparation.parse({ preparationId: String(record._id), hash: record.hash,
    snapshot: parsed.data, createdAt: record.createdAt.toISOString() });
}
export async function prepareListingSources(listing: Listing, sellerId: string, token: string, key: string, input: unknown) {
  const request = MarketplaceSourcePreparationRequest.safeParse(input);
  if (!request.success || !uuid.test(key) || !oid.test(sellerId) || !token) throw new AppError('Valid source versions and UUID Idempotency-Key are required', 400);
  const listingId = String(listing._id);
  if (String(listing.sellerId) !== sellerId) throw new AppError('Listing not found', 404);
  await assertApprovedActiveSeller(sellerId);
  const keyHash = preparationDigest(`marketplace-source-preparation-v1:${sellerId}:${key.toLowerCase()}`), preparationId = keyHash.slice(0, 24);
  const requestHash = preparationDigest(JSON.stringify({ listingId, request: request.data }));
  const previous = await Preparations.findById(preparationId).select('+keyHash +requestHash');
  if (previous) {
    if (String(previous.sellerId) !== sellerId || String(previous.listingId) !== listingId || previous.requestHash !== requestHash)
      throw new AppError('Preparation key was already used for another request', 409);
    return { preparation: view(previous), created: false };
  }
  if (listing.deletedAt || !['draft', 'rejected', 'archived'].includes(listing.status)) throw new AppError('Prepare an editable listing before submission', 409);
  if ((listing.__v ?? 0) !== request.data.expectedVersion) throw new AppError('Listing changed. Refresh before preparing sources.', 409);
  try { await listing.validate(); }
  catch { throw new AppError('Listing metadata must be corrected before source preparation', 409); }
  const refs = references(listing);
  if (refs.length !== request.data.sources.length || refs.some((ref, index) => {
    const source = request.data.sources[index]; return !source || source.contentType !== ref.contentType || source.contentId.toLowerCase() !== ref.contentId;
  })) throw new AppError('Source versions must match every listing resource in order', 400);
  await reserveSourcePreparation(sellerId);
  const fingerprint = listingPreparationFingerprint(listing), sources: MarketplacePreparedSource[] = [];
  const deadline = AbortSignal.timeout(60000);
  for (const source of request.data.sources) sources.push(await captureListingSource(source, sellerId, token, preparationId, deadline));
  await assertApprovedActiveSeller(sellerId);
  const snapshot = MarketplaceSourcePreparationSnapshot.parse({ schemaVersion: 1, scope: 'review_preparation', listingId, sellerId,
    listingVersion: request.data.expectedVersion, listingRevision: listing.currentRevision, listingFingerprint: fingerprint, sources });
  const version = request.data.expectedVersion;
  const touched = await Listings.updateOne({ _id: listing._id, sellerId, deletedAt: null, status: { $in: ['draft', 'rejected', 'archived'] },
    ...(version === 0 ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] } : { __v: version }) },
  { $inc: { sourcePreparationFence: 1 } }, { timestamps: false });
  if (!touched.matchedCount) throw new AppError('Listing changed while its sources were captured. Refresh before retrying.', 409);
  const current = await Listings.findById(listing._id);
  if (!current || (current.__v ?? 0) !== version || listingPreparationFingerprint(current) !== fingerprint)
    throw new AppError('Listing changed while its sources were captured. Refresh before retrying.', 409);
  let result;
  try { result = await new Preparations({ _id: new mongoose.Types.ObjectId(preparationId), listingId: listing._id, sellerId,
    keyHash, requestHash, hash: preparationHash(snapshot), snapshot }).save(); }
  catch (error) {
    if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 11000)) throw error;
    result = await Preparations.findById(preparationId).select('+keyHash +requestHash');
  }
  if (!result || result.requestHash !== requestHash || String(result.sellerId) !== sellerId || String(result.listingId) !== listingId)
    throw new AppError('Preparation key was already used for another request', 409);
  return { preparation: view(result), created: true };
}
export async function readListingSourcePreparation(listingId: string, preparationId: string, sellerId: string): Promise<MarketplaceSourcePreparation> {
  if (![listingId, preparationId, sellerId].every(value => oid.test(value))) throw new AppError('Source preparation not found', 404);
  const record = await Preparations.findOne({ _id: preparationId, listingId, sellerId }).select('+keyHash');
  if (!record) throw new AppError('Source preparation not found', 404);
  return view(record);
}
