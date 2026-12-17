import mongoose from 'mongoose';
import type { ClientSession } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { MediaReleaseSnapshot, MediaReleaseManifest, MediaReleaseRequest, MediaReleaseCaptureStatus, MediaReleaseStorage } from '@quizfocus/contracts/v1/media-source-release.js';
import MediaAsset from '../models/MediaAsset.model.js';
import Releases from '../models/MediaSourceRelease.model.js';
import { MediaReleaseDraft as Drafts, MediaReleaseReceipt as Receipts, MediaReleaseBudget as Budgets } from '../models/MediaReleaseCapture.model.js';
import { AppError } from '../middleware/error.middleware.js';
import env from '../config/env.js';
import { educationalFileKind } from './educationalFilePolicy.js';
import { resourceReleaseHash, resourceReleaseId, releaseDigest } from './resourceReleaseIdentity.js';
import { captureResourceReleaseBytes, openResourceReleaseBytes, resourceReleaseBytesExist } from './resourceReleaseStorage.js';

const objectId = /^[a-f\d]{24}$/, uuid = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
const maximumFileBytes = Math.min(env.MEDIA_EDUCATIONAL_MAX_FILE_SIZE, 1024 ** 3);
let inFlight = 0, recovering = false;
export class ResourceCaptureError extends AppError {
  constructor(readonly captureId: string, error: unknown) {
    super(error instanceof AppError ? error.message : 'Resource capture is temporarily unavailable', error instanceof AppError ? error.statusCode : 503);
  }
}
const duplicate = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
function owner(value: string): void { if (!objectId.test(value)) throw new AppError('Authentication required', 401); }
export async function initializeResourceReleases(): Promise<void> {
  await Promise.all([Releases.init(), Drafts.init(), Receipts.init(), Budgets.init()]);
}

async function requireTransactions(): Promise<void> {
  if (!mongoose.connection.db || mongoose.connection.readyState !== 1) throw new AppError('Resource release storage is unavailable', 503);
  const hello: unknown = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!(typeof hello === 'object' && hello !== null && (('setName' in hello && typeof hello.setName === 'string') ||
    ('msg' in hello && hello.msg === 'isdbgrid')))) throw new AppError('Resource releases require transactional media storage', 503);
}
function transaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(work, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 5000 });
}
async function admission(ownerId: string): Promise<void> {
  try { await Budgets.updateOne({ _id: ownerId }, { $setOnInsert: { allocatedBytes: 0, allocatedReleases: 0, readyBytes: 0,
    readyReleases: 0, requestWindow: 0, requestCount: 0 } }, { upsert: true }); }
  catch (error) { if (!duplicate(error)) throw error; }
  const current = await Budgets.findById(ownerId);
  if (!current || !Number.isSafeInteger(current.requestWindow) || current.requestWindow < 0 ||
    !Number.isSafeInteger(current.requestCount) || current.requestCount < 0) throw new AppError('Resource capture counter is unavailable', 503);
  const window = Math.floor(Date.now() / 60000);
  const charged = await Budgets.updateOne({ _id: ownerId, $or: [{ requestWindow: { $lt: window } }, { requestWindow: window, requestCount: { $lt: 20 } }] }, [
    { $set: { requestCount: { $cond: [{ $eq: ['$requestWindow', window] }, { $add: ['$requestCount', 1] }, 1] }, requestWindow: window } },
  ]);
  if (!charged.modifiedCount) throw new AppError('Resource capture request limit reached. Retry in one minute.', 429);
}

