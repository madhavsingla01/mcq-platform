import { catchAsync, AppError } from '../middleware/error.middleware.js';
import { captureQuizSourceRelease, readQuizSourceRelease } from '../services/quiz/sourceRelease.service.js';

function actor(request: object): string {
  const user: unknown = 'user' in request ? request.user : undefined;
  if (typeof user !== 'object' || user === null || !('_id' in user)) throw new AppError('Authentication required', 401);
  const id = String(user._id);
  if (!/^[a-f\d]{24}$/.test(id)) throw new AppError('Authentication required', 401);
  // Integration delegated tokens are scoped to existing draft operations, not release capture.
  if ('integrationActorId' in request) throw new AppError('Direct account authorization required', 403);
  return id;
}
export const createSourceRelease = catchAsync(async (req, res) => {
  const data = await captureQuizSourceRelease(req.params.id ?? '', actor(req), req.body);
  res.set('Cache-Control', 'private, no-store').status(201).json({ success: true, data });
});
export const getSourceRelease = catchAsync(async (req, res) => {
  const data = await readQuizSourceRelease(req.params.id ?? '', req.params.releaseId ?? '', actor(req));
  res.set('Cache-Control', 'private, no-store').json({ success: true, data });
});
