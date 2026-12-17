import mongoose from 'mongoose';
import { MarketplacePurchaseSnapshot, MarketplacePurchaseVersion } from '@quizfocus/contracts/v1/marketplace-version.js';
import Versions from '../models/MarketplacePurchaseVersion.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { purchaseSnapshotHash, purchaseVersionIdentifier } from './purchase-snapshot-hash.js';
export { purchaseSnapshotHash } from './purchase-snapshot-hash.js';

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const id = (value: unknown) => typeof value === 'string' ? value : value instanceof mongoose.Types.ObjectId ? value.toHexString() : '';
function view(value: unknown) {
  if (!record(value) || !(value.createdAt instanceof Date)) throw new AppError('Purchase version is unavailable', 503);
  const parsed = MarketplacePurchaseVersion.safeParse({ versionId: id(value._id), hash: value.hash, createdAt: value.createdAt.toISOString(), snapshot: value.snapshot });
  if (!parsed.success || parsed.data.hash !== purchaseSnapshotHash(parsed.data.snapshot) || parsed.data.versionId !== purchaseVersionIdentifier(parsed.data.hash) || id(value.listingId) !== parsed.data.snapshot.listingId ||
      id(value.sellerId) !== parsed.data.snapshot.sellerId) throw new AppError('Purchase version integrity check failed', 503);
  return parsed.data;
}
export async function capturePurchaseVersion(listing: unknown) {
  if (!record(listing) || typeof listing.price !== 'number') throw new AppError('Purchase terms are unavailable', 409);
  const amountMinor = Math.round(listing.price * 100);
  if (!Number.isSafeInteger(amountMinor) || Math.abs(amountMinor - listing.price * 100) > 1e-6) throw new AppError('Invalid purchase precision', 409);
  const refs = Array.isArray(listing.contents) && listing.contents.length ? listing.contents : [listing.contentRef];
  const snapshot = MarketplacePurchaseSnapshot.safeParse({ schemaVersion: 1, listingId: id(listing._id), sellerId: id(listing.sellerId),
    listingRevision: listing.currentRevision ?? 1, title: listing.title, description: listing.description ?? '', amountMinor, currency: listing.currency,
    licenseType: listing.licenseType ?? 'single_user', allowDownload: listing.allowDownload === true, allowReuse: listing.allowReuse === true,
    sourceBinding: 'live_source_references', contents: refs.map(ref => record(ref) ? { contentType: ref.contentType || ref.type, contentId: id(ref.contentId) } : null) });
  if (!snapshot.success) throw new AppError('Listing terms cannot be captured. The seller must correct this listing before acquisition.', 409);
  const hash = purchaseSnapshotHash(snapshot.data), versionId = new mongoose.Types.ObjectId(purchaseVersionIdentifier(hash));
  let existing = await Versions.findById(versionId).lean();
  if (!existing) {
    try { existing = (await Versions.create({ _id: versionId, listingId: snapshot.data.listingId, sellerId: snapshot.data.sellerId, hash, snapshot: snapshot.data })).toObject(); }
    catch (error: unknown) {
      if (!record(error) || error.code !== 11000) throw error;
      existing = await Versions.findById(versionId).lean();
    }
  }
  const result = view(existing);
  if (result.hash !== hash) throw new AppError('Purchase version collision', 503);
  return result;
}
export async function readPurchaseVersion(versionId: string, hash?: string, listingId?: string) {
  if (!/^[a-f\d]{24}$/i.test(versionId)) throw new AppError('Purchase version is unavailable', 503);
  const stored = await Versions.findOne({ _id: versionId, ...(listingId ? { listingId } : {}) }).lean();
  if (!stored && listingId) throw new AppError('Purchase version not found', 404);
  const result = view(stored);
  if (hash !== undefined && hash !== result.hash) throw new AppError('Purchase version binding does not match', 503);
  return result;
}
export async function boundPurchaseVersion(value: unknown) {
  if (!record(value)) throw new AppError('Invalid license binding', 503);
  const versionId = id(value.purchaseVersionId), hash = value.purchaseVersionHash;
  if (value.purchaseVersionId == null && hash == null) return null; // Historical records remain explicitly unversioned.
  if (!versionId || typeof hash !== 'string') throw new AppError('Incomplete purchase version binding', 503);
  const result = await readPurchaseVersion(versionId, hash);
  if (result.snapshot.listingId !== id(value.listingId)) throw new AppError('Cross-listing purchase version binding', 503);
  return result;
}