function verifiedManifest(record: { _id: mongoose.Types.ObjectId; ownerId: string; assetId: string; hash: string; snapshot: MediaReleaseSnapshot; createdAt: Date }): MediaReleaseManifest {
  const snapshot = MediaReleaseSnapshot.safeParse(record.snapshot);
  if (!snapshot.success || snapshot.data.ownerId !== record.ownerId || snapshot.data.assetId !== record.assetId ||
    resourceReleaseHash(snapshot.data) !== record.hash || resourceReleaseId(record.hash) !== String(record._id) ||
    !(record.createdAt instanceof Date) || !Number.isFinite(record.createdAt.getTime())) throw new AppError('Resource release integrity check failed', 503);
  return MediaReleaseManifest.parse({ schemaVersion: 1, id: String(record._id), hash: record.hash,
    snapshot: snapshot.data, createdAt: record.createdAt.toISOString() });
}
function verifiedDraft(record: { _id: mongoose.Types.ObjectId; ownerId: string; assetId: string; hash: string; snapshot: MediaReleaseSnapshot }): MediaReleaseSnapshot {
  const result = MediaReleaseSnapshot.safeParse(record.snapshot);
  if (!result.success || result.data.ownerId !== record.ownerId || result.data.assetId !== record.assetId ||
    resourceReleaseHash(result.data) !== record.hash || resourceReleaseId(record.hash) !== String(record._id))
    throw new AppError('Resource capture integrity check failed', 503);
  return result.data;
}
function byteReference(snapshot: MediaReleaseSnapshot) { return { ownerId: snapshot.ownerId, hash: snapshot.contentHash, bytes: snapshot.bytes }; }
function storageReport(budget: { allocatedBytes: number; allocatedReleases: number; readyBytes: number; readyReleases: number } | null) {
  const result = MediaReleaseStorage.safeParse({ allocatedBytes: budget?.allocatedBytes ?? 0, allocatedReleases: budget?.allocatedReleases ?? 0,
    readyBytes: budget?.readyBytes ?? 0, readyReleases: budget?.readyReleases ?? 0,
    maximumBytes: env.MEDIA_RELEASE_MAX_STORAGE_BYTES, maximumReleases: env.MEDIA_RELEASE_MAX_COUNT });
  if (!result.success) throw new AppError('Resource preservation counter is unavailable', 503);
  return result.data;
}
async function verifyBytes(snapshot: MediaReleaseSnapshot): Promise<void> {
  const file = await openResourceReleaseBytes(env.MEDIA_STORAGE_PATH, byteReference(snapshot), maximumFileBytes); await file.close();
}

async function prepare(ownerId: string, assetId: string, input: unknown, key: string): Promise<string> {
  owner(ownerId);
  const request = MediaReleaseRequest.safeParse(input);
  if (!request.success || !uuid.test(assetId) || !uuid.test(key)) throw new AppError('Valid source version and UUID Idempotency-Key are required', 400);
  await requireTransactions(); await admission(ownerId);
  const captureId = resourceReleaseId(releaseDigest(`media-release-capture-v1:${ownerId}:${key.toLowerCase()}`));
  const requestHash = releaseDigest(JSON.stringify({ ownerId, assetId, request: request.data }));
  const reserve = async (session: ClientSession) => {
    const receipt = await Receipts.findById(captureId).session(session);
    if (receipt) {
      if (receipt.ownerId !== ownerId || receipt.assetId !== assetId || receipt.requestHash !== requestHash)
        throw new AppError('Idempotency-Key was already used for a different capture', 409);
      return captureId;
    }
    const asset = await MediaAsset.findOne({ _id: assetId, ownerId, purpose: 'educational-resource', deletedAt: null }).select('+sourcePath').session(session);
    if (!asset) throw new AppError('Resource not found', 404);
    if (asset.status !== 'ready' || asset.sanitized !== true || !asset.sourcePath || !(asset.updatedAt instanceof Date) ||
      !Number.isFinite(asset.updatedAt.getTime()) || asset.updatedAt.toISOString() !== request.data.expectedUpdatedAt)
      throw new AppError('Resource changed or is not ready for release', 409);
    const kind = educationalFileKind(asset.originalName, asset.sourceMimeType, asset.assetType);
    if (kind !== asset.kind || (asset.checksumSha256 && asset.checksumSha256 !== asset.fileHash)) throw new AppError('Resource source metadata is inconsistent', 409);
    if (asset.sourceSize > maximumFileBytes) throw new AppError('Resource exceeds the release file limit', 413);
    const parsed = MediaReleaseSnapshot.safeParse({ schemaVersion: 1, ownerId, assetId, sourceUpdatedAt: asset.updatedAt.toISOString(),
      kind, filename: asset.originalName, mimeType: asset.sourceMimeType, contentHash: asset.fileHash, bytes: asset.sourceSize, byteBinding: 'sealed_original' });
    if (!parsed.success) throw new AppError('Resource source metadata is incomplete', 409);
    const snapshot = parsed.data, hash = resourceReleaseHash(snapshot), releaseId = resourceReleaseId(hash);
    // Parent write records a consistent source version; file copying runs only after this transaction commits.
    await MediaAsset.updateOne({ _id: assetId, ownerId, updatedAt: asset.updatedAt, status: 'ready', sanitized: true, deletedAt: null },
      { $inc: { sourceReleaseFence: 1 } }, { session, timestamps: false });
    const existing = await Drafts.findById(releaseId).session(session);
    if (existing) {
      if (existing.ownerId !== ownerId || existing.hash !== hash) throw new AppError('Resource release identity conflict', 503);
      verifiedDraft(existing);
    } else {
      const budget = await Budgets.findById(ownerId).session(session);
      if (!budget) throw new AppError('Resource preservation counter is unavailable', 503);
      storageReport(budget);
      if (budget.allocatedBytes + snapshot.bytes > env.MEDIA_RELEASE_MAX_STORAGE_BYTES || budget.allocatedReleases + 1 > env.MEDIA_RELEASE_MAX_COUNT)
        throw new AppError('Resource preservation allowance is full', 429);
      await Budgets.updateOne({ _id: ownerId }, { $inc: { allocatedBytes: snapshot.bytes, allocatedReleases: 1 } }, { session });
      await new Drafts({ _id: new mongoose.Types.ObjectId(releaseId), ownerId, assetId, hash, snapshot, sourcePath: asset.sourcePath }).save({ session });
    }
    await new Receipts({ _id: new mongoose.Types.ObjectId(captureId), ownerId, assetId, requestHash, releaseId }).save({ session });
    return captureId;
  };
  // A simultaneous identical receipt insert may race at its unique primary key; reconcile it, never reserve twice.
  try { return await transaction(reserve); }
  catch (error) {
    if (!duplicate(error)) throw error;
    const receipt = await Receipts.findById(captureId);
    if (receipt && receipt.ownerId === ownerId && receipt.assetId === assetId && receipt.requestHash === requestHash) return captureId;
    if (receipt) throw new AppError('Idempotency-Key was already used for a different capture', 409);
    return transaction(reserve);
  }
}

