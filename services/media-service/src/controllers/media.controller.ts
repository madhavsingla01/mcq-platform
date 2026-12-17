import fs from 'fs';
import { pipeline } from 'stream/promises';
import path from 'path';
import MediaAsset from '../models/MediaAsset.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { getContentDb } from '../config/db.js';
import { mediaViewer } from '../services/clipAccess.service.js';
import { publicMarketingImageAccess } from '../services/marketingImageAccess.service.js';
import { assetIdPattern } from '../services/clipPolicy.js';
import { asRecord, errorMessage, requireViewer, type MediaHandler } from '../utils/requestValues.js';
import { ProfileImageReferenceRequest, ProfileImageReferenceResponse } from '@quizfocus/contracts/v1/profile.js';
import {
  getOwnedAsset,
  getImageVariant,
  processImageUpload,
  publicAsset,
  resolveVariant,
  validateImageUrl,
} from '../services/image.service.js';

export const validateProfileImageReference: MediaHandler = async (req, res, next) => {
  try {
    const input = ProfileImageReferenceRequest.safeParse(req.body);
    if (!input.success) throw new AppError('Invalid profile image reference', 400);
    const asset = await MediaAsset.findOne({ _id: input.data.assetId, ownerId: requireViewer(req.user).id, purpose: input.data.purpose,
      kind: 'image', status: 'ready', sanitized: true, deletedAt: null }).select('_id ownerId purpose').lean();
    if (!asset) throw new AppError('Profile image not found', 404);
    res.set('Cache-Control', 'private, no-store').json(ProfileImageReferenceResponse.parse({ success: true, data: {
      assetId: asset._id, ownerId: asset.ownerId, purpose: asset.purpose, url: `/media/assets/${asset._id}/image`,
    } }));
  } catch (error) { next(error); }
};

export const uploadImage: MediaHandler = async (req, res, next) => {
  try {
    const asset = await processImageUpload(req.file, requireViewer(req.user).id, asRecord(req.body).purpose);
    res.status(201).json({ success: true, data: { asset: publicAsset(asset) } });
  } catch (error) {
    try {
      if (req.file) await fs.promises.rm(req.file.path, { force: true });
    } catch (cleanupError) {
      const message = errorMessage(cleanupError);
      console.error('[Media Service] Temporary upload cleanup failed:', message);
      if (error instanceof AppError) error.details = { ...asRecord(error.details), cleanupError: message };
    }
    next(error);
  }
};

export const validateUrl: MediaHandler = (req, res, next) => {
  try {
    res.json({ success: true, data: validateImageUrl(asRecord(req.body).url) });
  } catch (error) {
    next(error);
  }
};

export const getAsset: MediaHandler = async (req, res, next) => {
  try {
    if (!req.params.id || !assetIdPattern.test(req.params.id)) throw new AppError('Invalid media asset ID', 400);
    const asset = await MediaAsset.findById(req.params.id)
      .select('+variants.image.filePath +variants.thumbnail.filePath');
    if (!asset || asset.kind !== 'image' || ['quiz-clip', 'chat-attachment'].includes(asset.purpose)) throw new AppError('Media asset not found', 404);
    let publicCover = false;
    if (asset.purpose === 'marketplace-cover') {
      const viewer = await mediaViewer(req);
      if (viewer.id !== asset.ownerId) {
        publicCover = await publicMarketingImageAccess(getContentDb(), asset);
        if (!publicCover) throw new AppError('Media asset not found', 404);
      }
    }

    const variantName = req.params.variant || 'image';
    if (variantName !== 'image' && variantName !== 'thumbnail') throw new AppError('Unsupported image variant', 400);
    const variant = await resolveVariant(asset, variantName, req.query.width);

    res.set({
      'Content-Type': variant.mimeType,
      'Content-Length': String(variant.fileSize),
      'Cache-Control': asset.purpose === 'marketplace-cover'
        ? publicCover ? 'public, max-age=60' : 'private, no-store'
        : 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    await pipeline(fs.createReadStream(path.resolve(variant.filePath)), res);
  } catch (error) {
    next(error);
  }
};

export const getMyMedia: MediaHandler = async (req, res, next) => {
  try {
    const assets = await MediaAsset.find({ ownerId: requireViewer(req.user).id, purpose: { $nin: ['quiz-clip', 'chat-attachment'] }, $or: [{ kind: 'image' }, { kind: { $exists: false } }] })
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ success: true, data: { assets: assets.map(publicAsset) } });
  } catch (error) {
    next(error);
  }
};

export const deleteMyMedia: MediaHandler = async (req, res, next) => {
  try {
    if (!req.params.id || !assetIdPattern.test(req.params.id)) throw new AppError('Invalid media asset ID', 400);
    const asset = await getOwnedAsset(req.params.id, requireViewer(req.user).id);
    if (asset.kind !== 'image' || ['quiz-clip', 'chat-attachment'].includes(asset.purpose)) throw new AppError('Use the private media endpoint', 400);
    const image = getImageVariant(asset, 'image'), thumbnail = getImageVariant(asset, 'thumbnail');
    await MediaAsset.deleteOne({ _id: asset._id });

    const paths = [image.filePath, thumbnail.filePath];
    await Promise.all(paths.slice(0, 2).map((filePath) => fs.promises.unlink(filePath).catch((error) => {
      if (asRecord(error).code !== 'ENOENT') throw error;
    })));
    await fs.promises.rm(path.dirname(image.filePath), { recursive: true, force: true });

    res.json({ success: true, message: 'Media asset deleted' });
  } catch (error) {
    next(error);
  }
};
