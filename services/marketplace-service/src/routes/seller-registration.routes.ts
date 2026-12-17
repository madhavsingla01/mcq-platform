import { Router, type Request, type RequestHandler } from 'express';
import { SellerApplicationResponse, SellerDraftRequest, SellerPolicyResponse, SellerRegistrationAvailabilityResponse, SellerRequirementsResponse,
  SellerSubmissionRequest, SellerWithdrawRequest, SellerApplicationState, SellerDecisionRequest, SellerReviewQueueResponse,
  SellerActionRequest, SellerAccountResponse, SellerAccountDecisionRequest, SellerVerificationSessionRequest } from '@quizfocus/contracts/v1/seller.js';
import mongoose from 'mongoose';
import { protect } from '../middleware/auth.middleware.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { readSellerApplication, registrationPolicy, registrationAvailability, saveSellerDraft, sellerRequirements, submitSellerApplication, withdrawSellerApplication, restartSellerApplication, appealSellerApplication } from '../services/seller-registration.service.js';
import { decideSellerApplication, readSellerReview, sellerReviewQueue } from '../services/seller-review.service.js';
import { assertMarketplacePermission } from '../services/reviewer-permissions.service.js';
import { readSellerAccount, reviewSellerAccount, decideSellerAccount } from '../services/seller-account.service.js';
import { sellerVerificationConnections, sellerVerificationStatus, requireConnectedVerificationProvider } from '../services/seller-verification-connections.service.js';
import { sellerCapabilities } from '../services/seller-capability.service.js';

async function auditPrivateRead(subjectId: string, actorId: string, action: string) {
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Seller audit storage is unavailable', 503);
  await db.collection('marketplaceauditlogs').insertOne({ subjectType: 'seller_application',
    subjectId: new mongoose.Types.ObjectId(subjectId), actorId: new mongoose.Types.ObjectId(actorId), action, occurredAt: new Date() });
}

function sessionToken(req: Request): string {
  const cookies: unknown = req.cookies;
  const value: unknown = cookies && typeof cookies === 'object' && 'accessToken' in cookies ? cookies.accessToken : undefined;
  const token = typeof value === 'string' && value ? value : req.get('authorization')?.replace(/^Bearer /, '');
  if (!token) throw new AppError('Authentication required', 401);
  return token;
}