async function complete(releaseId: string, ownerId: string): Promise<MediaReleaseManifest> {
  if (inFlight >= 2) throw new AppError('Resource capture is busy. Retry shortly.', 429);
  inFlight++;
  try {
    const previous = await Releases.findOne({ _id: releaseId, ownerId });
    if (previous) { const manifest = verifiedManifest(previous); await verifyBytes(manifest.snapshot); return manifest; }
    const leaseToken = randomUUID(), now = new Date();
    const claim = await Drafts.findOneAndUpdate({ _id: releaseId, ownerId, state: 'pending',
      $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }] },
    { $set: { leaseToken, leaseUntil: new Date(now.getTime() + 120000) }, $inc: { attempts: 1 } }, { new: true }).select('+sourcePath +leaseToken');
    if (!claim) {
      const finished = await Releases.findOne({ _id: releaseId, ownerId });
      if (finished) { const manifest = verifiedManifest(finished); await verifyBytes(manifest.snapshot); return manifest; }
      throw new AppError('Resource capture is in progress. Retry with the same key.', 409);
    }
    let committing = false;
    try {
      const snapshot = verifiedDraft(claim), reference = byteReference(snapshot);
      if (!await resourceReleaseBytesExist(env.MEDIA_STORAGE_PATH, reference)) await captureResourceReleaseBytes({
        storageRoot: env.MEDIA_STORAGE_PATH, ownerId, assetId: snapshot.assetId, sourcePath: claim.sourcePath,
        expectedHash: snapshot.contentHash, expectedBytes: snapshot.bytes, maximumBytes: maximumFileBytes,
      });
      await verifyBytes(snapshot);
      committing = true;
      return await transaction(async session => {
        const draft = await Drafts.findOne({ _id: releaseId, ownerId, state: 'pending', leaseToken, leaseUntil: { $gt: new Date() } }).session(session);
        if (!draft) throw new AppError('Resource capture lease changed. Retry with the same key.', 409);
        const payload = verifiedDraft(draft);
        if (resourceReleaseHash(payload) !== claim.hash) throw new AppError('Resource capture integrity check failed', 503);
        const budget = await Budgets.findById(ownerId).session(session);
        if (!budget) throw new AppError('Resource preservation counter is unavailable', 503);
        const storage = storageReport(budget);
        if (storage.readyBytes + snapshot.bytes > storage.allocatedBytes || storage.readyReleases + 1 > storage.allocatedReleases)
          throw new AppError('Resource preservation reservation is unavailable', 503);
        let release = await Releases.findById(releaseId).session(session);
        if (!release) release = await new Releases({ _id: draft._id, ownerId, assetId: snapshot.assetId, hash: claim.hash, snapshot }).save({ session });
        const manifest = verifiedManifest(release);
        if (manifest.hash !== claim.hash || manifest.snapshot.ownerId !== ownerId || manifest.snapshot.assetId !== snapshot.assetId)
          throw new AppError('Resource release identity conflict', 503);
        await Drafts.updateOne({ _id: releaseId, leaseToken, state: 'pending' }, { $set: { state: 'ready', lastFailureCode: '' },
          $unset: { leaseToken: 1, leaseUntil: 1 } }, { session });
        await Budgets.updateOne({ _id: ownerId }, { $inc: { readyBytes: snapshot.bytes, readyReleases: 1 } }, { session });
        return manifest;
      });
    } catch (error) {
      const code = committing ? 'COMMIT_UNAVAILABLE' : error instanceof AppError && error.statusCode === 409 ? 'SOURCE_CHANGED' : 'STORAGE_UNAVAILABLE';
      await Drafts.updateOne({ _id: releaseId, leaseToken, state: 'pending' }, { $set: { lastFailureCode: code,
        nextAttemptAt: new Date(Date.now() + Math.min(3600000, 30000 * 2 ** Math.min(claim.attempts - 1, 7))) },
      $unset: { leaseToken: 1, leaseUntil: 1 } }).catch(() => console.warn('Resource capture recovery receipt update deferred'));
      throw error;
    }
  } finally { inFlight--; }
}

