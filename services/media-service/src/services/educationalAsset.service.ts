import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto, { randomUUID } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Response } from 'express';
import type { UpdateQuery } from 'mongoose';
import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import MediaAsset from '../models/MediaAsset.model.js';
import type { MediaAssetRecord } from '../models/MediaAsset.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { assetIdPattern, parseRange } from './clipPolicy.js';
import { validateTransition } from './educationalStateMachine.js';
import { assertMarketplaceAssetAccess } from './marketplaceAccess.service.js';
import { recordMarketplaceDownload } from './marketplaceDownload.service.js';
import { educationalFileKind } from './educationalFilePolicy.js';
import { asRecord, isRecord, errorMessage, type AuthenticatedViewer, type MediaRequest } from '../utils/requestValues.js';

/**
 * Validates creator storage quotas: single file size, active volume quota, and upload count quota.
 */
export async function checkCreatorQuota(ownerId: string, incomingFileSize: unknown, userRole = 'user') {
  if (
    typeof incomingFileSize !== 'number' ||
    !Number.isFinite(incomingFileSize) ||
    incomingFileSize <= 0
  ) {
    throw new AppError('File size must be a positive number', 400);
  }

  if (incomingFileSize > env.MEDIA_EDUCATIONAL_MAX_FILE_SIZE) {
    const maxMb = Math.round(env.MEDIA_EDUCATIONAL_MAX_FILE_SIZE / (1024 * 1024));
    throw new AppError(`File exceeds maximum limit of ${maxMb}MB`, 413, {
      fileSize: incomingFileSize,
      maxAllowed: env.MEDIA_EDUCATIONAL_MAX_FILE_SIZE,
    });
  }

  // Admins bypass storage volume and count quotas
  if (userRole === 'admin') {
    return { currentBytes: 0, currentCount: 0 };
  }

  const [usage] = await MediaAsset.aggregate<{ totalBytes: number; assetCount: number }>([
    {
      $match: {
        ownerId: String(ownerId),
        purpose: 'educational-resource',
        deletedAt: null,
        status: { $nin: ['rejected', 'cancelled'] },
      },
    },
    {
      $group: {
        _id: '$ownerId',
        totalBytes: { $sum: '$sourceSize' },
        assetCount: { $sum: 1 },
      },
    },
  ]);

  const currentBytes = usage?.totalBytes || 0;
  const currentCount = usage?.assetCount || 0;

  if (currentCount + 1 > env.MEDIA_CREATOR_MAX_ASSET_COUNT) {
    throw new AppError('Creator asset count quota exceeded', 429, {
      currentCount,
      limit: env.MEDIA_CREATOR_MAX_ASSET_COUNT,
    });
  }

  if (currentBytes + incomingFileSize > env.MEDIA_CREATOR_MAX_STORAGE_BYTES) {
    throw new AppError('Creator storage volume quota exceeded', 429, {
      currentBytes,
      incomingFileSize,
      limit: env.MEDIA_CREATOR_MAX_STORAGE_BYTES,
    });
  }

  return { currentBytes, currentCount };
}

/**
 * Creates a signed JWT upload token (15m expiry).
 */
export function createSignedUploadToken(assetId: string, ownerId: string) {
  return jwt.sign(
    {
      assetId,
      ownerId,
      scope: 'educational-upload',
    },
    env.JWT_SECRET,
    {
      algorithm: 'HS256',
      jwtid: randomUUID(),
      audience: 'quizfocus-media',
      issuer: 'quizfocus-media-service',
      expiresIn: '15m',
    }
  );
}

/**
 * Verifies a signed JWT upload token.
 */
export function verifySignedUploadToken(token: unknown, assetId?: string) {
  if (!token) throw new AppError('Upload authorization token is required', 401);
  let decoded: unknown;
  try {
    if (typeof token !== 'string') throw new Error();
    decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
      audience: 'quizfocus-media',
      issuer: 'quizfocus-media-service',
    });
  } catch {
    throw new AppError('Upload token expired or invalid', 401);
  }
  if (!isRecord(decoded) || decoded.scope !== 'educational-upload' || typeof decoded.ownerId !== 'string' ||
      typeof decoded.assetId !== 'string' || (assetId && decoded.assetId !== assetId)) {
    throw new AppError('Invalid upload token scope or target', 403);
  }
  return { ...decoded, assetId: decoded.assetId, ownerId: decoded.ownerId, scope: decoded.scope };
}

