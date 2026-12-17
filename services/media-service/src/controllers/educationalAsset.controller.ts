import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import env from '../config/env.js';
import MediaAsset from '../models/MediaAsset.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { assetIdPattern } from '../services/clipPolicy.js';
import { getLicensedSpreadsheetPage } from '../services/educationalSpreadsheet.service.js';
import { asRecord, requireViewer, type MediaHandler, type MediaRequest } from '../utils/requestValues.js';
import {
  initiateEducationalAsset,
  saveEducationalAssetUpload,
  getEducationalAssetAccess,
  streamEducationalAssetContent,
  processEducationalAsset,
  verifySignedUploadToken,
} from '../services/educationalAsset.service.js';

const tempUploadDir = path.join(os.tmpdir(), 'quizfocus-educational-uploads');
try {
  fs.mkdirSync(tempUploadDir, { recursive: true });
} catch {
  // ignore if directory exists
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, tempUploadDir),
  filename: (req, file, cb) => cb(null, `${randomUUID()}.upload`),
});

const uploadSingle = multer({
  storage,
  limits: { fileSize: env.MEDIA_EDUCATIONAL_MAX_FILE_SIZE },
}).single('file');

function assetIdFrom(req: MediaRequest) {
  const { id } = req.params;
  if (!id || !assetIdPattern.test(id)) throw new AppError('Invalid asset ID', 400);
  return id;
}

export const receiveEducationalUpload: MediaHandler = (req, res, next) => {
  try {
    const grant = verifySignedUploadToken(req.headers['x-upload-token'] || req.query.token ||
      req.headers.authorization?.replace(/^Bearer /, ''), req.params.id);
    if (grant.ownerId !== req.user?.id) throw new AppError('Upload authorization mismatch', 403);
  } catch (error) {
    return next(error);
  }
  const contentType = req.headers['content-type'] || '';
  if (contentType.toLowerCase().includes('multipart/form-data')) {
    return uploadSingle(req, res, (err: unknown) => {
      if (err) {
        if (asRecord(err).code === 'LIMIT_FILE_SIZE') {
          return next(new AppError('File exceeds maximum limit of 50MB', 413));
        }
        return next(err);
      }
      next();
    });
  }
  next();
};

export const initiateAsset: MediaHandler = async (req, res, next) => {
  try {
    const result = await initiateEducationalAsset(req.body, requireViewer(req.user));
    res.status(201).set('Cache-Control', 'no-store').json({
      success: true,
      data: result,
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

export const uploadAsset: MediaHandler = async (req, res, next) => {
  const tempFilePath = req.file?.path || null;
  try {
    const token =
      req.query.token ||
      req.headers['x-upload-token'] ||
      req.headers.authorization?.replace(/^Bearer /, '');

    const clientChecksum =
      req.headers['x-checksum-sha256'] ||
      req.headers['x-file-hash'] ||
      req.query.checksumSha256;

    let payload;
    let originalName;

    if (req.file) {
      payload = fs.createReadStream(req.file.path);
      originalName = req.file.originalname;
    } else {
      payload = req;
      originalName = req.headers['x-filename'] || req.query.filename || 'source.bin';
    }

    const result = await saveEducationalAssetUpload(
      assetIdFrom(req),
      token,
      payload,
      originalName,
      clientChecksum
    );

    if (!result.duplicate && process.env.NODE_ENV !== 'test') {
      void processEducationalAsset(result.assetId).catch(() => {});
    }

    res.status(200).json({
      success: true,
      data: result,
      ...result,
    });
  } catch (error) {
    next(error);
  } finally {
    if (tempFilePath) {
      await fsp.rm(tempFilePath, { force: true }).catch(() => {});
    }
  }
};

export const getAssetStatus: MediaHandler = async (req, res, next) => {
  try {
    const asset = await MediaAsset.findOne({ _id: assetIdFrom(req), ownerId: requireViewer(req.user).id,
      purpose: 'educational-resource', deletedAt: null });
    if (!asset) throw new AppError('Asset not found', 404);

    res.status(200).json({
      success: true,
      data: { asset: {
        assetId: asset._id, originalName: asset.originalName, status: asset.status, updatedAt: asset.updatedAt instanceof Date && Number.isFinite(asset.updatedAt.getTime()) ? asset.updatedAt.toISOString() : null,
        sourceSize: asset.sourceSize, metadata: asset.status === 'ready' ? asset.metadata : {},
        preview: asset.status === 'ready' ? asRecord(asRecord(asset.previewRef).artifact).previewData : null,
        failureCode: asset.failureCode, failureReason: asset.failureReason,
      } },
    });
  } catch (error) {
    next(error);
  }
};

export const retryAsset: MediaHandler = async (req, res, next) => {
  try {
    const asset = await MediaAsset.findOne({ _id: req.params.id, ownerId: requireViewer(req.user).id,
      purpose: 'educational-resource', deletedAt: null });
    if (!asset || asset.status !== 'failed' || asset.processingAttempts >= 3) throw new AppError('Asset cannot be retried', 409);
    void processEducationalAsset(asset._id).catch(() => {});
    res.status(202).json({ success: true, data: { assetId: asset._id, status: 'scanning' } });
  } catch (error) { next(error); }
};

export const listEducationalAssets: MediaHandler = async (req, res, next) => {
  try {
    const assets = await MediaAsset.find({ ownerId: requireViewer(req.user).id, purpose: 'educational-resource',
      deletedAt: null, libraryHiddenAt: null, status: { $ne: 'cancelled' } }).sort({ createdAt: -1 }).limit(100);
    res.set('Cache-Control', 'no-store').json({ success: true, data: { items: assets.map(asset => ({
      assetId: asset._id, originalName: asset.originalName, status: asset.status, updatedAt: asset.updatedAt instanceof Date && Number.isFinite(asset.updatedAt.getTime()) ? asset.updatedAt.toISOString() : null,
      sourceSize: asset.sourceSize, metadata: asset.status === 'ready' ? asset.metadata : {},
      failureCode: asset.failureCode,
    })) } });
  } catch (error) { next(error); }
};

export const getAssetAccess: MediaHandler = async (req, res, next) => {
  try {
    const result = await getEducationalAssetAccess(assetIdFrom(req), requireViewer(req.user), req.query.download === '1', req.query.listingId);
    res.status(200).json({
      success: true,
      data: result,
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

export const getAssetSpreadsheet: MediaHandler = async (req, res, next) => {
  try {
    const result = await getLicensedSpreadsheetPage(assetIdFrom(req), requireViewer(req.user), req.query);
    res.set('Cache-Control', 'private, no-store').json(result);
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 429) res.set('Retry-After', '2');
    next(error);
  }
};

export const streamAssetContent: MediaHandler = async (req, res, next) => {
  try {
    const grant =
      req.query.access ||
      req.query.grant ||
      req.headers['x-access-grant'] ||
      req.headers.authorization?.replace(/^Bearer /, '');

    await streamEducationalAssetContent(assetIdFrom(req), grant, req, res);
  } catch (error) {
    next(error);
  }
};
