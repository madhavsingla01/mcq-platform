import { Router } from 'express';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import User from '../models/User.model.js';
import type { UserDocument } from '../models/User.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { EmailVerificationConfirm, EmailVerificationStart } from '@quizfocus/contracts/v1/email-verification.js';
import { authAddressLimit, authRateLimit } from '../middleware/rateLimit.middleware.js';
import { clearRegistrationSession, readRegistrationAccountId } from '../services/registration-session.service.js';
import { emailVerificationStatus, startEmailVerification, confirmEmailVerification } from '../services/email-verification.service.js';
import { issueSession } from '../services/session.service.js';
import { auditSession } from '../services/security-audit.service.js';

const router = Router();

async function registrationAccount(req: Request) {
  const id = readRegistrationAccountId(req);
  if (!mongoose.isValidObjectId(id)) throw new AppError('Invalid registration verification session.', 401);
  const user = await User.findById(id);
  if (!user || user.isDeleted || user.isActive === false || user.isSuspended) {
    throw new AppError('Registration account is unavailable.', 401);
  }
  return user;
}

async function activateSessionIfVerified(
  user: UserDocument,
  req: Request,
  res: Response,
  status: Awaited<ReturnType<typeof emailVerificationStatus>>,
) {
  if (!status.data.verified) return;
  const activeUser = await User.findById(user._id);
  if (!activeUser || activeUser.accountStatus !== 'active') {
    throw new AppError('Email proof is saved, but account activation is still processing. Refresh to retry.', 503);
  }
  await issueSession(activeUser, req, res);
  clearRegistrationSession(res);
}

router.get('/verification-status', authAddressLimit, authRateLimit, catchAsync(async (req, res) => {
  const user = await registrationAccount(req);
  const status = await emailVerificationStatus(String(user._id));
  await activateSessionIfVerified(user, req, res, status);
  res.set('Cache-Control', 'private, no-store').json(status);
}));

router.post('/resend-verification', authAddressLimit, authRateLimit, catchAsync(async (req, res) => {
  if (!EmailVerificationStart.safeParse(req.body).success) {
    throw new AppError('Verification does not accept another email address', 400);
  }
  const user = await registrationAccount(req);
  const status = await startEmailVerification(String(user._id));
  await activateSessionIfVerified(user, req, res, status);
  res.set('Cache-Control', 'private, no-store').json(status);
}));

router.post('/verify-email', authAddressLimit, authRateLimit, catchAsync(async (req, res) => {
  const input = EmailVerificationConfirm.safeParse(req.body);
  if (!input.success) throw new AppError('Enter the six-digit verification code', 400);
  const user = await registrationAccount(req);
  const status = await confirmEmailVerification(String(user._id), input.data.challengeId, input.data.code);
  if (status.data.verified) await auditSession(req, 'email_verification', 'succeeded', user._id);
  await activateSessionIfVerified(user, req, res, status);
  res.set('Cache-Control', 'private, no-store').json(status);
}));

export default router;