/**
 * Creates a short-lived, session-bound access grant.
 */
export function createSignedAccessGrant(assetId: string, viewerId: string, role = 'user', sessionId: string | null = null, listingId?: unknown) {
  return jwt.sign(
    {
      assetId,
      viewerId,
      role,
      sessionId,
      ...(listingId ? { marketplaceListingId: listingId } : {}),
      scope: 'educational-access',
    },
    env.JWT_SECRET,
    {
      algorithm: 'HS256',
      jwtid: randomUUID(),
      audience: 'quizfocus-media',
      issuer: 'quizfocus-media-service',
      expiresIn: '2m',
    }
  );
}

/**
 * Verifies a signed JWT access grant.
 */
export function verifySignedAccessGrant(token: unknown, assetId?: string) {
  if (!token) throw new AppError('Access authorization token is required', 401);
  let decoded: unknown;
  try {
    if (typeof token !== 'string') throw new Error();
    decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
      audience: 'quizfocus-media',
      issuer: 'quizfocus-media-service',
    });
  } catch {
    throw new AppError('Access grant expired or invalid', 401);
  }
  if (!isRecord(decoded) || decoded.scope !== 'educational-access' || typeof decoded.viewerId !== 'string' ||
      typeof decoded.assetId !== 'string' || (assetId && decoded.assetId !== assetId)) {
    throw new AppError('Invalid access grant scope or target', 403);
  }
  return {
    ...decoded,
    assetId: decoded.assetId, viewerId: decoded.viewerId, scope: decoded.scope,
    sessionId: decoded.sessionId, marketplaceListingId: decoded.marketplaceListingId,
    jti: typeof decoded.jti === 'string' ? decoded.jti : undefined,
  };
}

const uploadWindows = new Map<string, number[]>();

/**
 * Initiates an educational asset upload session.
 */
