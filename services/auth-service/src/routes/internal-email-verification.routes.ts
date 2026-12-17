import { Router, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { emailVerificationStatus } from '../services/email-verification.service.js';
const router = Router();
router.get('/email-verification/:id', catchAsync(async (req: Request, res: Response) => {
  const key = process.env.AUTH_MARKETPLACE_PROOF_KEY;
  if (!key || Buffer.byteLength(key) < 32) throw new AppError('Account verification delegation is not configured', 503);
  const ownerId = req.params.id;
  if (typeof ownerId !== 'string' || !/^[a-f\d]{24}$/i.test(ownerId)) throw new AppError('Account not found', 404);
  const token = req.get('authorization')?.replace(/^Bearer /, '');
  try {
    if (!token || req.get('content-length') && req.get('content-length') !== '0' || req.get('transfer-encoding')) throw new Error('Invalid request');
    const claims: unknown = jwt.verify(token, key, { algorithms: ['HS256'], issuer: 'marketplace-service', audience: 'auth-service' });
    if (!claims || typeof claims !== 'object' || !('sub' in claims) || claims.sub !== ownerId ||
        !('scope' in claims) || claims.scope !== 'read_email_verification' || !('method' in claims) || claims.method !== 'GET' ||
        !('path' in claims) || claims.path !== `/internal/email-verification/${ownerId}` ||
        !('iat' in claims) || typeof claims.iat !== 'number' || !('exp' in claims) || typeof claims.exp !== 'number' ||
        !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) ||
        claims.iat > Date.now() / 1000 + 5 || claims.exp - claims.iat > 60) throw new Error('Invalid delegation');
  } catch { throw new AppError('Account verification delegation is invalid', 401); }
  res.set('Cache-Control', 'private, no-store').json(await emailVerificationStatus(ownerId));
}));
export default router;
