import { requireMediaAuthor } from '../services/clipAccess.service.js';
import { requireViewer, type MediaHandler } from '../utils/requestValues.js';

export const requireAuth: MediaHandler = (req, res, next) => {
  if (req.user) return next();
  return requireMediaAuthor(req, res, (error: unknown) => {
    if (error) return next(error);
    req.user = requireViewer(req.mediaViewer);
    next();
  });
};