export async function initiateEducationalAsset(input: unknown, user: AuthenticatedViewer) {
  const { filename, mimeType, fileSize, checksumSha256, purpose = 'educational-resource', assetType } = asRecord(input);
  if (!filename || typeof filename !== 'string') {
    throw new AppError('Filename is required', 400);
  }
  if (!mimeType || typeof mimeType !== 'string') {
    throw new AppError('MimeType is required', 400);
  }
  if (purpose !== 'educational-resource') {
    throw new AppError('Invalid purpose for educational asset initiate', 400);
  }
  if (assetType != null && typeof assetType !== 'string') throw new AppError('File type and MIME type do not match a supported resource', 400);
  const kind = educationalFileKind(filename, mimeType, assetType);
  if (checksumSha256 && (typeof checksumSha256 !== 'string' || !/^[a-f\d]{64}$/i.test(checksumSha256))) {
    throw new AppError('Invalid SHA-256 checksum', 400);
  }
  const now = Date.now();
  const recent = (uploadWindows.get(user.id) || []).filter(time => now - time < 60000);
  if (recent.length >= 10) throw new AppError('Upload rate limit exceeded', 429);
  recent.push(now);
  uploadWindows.set(user.id, recent);

  await checkCreatorQuota(user.id, fileSize, user.role);

  const assetId = randomUUID();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
  const uploadToken = createSignedUploadToken(assetId, user.id);
  const uploadUrl = `/api/v1/media/assets/${assetId}/upload`;
  const safeFilename = path.basename(filename);

  const asset = await MediaAsset.create({
    _id: assetId,
    ownerId: user.id,
    kind,
    assetType: kind,
    status: 'initiated',
    purpose: 'educational-resource',
    originalName: safeFilename,
    sourceMimeType: mimeType,
    sourceSize: fileSize,
    fileHash: '',
    checksumSha256: checksumSha256 || null,
    uploadExpiresAt: expiresAt,
    referenceLeaseUntil: expiresAt,
    sanitized: false,
  });

  return {
    assetId: asset._id,
    uploadUrl,
    uploadToken,
    status: 'initiated',
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * Saves uploaded binary file to MEDIA_STORAGE_PATH, computes SHA-256 hash, and advances status to 'uploaded'.
 */
export async function saveEducationalAssetUpload(
  assetId: string, uploadToken: unknown, inputPayload: unknown, _originalName: unknown, clientChecksum?: unknown,
) {
  const grant = verifySignedUploadToken(uploadToken, assetId);

  if (!assetIdPattern.test(assetId)) {
    throw new AppError('Invalid asset ID', 400);
  }

  const asset = await MediaAsset.findOne({ _id: assetId, purpose: { $ne: 'chat-attachment' }, deletedAt: null });
  if (!asset) throw new AppError('Asset not found', 404);
  if (grant.ownerId !== asset.ownerId) throw new AppError('Upload authorization mismatch', 403);
  if (asset.status !== 'initiated') {
    throw new AppError(`Asset is not awaiting upload (current status: ${asset.status})`, 409);
  }
  if (asset.uploadExpiresAt && new Date(asset.uploadExpiresAt).getTime() < Date.now()) {
    throw new AppError('Upload session expired', 410);
  }

  const storageRoot = path.resolve(env.MEDIA_STORAGE_PATH);
  const assetDir = path.resolve(storageRoot, assetId);
  if (path.dirname(assetDir) !== storageRoot) {
    throw new AppError('Invalid storage path', 400);
  }
  await fsp.mkdir(assetDir, { recursive: true, mode: 0o700 });

  const ext = path.extname(asset.originalName).toLowerCase();
  const targetPath = path.join(assetDir, `source${ext}`);

  const hash = crypto.createHash('sha256');
  let bytesWritten = 0;

  if (clientChecksum && typeof clientChecksum !== 'string') throw new AppError('Invalid SHA-256 checksum', 400);
  let file;
  try {
    file = await fsp.open(targetPath, 'wx', 0o600);
  } catch (error) {
    if (asRecord(error).code === 'EEXIST') throw new AppError('An upload already holds this file. Retry after it finishes.', 409);
    throw error;
  }
  try {
    try {
      if (Buffer.isBuffer(inputPayload)) {
        bytesWritten = inputPayload.length;
        hash.update(inputPayload);
        await file.writeFile(inputPayload);
      } else if (inputPayload instanceof Readable) {
        const passThrough = new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            bytesWritten += chunk.length;
            if (bytesWritten > env.MEDIA_EDUCATIONAL_MAX_FILE_SIZE) {
              callback(new AppError('File exceeds maximum limit', 413));
              return;
            }
            hash.update(chunk);
            callback(null, chunk);
          },
        });
        await pipeline(inputPayload, passThrough, file.createWriteStream());
      } else {
        throw new AppError('Invalid upload payload', 400);
      }
    } finally {
      await file.close();
    }
  } catch (error) {
    await fsp.rm(targetPath, { force: true });
    throw error;
  }

  if (bytesWritten <= 0) {
    await fsp.rm(targetPath, { force: true });
    throw new AppError('Upload payload cannot be empty', 400);
  }
  if (bytesWritten !== asset.sourceSize) {
    await fsp.rm(targetPath, { force: true });
    throw new AppError('Upload size does not match initiated session', 400);
  }

  if (bytesWritten > env.MEDIA_EDUCATIONAL_MAX_FILE_SIZE) {
    await fsp.rm(targetPath, { force: true });
    const maxMb = Math.round(env.MEDIA_EDUCATIONAL_MAX_FILE_SIZE / (1024 * 1024));
    throw new AppError(`File exceeds maximum limit of ${maxMb}MB`, 413);
  }

  const sha256Hex = hash.digest('hex');

  const expectedChecksum = (typeof clientChecksum === 'string' && clientChecksum) || asset.checksumSha256;
  if (expectedChecksum && expectedChecksum.toLowerCase() !== sha256Hex.toLowerCase()) {
    await fsp.rm(targetPath, { force: true });
    throw new AppError('Checksum mismatch: payload corrupt or tampered', 400, {
      expected: expectedChecksum,
      actual: sha256Hex,
    });
  }

  asset.status = 'uploaded';
  asset.fileHash = sha256Hex;
  asset.checksumSha256 = sha256Hex;
  asset.sourcePath = targetPath;
  asset.sourceSize = bytesWritten;
  asset.content = {
    filePath: targetPath,
    mimeType: asset.sourceMimeType,
    fileSize: bytesWritten,
  };
  const contentKey = 'educational-content:' + sha256Hex;
  asset.uploadRequestId = contentKey;
  await MediaAsset.init();
  for (let attempt = 0; ; attempt++) {
    const owned = { ownerId: asset.ownerId, purpose: 'educational-resource', deletedAt: null, _id: { $ne: assetId } };
    const duplicate = await MediaAsset.findOne({ ...owned, fileHash: sha256Hex, status: 'ready' }) ||
      await MediaAsset.findOne({ ...owned, uploadRequestId: contentKey, status: { $ne: 'cancelled' } });
    if (duplicate) {
      await fsp.rm(assetDir, { recursive: true, force: true });
      asset.status = 'cancelled';
      asset.set('uploadRequestId', undefined);
      asset.set('sourcePath', undefined);
      asset.set('content', undefined);
      await asset.save();
      return { assetId: duplicate._id, status: duplicate.status, duplicate: true };
    }
    // Release only deleted/cancelled reservations. Failed files retain their bounded retry history.
    await MediaAsset.updateMany({ ownerId: asset.ownerId, purpose: 'educational-resource', uploadRequestId: contentKey,
      $or: [{ deletedAt: { $ne: null } }, { status: 'cancelled' }] }, { $unset: { uploadRequestId: 1 } });
    try {
      await asset.save();
      break;
    } catch (error) {
      if (asRecord(error).code !== 11000) throw error;
      if (attempt >= 2) throw new AppError('An identical resource is changing. Try the upload again.', 409);
    }
  }

  return {
    assetId: asset._id,
    status: 'uploaded',
    fileHash: sha256Hex,
    fileSize: bytesWritten,
  };
}

