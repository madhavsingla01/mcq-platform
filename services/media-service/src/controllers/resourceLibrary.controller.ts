import type { Request, Response, NextFunction } from 'express';
import MediaAsset from '../models/MediaAsset.model.js';
import { assetIdPattern } from '../services/clipPolicy.js';
import { AppError } from '../middleware/error.middleware.js';
type ResourceRequest = Request<Record<string, string>, unknown, unknown>;
const change = (hidden: boolean) => async (req: ResourceRequest, res: Response, next: NextFunction) => {
  try {
    const user: unknown = 'user' in req ? req.user : undefined;
    if (typeof user !== 'object' || user === null || !('id' in user) || typeof user.id !== 'string' || !/^[a-f\d]{24}$/i.test(user.id)) throw new AppError('Authentication required', 401);
    if (req.body !== undefined && (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body) || Object.keys(req.body).length)) throw new AppError('This action does not accept additional fields', 400);
    const assetId = req.params.id ?? '';
    if (!assetIdPattern.test(assetId)) throw new AppError('Invalid resource ID', 400);
    const asset = await MediaAsset.findOneAndUpdate({ _id: assetId, ownerId: user.id, purpose: 'educational-resource', deletedAt: null },
      { $set: { libraryHiddenAt: hidden ? new Date() : null } }, { new: true }).select('_id');
    if (!asset) throw new AppError('Resource not found', 404);
    res.set('Cache-Control', 'private, no-store').json({ success: true, data: { assetId, hidden, sourcePreserved: true } });
  } catch (error) { next(error); }
};
// Membership only: retained files, releases and purchased content stay available.
export const removeResourceFromLibrary = change(true);
export const restoreResourceToLibrary = change(false);
