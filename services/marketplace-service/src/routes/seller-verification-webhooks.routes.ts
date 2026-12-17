import express, { Router } from 'express';
import { SellerVerificationProviderId } from '@quizfocus/contracts/v1/seller.js';
import { AppError } from '../middleware/error.middleware.js';
import { requireConnectedVerificationProvider } from '../services/seller-verification-connections.service.js';

/** Preserve raw bytes for the future provider's official signature verifier; never accept user-session proof. */
const router = Router();
router.post('/:provider', express.raw({ type: 'application/json', limit: '256kb' }), (req, _res, next) => {
  try {
    if (!SellerVerificationProviderId.safeParse(req.params.provider).success) throw new AppError('Verification provider endpoint not found', 404);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new AppError('A raw application/json provider callback is required', 400);
    // No adapter is installed: signatures and authoritative provider retrieval cannot be checked, so nothing is persisted.
    requireConnectedVerificationProvider();
  } catch (error: unknown) { next(error); }
});
export default router;