export async function processEducationalAsset(assetId: string) {
  const asset = await MediaAsset.findOne({ _id: assetId, ownerId: { $exists: true },
    purpose: 'educational-resource', deletedAt: null });
  if (!asset || !['uploaded', 'failed'].includes(asset.status)) throw new AppError('Asset cannot be processed', 409);
  // Old failed assets acquire the same reservation before a retry can create a second ready copy.
  asset.uploadRequestId = 'educational-content:' + asset.fileHash;
  try { await asset.save(); }
  catch (error) {
    if (asRecord(error).code !== 11000) throw error;
    await MediaAsset.updateOne({ _id: assetId, status: asset.status }, { $set: {
      failureCode: 'DUPLICATE_RESOURCE', failureReason: 'An identical resource already exists in your library.',
    } });
    throw new AppError('An identical resource already exists in your library.', 409);
  }
  await updateEducationalAssetStatus(assetId, { status: 'scanning' });
  try {
    const token = jwt.sign({ scope: 'educational-parse', assetId }, env.JWT_SECRET,
      { algorithm: 'HS256', audience: 'quizfocus-parser-job', issuer: 'quizfocus-media-service', expiresIn: '60s' });
    const response = await fetch(`${process.env.PARSER_SERVICE_URL || 'http://127.0.0.1:5003'}/api/v1/parser/jobs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-parser-job-token': token },
      body: JSON.stringify({ assetId, filename: asset.originalName, mimeType: asset.sourceMimeType }),
      signal: AbortSignal.timeout(env.MEDIA_PROCESS_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error('Parser service unavailable');
    const result: unknown = await response.json();
    if (!isRecord(result) || typeof result.success !== 'boolean') throw new Error('Malformed parser response');
    if (!result.success) {
      await updateEducationalAssetStatus(assetId, { status: result.status === 'quarantined' ? 'quarantined' :
        result.status === 'rejected' ? 'rejected' : 'failed', failureCode: result.failureCode || 'PROCESSING_FAILED' });
      return;
    }
    await updateEducationalAssetStatus(assetId, { status: 'processing' });
    await updateEducationalAssetStatus(assetId, { status: 'ready', metadata: result.metadata,
      previewRef: { artifact: { previewData: result.preview } } });
  } catch {
    await updateEducationalAssetStatus(assetId, { status: 'failed', failureCode: 'PROCESSING_UNAVAILABLE',
      failureReason: 'Processing service unavailable' });
  }
}

export async function cleanupAbandonedEducationalAssets() {
  const expired = await MediaAsset.find({ purpose: 'educational-resource',
    $or: [
      { status: 'initiated', uploadExpiresAt: { $lt: new Date() } },
      { status: 'cancelled' },
      { status: 'failed', processingAttempts: { $gte: 3 }, updatedAt: { $lt: new Date(Date.now() - 7 * 86400000) } },
    ],
  }).limit(100);
  const root = path.resolve(env.MEDIA_STORAGE_PATH);
  for (const asset of expired) {
    const dir = path.resolve(root, asset._id);
    if (path.dirname(dir) === root) await fsp.rm(dir, { recursive: true, force: true });
    await MediaAsset.deleteOne({ _id: asset._id, status: asset.status });
  }
}

/**
 * Updates educational asset lifecycle status with deterministic state machine guards.
 */
export async function updateEducationalAssetStatus(assetId: string, changes: unknown) {
  const { status: targetStatus, metadata, previewRef, failureReason, failureCode, leaseToken } = asRecord(changes);
  if (!assetIdPattern.test(assetId)) {
    throw new AppError('Invalid asset ID', 400);
  }

  const asset = await MediaAsset.findOne({ _id: assetId, purpose: { $ne: 'chat-attachment' }, deletedAt: null }).select('+sourcePath +content.filePath');
  if (!asset) throw new AppError('Asset not found', 404);

  validateTransition(asset.status, targetStatus, asset.processingAttempts);

  const updateSet: Partial<MediaAssetRecord> & { 'content.filePath'?: string } = { status: targetStatus };
  const releaseLease = { processingLeaseUntil: 1, processingLeaseToken: 1 };
  const updateOp: UpdateQuery<MediaAssetRecord> = { $set: updateSet };

  if (metadata !== undefined) {
    updateSet.metadata =
      isRecord(metadata)
        ? { ...asRecord(asset.metadata), ...metadata }
        : metadata;
  }

  if (previewRef !== undefined) {
    updateSet.previewRef = previewRef;
  }

  if (targetStatus === 'ready') {
    updateSet.sanitized = true;
    updateSet.failureReason = '';
    updateSet.failureCode = '';
    updateOp.$unset = releaseLease;
  } else if (targetStatus === 'quarantined') {
    updateSet.quarantinedAt = new Date();
    updateSet.quarantineReason = typeof failureReason === 'string' && failureReason ? failureReason : 'Security threat detected';
    updateOp.$unset = releaseLease;

    // Isolate file into quarantine directory
    const sourceFilePath = asset.content?.filePath || asset.sourcePath;
    if (sourceFilePath && fs.existsSync(sourceFilePath)) {
      const quarantineDir = path.resolve(env.MEDIA_STORAGE_PATH, '.quarantine', assetId);
      await fsp.mkdir(quarantineDir, { recursive: true });
      const targetQuarantineFile = path.join(quarantineDir, path.basename(sourceFilePath));
      try {
        await fsp.rename(sourceFilePath, targetQuarantineFile);
        updateSet.quarantinePath = targetQuarantineFile;
        updateSet['content.filePath'] = targetQuarantineFile;
      } catch (moveErr) {
        console.error('[Quarantine] Failed to isolate file:', errorMessage(moveErr));
      }
    }
  } else if (targetStatus === 'failed') {
    updateSet.failureReason = typeof failureReason === 'string' && failureReason ? failureReason : 'Processing failed';
    updateSet.failureCode = typeof failureCode === 'string' && failureCode ? failureCode : 'PROCESSING_FAILED';
    updateOp.$inc = { processingAttempts: 1 };
    updateOp.$unset = releaseLease;
  } else if (targetStatus === 'rejected') {
    updateSet.failureReason = typeof failureReason === 'string' && failureReason ? failureReason : 'File rejected';
    updateSet.failureCode = typeof failureCode === 'string' && failureCode ? failureCode : 'REJECTED';
    updateOp.$unset = releaseLease;
  } else if (targetStatus === 'scanning' || targetStatus === 'processing') {
    const leaseUntil = new Date(Date.now() + env.MEDIA_PROCESS_TIMEOUT_MS);
    updateSet.processingLeaseUntil = leaseUntil;
    if (typeof leaseToken === 'string' && leaseToken) updateSet.processingLeaseToken = leaseToken;
  }

  const updated = await MediaAsset.findOneAndUpdate(
    { _id: assetId, purpose: { $ne: 'chat-attachment' }, status: asset.status, deletedAt: null },
    updateOp,
    { new: true }
  );

  if (!updated) {
    throw new AppError('State transition conflict during concurrent update', 409);
  }

  return { asset: updated, updated: true };
}

/**
 * Generates short-lived signed access grant for an asset.
 */
export async function getEducationalAssetAccess(assetId: string, viewer: AuthenticatedViewer, download = false, listingId?: unknown) {
  if (!assetIdPattern.test(assetId)) {
    throw new AppError('Invalid asset ID', 400);
  }

  const asset = await MediaAsset.findOne({ _id: assetId, purpose: { $ne: 'chat-attachment' }, deletedAt: null });
  if (!asset) throw new AppError('Asset not found', 404);

  if (asset.status === 'quarantined') {
    throw new AppError('Asset is quarantined and cannot be accessed', 403);
  }

  if (asset.status !== 'ready') throw new AppError('Asset access denied', 403);
  await assertMarketplaceAssetAccess(asset, viewer, download, listingId);
  await MediaAsset.db.collection('mediaaccessaudit').insertOne({ assetId: asset._id, viewerId: viewer.id,
    action: download ? 'download_grant' : 'view_grant', occurredAt: new Date() });

  const accessGrant = createSignedAccessGrant(asset._id, viewer.id, viewer.role, viewer.sessionId || null, listingId);
  const expiresAt = new Date(Date.now() + 2 * 60 * 1000);
  const accessUrl = `/api/v1/media/assets/${asset._id}/content?access=${encodeURIComponent(accessGrant)}${download ? '&download=1' : ''}`;

  return {
    assetId: asset._id,
    accessUrl,
    accessGrant,
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * Streams asset content with HTTP 206 Partial Content range support and hardened security headers.
 */
export async function streamEducationalAssetContent(assetId: string, grantToken: unknown, req: MediaRequest, res: Response<unknown>) {
  if (!assetIdPattern.test(assetId)) {
    throw new AppError('Invalid asset ID', 400);
  }

  const grant = verifySignedAccessGrant(grantToken, assetId);
  if (!req.user?.id || grant.viewerId !== req.user.id) throw new AppError('Asset access denied', 403);
  if ((grant.sessionId || null) !== (req.user.sessionId || null)) throw new AppError('Access session changed', 403);

  const asset = await MediaAsset.findOne({ _id: assetId, purpose: { $ne: 'chat-attachment' }, deletedAt: null }).select('+sourcePath +content.filePath');
  if (!asset) throw new AppError('Asset not found', 404);

  if (asset.status === 'quarantined') {
    throw new AppError('Asset is quarantined and cannot be accessed', 403);
  }
  if (asset.status !== 'ready') throw new AppError('Asset access denied', 403);
  const download = req.query.download === '1';
  const attribution = await assertMarketplaceAssetAccess(asset, req.user, download, grant.marketplaceListingId);
  await MediaAsset.db.collection('mediaaccessaudit').insertOne({ assetId: asset._id, viewerId: req.user.id,
    grantId: grant.jti, action: download ? 'download_stream' : 'view_stream', occurredAt: new Date() });

  const filePath = asset.content?.filePath || asset.sourcePath;
  const storageRoot = path.resolve(env.MEDIA_STORAGE_PATH);

  if (!filePath || !path.resolve(filePath).startsWith(storageRoot + path.sep)) {
    throw new AppError('Asset content unavailable', 404);
  }

  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    throw new AppError('Asset content unavailable on storage', 404);
  }

  let range;
  try {
    range = parseRange(req.headers.range, stat.size);
  } catch (error) {
    res.set('Content-Range', `bytes */${stat.size}`);
    throw error;
  }

  const safeFilename = String(asset.originalName || 'resource').replace(/[^A-Za-z0-9 ._()-]/g, '_').slice(0, 120) || 'resource';
  const contentType = asset.sourceMimeType || asset.content?.mimeType || 'application/octet-stream';

  res.set({
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${safeFilename}"`,
  });

  if (range) {
    res.status(206);
    res.set('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`);
  }

  res.set('Content-Length', String(range ? range.end - range.start + 1 : stat.size));

  if (req.method === 'HEAD') {
    return res.end();
  }

  try {
    await pipeline(fs.createReadStream(filePath, range || undefined), res);
  } catch (error) {
    if (!res.destroyed) throw error;
    return;
  }
  const fullFile = !range || (range.start === 0 && range.end === stat.size - 1);
  if (download && attribution && fullFile && stat.size > 0 && res.writableFinished) {
    await recordMarketplaceDownload(attribution, asset._id, req.user.id);
  }
}
