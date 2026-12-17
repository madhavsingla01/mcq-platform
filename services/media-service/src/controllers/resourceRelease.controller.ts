import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../middleware/error.middleware.js';
import { captureResourceRelease, readResourceCapture, readResourceRelease, readResourcePreservationBudget, ResourceCaptureError } from '../services/resourceRelease.service.js';

type ResourceRequest = Request<Record<string, string>, unknown, unknown>;
function actor(request: ResourceRequest): string {
  const user: unknown = 'user' in request ? request.user : undefined;
  if (typeof user !== 'object' || user === null || !('id' in user) || typeof user.id !== 'string' || !/^[a-f\d]{24}$/.test(user.id))
    throw new AppError('Authentication required', 401);
  return user.id;
}
function handler(work: (req: ResourceRequest, res: Response) => Promise<void>) {
  return (req: ResourceRequest, res: Response, next: NextFunction) => {
    res.set('Cache-Control', 'private, no-store');
    work(req, res).catch(next);
  };
}
export const createResourceRelease = handler(async (req, res) => {
  try {
    const data = await captureResourceRelease(actor(req), req.params.id ?? '', req.body, req.get('Idempotency-Key') ?? '');
    res.set('X-Resource-Capture-Id', data.captureId).status(201).json({ success: true, data });
  } catch (error) {
    if (error instanceof ResourceCaptureError) res.set('X-Resource-Capture-Id', error.captureId);
    throw error;
  }
});
export const getResourceRelease = handler(async (req, res) => {
  const data = await readResourceRelease(actor(req), req.params.id ?? '', req.params.releaseId ?? '');
  res.json({ success: true, data });
});
export const getResourceCapture = handler(async (req, res) => {
  const data = await readResourceCapture(actor(req), req.params.captureId ?? '');
  res.json({ success: true, data });
});
export const getResourcePreservationBudget = handler(async (req, res) => {
  res.json({ success: true, data: await readResourcePreservationBudget(actor(req)) });
});