/** Reuse Marketplace's current session, account, origin and CSRF guards. */
export function sellerRegistrationRoutes(guards: { activeAccountGuard: RequestHandler; mutationGuard: RequestHandler }) {
  const router = Router();
  router.get('/seller/capabilities', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    res.set('Cache-Control', 'private, no-store').json(await sellerCapabilities(req.user.id));
  }));
  router.get('/seller/verification/connections', protect, guards.activeAccountGuard, (_req, res) => {
    res.set('Cache-Control', 'private, no-store').json(sellerVerificationConnections());
  });
  router.get('/seller/verification', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    res.set('Cache-Control', 'private, no-store').json(await sellerVerificationStatus(req.user.id));
  }));
  router.post('/seller/verification/sessions', protect, guards.mutationGuard, catchAsync(async (req, _res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    const input = SellerVerificationSessionRequest.safeParse(req.body), key = req.get('idempotency-key');
    if (!input.success || !key || !/^[a-zA-Z0-9_-]{8,100}$/.test(key)) throw new AppError('Provide a current application version, supported provider, verification kind and Idempotency-Key', 400);
    const application = await readSellerApplication(req.user.id);
    if (!application) throw new AppError('Save a seller registration draft first', 404);
    if (application.version !== input.data.expectedVersion) throw new AppError('Seller registration changed. Reload before verification.', 409);
    if (!['DRAFT', 'ACTION_REQUIRED', 'APPROVED'].includes(application.state)) throw new AppError('Verification cannot start in this application state', 409);
    requireConnectedVerificationProvider();
  }));
  router.get('/seller/account', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    res.set('Cache-Control', 'private, no-store').json(SellerAccountResponse.parse({ success: true, data: { account: await readSellerAccount(req.user.id) } }));
  }));
  router.get('/seller/registration-availability', protect, guards.activeAccountGuard, (_req, res) => {
    res.set('Cache-Control', 'private, no-store').json(SellerRegistrationAvailabilityResponse.parse({ success: true, data: registrationAvailability() }));
  });
  router.get('/seller/registration-policy', protect, guards.activeAccountGuard, (_req, res) => {
    res.set('Cache-Control', 'private, no-store').json(SellerPolicyResponse.parse({ success: true, data: registrationPolicy() }));
  });
  router.get('/seller/application', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    const application = await readSellerApplication(req.user.id);
    res.set('Cache-Control', 'private, no-store').json(SellerApplicationResponse.parse({ success: true, data: { application } }));
  }));
  router.put('/seller/application', protect, guards.mutationGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    const input = SellerDraftRequest.safeParse(req.body);
    if (!input.success) throw new AppError('Check the seller registration fields', 400, input.error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })));
    const application = await saveSellerDraft(req.user.id, input.data.expectedVersion, input.data.fields);
    res.set('Cache-Control', 'private, no-store').json(SellerApplicationResponse.parse({ success: true, data: { application } }));
  }));
  router.get('/seller/application/requirements', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    const result = await sellerRequirements(req.user.id, sessionToken(req), req.authSessionId);
    res.set('Cache-Control', 'private, no-store').json(SellerRequirementsResponse.parse({ success: true, data: result }));
  }));
  router.post('/seller/application/submit', protect, guards.mutationGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    const input = SellerSubmissionRequest.safeParse(req.body);
    if (!input.success) throw new AppError('Review the current policy and seller agreement before submitting', 400);
    const application = await submitSellerApplication(req.user.id, sessionToken(req), req.authSessionId, input.data);
    res.set('Cache-Control', 'private, no-store').json(SellerApplicationResponse.parse({ success: true, data: { application } }));
  }));
  router.post('/seller/application/withdraw', protect, guards.mutationGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    const input = SellerWithdrawRequest.safeParse(req.body);
    if (!input.success) throw new AppError('Current registration version is required', 400);
    const application = await withdrawSellerApplication(req.user.id, input.data.expectedVersion);
    res.set('Cache-Control', 'private, no-store').json(SellerApplicationResponse.parse({ success: true, data: { application } }));
  }));
  router.post('/seller/application/restart', protect, guards.mutationGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    const input = SellerWithdrawRequest.safeParse(req.body);
    if (!input.success) throw new AppError('Current registration version is required', 400);
    const application = await restartSellerApplication(req.user.id, input.data.expectedVersion);
    res.set('Cache-Control', 'private, no-store').json(SellerApplicationResponse.parse({ success: true, data: { application } }));
  }));
  router.post('/seller/application/appeal', protect, guards.mutationGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    const input = SellerActionRequest.safeParse(req.body);
    if (!input.success) throw new AppError('Provide the current application version and appeal reason', 400);
    const application = await appealSellerApplication(req.user.id, input.data.expectedVersion, input.data.reason);
    res.set('Cache-Control', 'private, no-store').json(SellerApplicationResponse.parse({ success: true, data: { application } }));
  }));
  router.get('/review/seller-applications', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    await assertMarketplacePermission(req, 'manage_users');
    const state = SellerApplicationState.safeParse(req.query.state ?? 'SUBMITTED');
    const page = req.query.page ?? '1';
    if (!state.success || typeof page !== 'string' || !/^[1-9]\d{0,3}$/.test(page)) throw new AppError('Invalid seller application filter', 400);
    const result = await sellerReviewQueue(state.data, Number(page));
    res.set('Cache-Control', 'private, no-store').json(SellerReviewQueueResponse.parse({ success: true, data: result }));
  }));
  router.get('/review/seller-applications/:id', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    await assertMarketplacePermission(req, 'manage_users');
    const id = req.params.id;
    if (!id || !/^[a-f\d]{24}$/i.test(id)) throw new AppError('Seller application not found', 404);
    // Audit before disclosing private registration fields. No legal/contact payload in the audit.
    await auditPrivateRead(id, req.user.id, 'seller_application_viewed');
    const application = await readSellerReview(id);
    res.set('Cache-Control', 'private, no-store').json(SellerApplicationResponse.parse({ success: true, data: { application } }));
  }));
  router.get('/review/seller-applications/:id/account', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    await assertMarketplacePermission(req, 'manage_users');
    const id = req.params.id;
    if (!id || !/^[a-f\d]{24}$/i.test(id)) throw new AppError('Seller application not found', 404);
    await auditPrivateRead(id, req.user.id, 'seller_account_viewed');
    res.set('Cache-Control', 'private, no-store').json(SellerAccountResponse.parse({ success: true, data: { account: await reviewSellerAccount(id) } }));
  }));
  router.post('/review/seller-applications/:id/account', protect, guards.mutationGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    await assertMarketplacePermission(req, 'manage_users');
    const id = req.params.id, input = SellerAccountDecisionRequest.safeParse(req.body);
    if (!id || !/^[a-f\d]{24}$/i.test(id)) throw new AppError('Seller application not found', 404);
    if (!input.success) throw new AppError('Provide a current seller account version, state and reason', 400);
    const account = await decideSellerAccount(id, req.user.id, input.data);
    res.set('Cache-Control', 'private, no-store').json(SellerAccountResponse.parse({ success: true, data: { account } }));
  }));
  router.post('/review/seller-applications/:id', protect, guards.mutationGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    await assertMarketplacePermission(req, 'manage_users');
    const id = req.params.id, input = SellerDecisionRequest.safeParse(req.body);
    if (!id || !/^[a-f\d]{24}$/i.test(id)) throw new AppError('Seller application not found', 404);
    if (!input.success) throw new AppError('Provide a current application version, decision and reason', 400);
    const application = await decideSellerApplication(id, req.user.id, input.data);
    res.set('Cache-Control', 'private, no-store').json(SellerApplicationResponse.parse({ success: true, data: { application } }));
  }));
  return router;
}
