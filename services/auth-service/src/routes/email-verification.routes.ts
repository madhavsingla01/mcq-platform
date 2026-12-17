import { Router, type Request, type Response } from 'express';
import { EmailVerificationConfirm, EmailVerificationStart } from '@quizfocus/contracts/v1/email-verification.js';
import { protect } from '../middleware/auth.middleware.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { emailVerificationStatus, startEmailVerification, confirmEmailVerification } from '../services/email-verification.service.js';
import { auditSession } from '../services/security-audit.service.js';

function actorId(req: Request) {
  const actor: unknown = Reflect.get(req, 'user');
  const id: unknown = actor && typeof actor === 'object' ? Reflect.get(actor, 'id') : undefined;
  if (typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) throw new AppError('Authentication required', 401);
  return id;
}
const router = Router();
router.get('/me/email-verification', protect, catchAsync(async (req: Request, res: Response) => {
  res.set('Cache-Control', 'private, no-store').json(await emailVerificationStatus(actorId(req)));
}));
router.post('/me/email-verification', protect, catchAsync(async (req: Request, res: Response) => {
  if (!EmailVerificationStart.safeParse(req.body).success) throw new AppError('Verification does not accept another email address', 400);
  res.set('Cache-Control', 'private, no-store').json(await startEmailVerification(actorId(req)));
}));
router.post('/me/email-verification/confirm', protect, catchAsync(async (req: Request, res: Response) => {
  const input = EmailVerificationConfirm.safeParse(req.body);
  if (!input.success) throw new AppError('Enter the six-digit verification code', 400);
  const id = actorId(req);
  const status = await confirmEmailVerification(id, input.data.challengeId, input.data.code);
  if (status.data.verified) await auditSession(req, 'email_verification', 'succeeded', id);
  res.set('Cache-Control', 'private, no-store').json(status);
}));
export default router;