export async function captureResourceRelease(ownerId: string, assetId: string, input: unknown, key: string): Promise<MediaReleaseCaptureStatus> {
  const captureId = await prepare(ownerId, assetId.toLowerCase(), input, key);
  const receipt = await Receipts.findOne({ _id: captureId, ownerId });
  if (!receipt) throw new AppError('Resource capture receipt is unavailable', 503);
  try { await complete(String(receipt.releaseId), ownerId); }
  catch (error) { throw new ResourceCaptureError(captureId, error); }
  return readResourceCapture(ownerId, captureId);
}
export async function readResourceCapture(ownerId: string, captureId: string): Promise<MediaReleaseCaptureStatus> {
  owner(ownerId); if (!objectId.test(captureId)) throw new AppError('Invalid capture identifier', 400);
  const receipt = await Receipts.findOne({ _id: captureId, ownerId });
  if (!receipt) throw new AppError('Resource capture not found', 404);
  const draft = await Drafts.findOne({ _id: receipt.releaseId, ownerId });
  if (!draft || draft.assetId !== receipt.assetId) throw new AppError('Resource capture integrity check failed', 503);
  verifiedDraft(draft);
  const release = draft.state === 'ready' ? await Releases.findOne({ _id: receipt.releaseId, ownerId }) : null;
  if (draft.state === 'ready' && !release) throw new AppError('Resource release record is unavailable', 503);
  return MediaReleaseCaptureStatus.parse({ captureId, releaseId: String(receipt.releaseId), state: draft.state, attempts: draft.attempts,
    lastFailureCode: draft.lastFailureCode, createdAt: receipt.createdAt.toISOString(), release: release ? verifiedManifest(release) : null });
}
export async function readResourceRelease(ownerId: string, assetId: string, releaseId: string): Promise<MediaReleaseManifest> {
  owner(ownerId); if (!objectId.test(releaseId) || !uuid.test(assetId)) throw new AppError('Invalid resource release identifier', 400);
  const release = await Releases.findOne({ _id: releaseId, ownerId, assetId: assetId.toLowerCase() });
  if (!release) throw new AppError('Resource release not found', 404);
  return verifiedManifest(release);
}
export async function readResourcePreservationBudget(ownerId: string) {
  owner(ownerId); const budget = await Budgets.findById(ownerId);
  return storageReport(budget);
}
export async function recoverResourceReleaseCaptures(): Promise<void> {
  if (recovering) return;
  recovering = true;
  try {
    const now = new Date(), rows = await Drafts.find({ state: 'pending', nextAttemptAt: { $lte: now },
      $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }] }).sort({ nextAttemptAt: 1 }).limit(5).select('_id ownerId');
    if (rows.length) await requireTransactions();
    for (const row of rows) await complete(String(row._id), row.ownerId).catch(() => console.warn('Resource capture remains pending recovery'));
  } finally { recovering = false; }
}
