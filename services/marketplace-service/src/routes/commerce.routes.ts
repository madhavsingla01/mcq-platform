import { Router, type Request, type Response, type RequestHandler } from 'express';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { MarketplaceOrderRequest, MarketplaceCheckoutRequest } from '@quizfocus/contracts/v1/marketplace.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { protect } from '../middleware/auth.middleware.js';
import env from '../config/env.js';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import { discoverableListingFilter } from '../services/listing-restriction.service.js';
import MarketplaceEntitlement from '../models/MarketplaceEntitlement.model.js';
import MarketplaceOrder from '../models/MarketplaceOrder.model.js';
import SellerProfile from '../models/SellerProfile.model.js';
import { accessFor, isEffective } from '../services/access.service.js';
import { reserveListingTerms } from '../services/listing-terms.service.js';
import { sellerIsDiscoverable } from '../services/seller-visibility.service.js';
import { assertApprovedActiveSeller } from '../services/seller-capability.service.js';
import { capturePurchaseVersion, boundPurchaseVersion } from '../services/purchase-version.service.js';
import { readEarningsReport } from '../services/earnings-report.service.js';
import { readConversionReport } from '../services/conversion-report.service.js';
import { readDownloadReport } from '../services/download-report.service.js';
import { findMarketplaceVisit } from '../services/listing-visits.service.js';
import { StripeTestAdapter, verifyStripeWebhook } from '../services/stripe.adapter.js';
import { createCommerceReceipts } from '../services/commerce-delivery.service.js';
import { database, requireUser, identifier as id, record, hasErrorCode } from '../utils/request-boundary.js';
import { AccountProjection } from '../validators/account-projection.js';
import { Account, CheckoutNotice, ChargeRefundNotice, RefundNotice, DisputeNotice, ClosedDisputeNotice,
  type CheckoutSession, type StripeEvent } from '../validators/stripe-response.js';

type Order = InstanceType<typeof MarketplaceOrder>;
type OrderView = Pick<Order, '_id' | 'listingId' | 'listingTitle' | 'amountMinor' | 'commissionMinor' | 'sellerMinor' |
  'taxMinor' | 'currency' | 'licenseType' | 'status' | 'receiptUrl' | 'purchaseVersionId' | 'createdAt' | 'paidAt' | 'refundedAt'>;


const router = Router();
const stripe = new StripeTestAdapter();
const Listings = MarketplaceListing;
const Orders = MarketplaceOrder;
const Entitlements = MarketplaceEntitlement;
const Sellers = SellerProfile;
const oid = (value: unknown): value is string => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value);
function paymentIntent(order: Pick<Order, 'paymentIntentId'>): string {
  if (!order.paymentIntentId) throw new Error('PaymentIntent reference is unavailable');
  return order.paymentIntentId;
}

function clientOrigin(): string {
  const origin = env.CLIENT_URL[0];
  if (!origin) throw new AppError('Marketplace client origin is unavailable', 503);
  return origin.replace(/\/$/, '');
}

const commissionBps = Math.min(5000, Math.max(0, Number.parseInt(process.env.MARKETPLACE_COMMISSION_BPS || '1500', 10) || 0));

const activeCommerce: RequestHandler = catchAsync(async (req, _res, next) => {
  const origin = req.get('origin');
  if (origin && !env.CLIENT_URL.includes(origin)) throw new AppError('Request origin is not allowed', 403);
  const cookies: unknown = req.cookies;
  if (record(cookies) && cookies.accessToken && !['GET', 'HEAD'].includes(req.method) &&
      (!cookies.csrfToken || cookies.csrfToken !== req.get('x-csrf-token'))) throw new AppError('Invalid CSRF token', 403);
  const identity = requireUser(req);
  const stored = await database().collection('users').findOne({ _id: new mongoose.Types.ObjectId(identity.id) },
    { projection: { isActive: 1, isDeleted: 1, isSuspended: 1, tokenVersion: 1, role: 1, email: 1, sessions: 1 } });
  const projection = AccountProjection.safeParse(stored);
  if (!projection.success) throw new AppError('Authentication session unavailable', 401);
  const user = projection.data;
  const current = !req.authSessionId || user.sessions?.some(session => session.sessionId === req.authSessionId &&
    new Date(session.expiresAt).getTime() > Date.now());
  if (user.isActive === false || user.isDeleted || user.isSuspended || !current ||
      (user.tokenVersion ?? 0) !== (identity.tokenVersion ?? 0)) throw new AppError('Authentication session unavailable', 401);
  identity.role = user.role || 'user';
  if (user.email != null) identity.email = user.email;
  else delete identity.email;
  next();
});

function publicOrder(order: OrderView) {
  return { orderId: id(order._id), listingId: id(order.listingId), title: order.listingTitle,
    amountMinor: order.amountMinor, commissionMinor: order.commissionMinor, sellerMinor: order.sellerMinor,
    taxMinor: order.taxMinor, currency: order.currency, licenseType: order.licenseType || 'single_user', status: order.status, receiptUrl: order.receiptUrl,
    purchaseVersionId: order.purchaseVersionId ? id(order.purchaseVersionId) : null,
    createdAt: order.createdAt, paidAt: order.paidAt, refundedAt: order.refundedAt };
}

async function audit(order: Pick<Order, '_id' | 'listingId' | 'status'>, action: string, eventId?: string) {
  await database().collection('marketplacefinancialaudit').insertOne({ orderId: order._id,
    listingId: order.listingId, action, eventId: eventId || null, status: order.status, occurredAt: new Date() });
}

async function grantVerifiedEntitlement(order: Order) {
  const version = await boundPurchaseVersion(order);
  if (version && (version.snapshot.sellerId !== id(order.sellerId) || version.snapshot.amountMinor !== order.amountMinor ||
    version.snapshot.currency !== order.currency || version.snapshot.licenseType !== order.licenseType ||
    JSON.stringify(version.snapshot.contents) !== JSON.stringify(order.contentRefs.map((ref) => ({ contentType: ref.contentType, contentId: ref.contentId }))))) {
    throw new Error('Verified order no longer matches its recorded purchase terms');
  }
  const first = order.contentRefs[0];
  if (!first?.contentType || !first.contentId) throw new Error('Order content references are unavailable');
  const contentRef = { type: first.contentType, contentType: first.contentType, contentId: first.contentId };
  const key = { listingId: order.listingId, userId: order.buyerId };
  const grant = { contentRef, source: 'purchase', licenseType: order.licenseType || 'single_user',
    purchaseVersionId: version?.versionId ?? null, purchaseVersionHash: version?.hash ?? null,
    allowDownload: version?.snapshot.allowDownload ?? null, allowReuse: version?.snapshot.allowReuse ?? null,
    licensedContents: version?.snapshot.contents ?? [],
    status: 'active', orderId: order._id, validUntil: null, revokedAt: null, revokedReason: null };
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await Entitlements.findOne(key).lean();
    if (!existing) {
      try { await Entitlements.create({ ...key, ...grant }); return; }
      catch (error: unknown) { if (hasErrorCode(error, 11000)) continue; throw error; }
    }
    // A replay must never undo a revocation of this same purchase.
    if (id(existing.orderId) === id(order._id) || isEffective(existing)) return;
    if (existing.orderId) {
      const previous = await Orders.findById(existing.orderId).select('createdAt').lean();
      if (!previous?.createdAt || !order.createdAt || previous.createdAt >= order.createdAt) return;
    }
    const replaced = await Entitlements.updateOne({ _id: existing._id, orderId: existing.orderId ?? null,
      status: existing.status, validUntil: existing.validUntil ?? null }, { $set: grant });
    if (replaced.modifiedCount) return;
  }
  throw new Error('Entitlement grant contention');
}

async function settleVerifiedRefund(order: Order, eventId: string) {
  await Entitlements.updateOne({ listingId: order.listingId, userId: order.buyerId,
    orderId: order._id, $or: [{ status: 'active' }, { status: 'revoked', revokedReason: 'payment_disputed' }] },
  { $set: { status: 'revoked', revokedAt: new Date(), revokedReason: 'payment_refunded' } });
  const refundedAt = new Date();
  const refunded = await Orders.updateOne({ _id: order._id, status: { $ne: 'refunded' } },
    { $set: { status: 'refunded', active: false, refundedAt, entitlementGrantPending: false },
      $push: { pendingCommerceEvents: { $each: createCommerceReceipts(order, 'refund_verified', refundedAt) } } });
  if (refunded.modifiedCount) await audit({ ...order.toObject(), status: 'refunded' }, 'refund_verified', eventId);
}

async function settleIfFullyRefunded(order: Order, eventId: string) {
  const listed = await stripe.listRefunds(paymentIntent(order));
  const succeededMinor = (listed.data || []).filter((refund) => refund.status === 'succeeded' &&
    refund.payment_intent === order.paymentIntentId && refund.currency?.toUpperCase() === order.currency)
    .reduce((sum: number, refund) => sum + (Number.isSafeInteger(refund.amount) ? refund.amount : 0), 0);
  if (succeededMinor >= order.amountMinor + (order.taxMinor || 0)) await settleVerifiedRefund(order, eventId);
}

async function reconcileRefund(order: Order, eventId: string) {
  if (!order.providerRefundId) throw new Error('Refund reference is unavailable');
  const refund = await stripe.retrieveRefund(order.providerRefundId);
  if (refund.id !== order.providerRefundId || refund.payment_intent !== order.paymentIntentId ||
      refund.currency?.toUpperCase() !== order.currency ||
      refund.amount !== order.amountMinor + (order.taxMinor || 0)) {
    throw new Error('Refund does not match the paid order');
  }
  if (refund.status === 'succeeded') await settleVerifiedRefund(order, eventId);
  else if (refund.status === 'failed') {
    const failed = await Orders.updateOne({ _id: order._id, status: 'refund_pending' },
      { $set: { status: 'completed', failureCode: 'provider_refund_failed' } });
    if (failed.modifiedCount) await audit({ ...order.toObject(), status: 'completed' }, 'refund_failed', eventId);
  }
}

async function recoverRefund(order: Order, eventId: string) {
  if (!order.providerRefundId) {
    const attempt = order.refundAttempt || 1;
    const listed = await stripe.listRefunds(paymentIntent(order));
    const known = (listed.data || []).find((refund) => refund.payment_intent === order.paymentIntentId &&
      refund.metadata?.orderId === id(order._id) && Number(refund.metadata?.attempt) === attempt);
    const refund = known || await stripe.createRefund(paymentIntent(order), id(order._id), attempt);
    if (!/^re_[A-Za-z0-9]+$/.test(refund.id || '')) throw new Error('Unexpected Stripe refund');
    await Orders.updateOne({ _id: order._id, status: 'refund_pending', providerRefundId: null },
      { $set: { providerRefundId: refund.id } });
    const current = await Orders.findById(order._id);
    if (!current) throw new Error('Refund order is unavailable');
    order = current;
  }
  if (order?.status === 'refund_pending' && order.providerRefundId) await reconcileRefund(order, eventId);
}

async function fulfillVerifiedCheckout(order: Order | null, session: CheckoutSession, eventId: string) {
  if (!order || session.id !== order.providerSessionId || session.livemode !== false ||
      session.currency?.toUpperCase() !== order.currency || session.amount_subtotal !== order.amountMinor ||
      session.metadata?.orderId !== id(order._id) || session.client_reference_id !== id(order._id)) {
    throw new Error('Paid checkout does not match an order');
  }
  if (session.payment_status !== 'paid' || ['refunded', 'refund_pending', 'disputed', 'chargeback'].includes(order.status)) return;
  if (!/^pi_[A-Za-z0-9]+$/.test(session.payment_intent || '') ||
      session.amount_total !== order.amountMinor + (session.total_details?.amount_tax || 0)) {
    throw new Error('Paid checkout amount or PaymentIntent is invalid');
  }
  const paidAt = new Date();
  const completed = await Orders.updateOne({ _id: order._id, status: { $nin: ['completed', 'refunded', 'refund_pending', 'disputed', 'chargeback'] } },
    { $set: { status: 'completed', active: false, paidAt, paymentIntentId: session.payment_intent, entitlementGrantPending: true,
      taxMinor: session.total_details?.amount_tax || 0, receiptUrl: `/api/v1/marketplace/orders/${id(order._id)}/receipt` },
      $push: { pendingCommerceEvents: { $each: createCommerceReceipts(order, 'payment_verified', paidAt) } } });
  if (completed.modifiedCount) {
    await Listings.updateOne({ _id: order.listingId }, { $inc: { salesCount: 1 } });
    await audit({ ...order.toObject(), status: 'completed' }, 'payment_verified', eventId);
  }
  const currentAfterPayment = await Orders.findById(order._id).select('status').lean();
  if (completed.modifiedCount || currentAfterPayment?.status === 'completed') {
    await grantVerifiedEntitlement(order);
    const currentAfterGrant = await Orders.findById(order._id).select('status').lean();
    if (currentAfterGrant && ['refunded', 'disputed', 'chargeback'].includes(currentAfterGrant.status)) {
      await Entitlements.updateOne({ listingId: order.listingId, userId: order.buyerId, orderId: order._id,
        $or: [{ status: 'active' }, { status: 'revoked', revokedReason: 'payment_disputed' }] },
        { $set: { status: 'revoked', revokedAt: new Date(), revokedReason:
          currentAfterGrant.status === 'refunded' ? 'payment_refunded' : 'payment_disputed' } });
    }
    // Keep the durable marker if either grant or terminal-state cleanup fails. A
    // pending refund is left for its existing recovery path before resolving it.
    if (currentAfterGrant && ['completed', 'refunded', 'disputed', 'chargeback'].includes(currentAfterGrant.status)) {
      await Orders.updateOne({ _id: order._id, status: currentAfterGrant.status },
        { $set: { entitlementGrantPending: false } });
    }
  }
}

async function reconcileVerifiedOrder(orderId: string, eventId: string) {
  if (!stripe.configured) throw new AppError('Stripe test checkout is not configured', 503);
  const order = await Orders.findById(orderId);
  if (!order || !order.providerSessionId) throw new AppError('Checkout session not found', 404);
  if (order.status === 'refund_pending') {
    await recoverRefund(order, eventId);
    return;
  }
  const session = await stripe.retrieveCheckout(order.providerSessionId);
  if (session.payment_status === 'paid') await fulfillVerifiedCheckout(order, session, eventId);
  else if (session.status === 'expired') await Orders.updateOne({ _id: order._id, status: 'checkout_open' },
    { $set: { status: 'cancelled', active: false, failureCode: 'provider_session_expired' } });
}

export async function reconcileOutstandingOrders() {
  if (!stripe.configured || mongoose.connection.readyState !== 1) return 0;
  await Orders.updateMany({ status: 'processing', providerSessionId: null,
    updatedAt: { $lt: new Date(Date.now() - 2 * 60_000) } }, { $set: { status: 'pending' } });
  const orders = await Orders.find({ status: 'checkout_open', providerSessionId: { $type: 'string' },
    updatedAt: { $lt: new Date(Date.now() - 60_000) } }).sort({ updatedAt: 1 }).limit(100);
  for (const order of orders) {
    await reconcileVerifiedOrder(id(order._id), `reconcile:${id(order._id)}`);
  }
  // Only payments explicitly marked during verified completion are candidates;
  // historical completed orders without a marker are never inferred as grants.
  const grants = await Orders.find({ status: 'completed', entitlementGrantPending: true,
    updatedAt: { $lt: new Date(Date.now() - 60_000) } })
    .sort({ updatedAt: 1 }).limit(100).maxTimeMS(5000);
  for (const order of grants) await reconcileVerifiedOrder(id(order._id), `reconcile-grant:${id(order._id)}`);
  const refunds = await Orders.find({ status: 'refund_pending',
    updatedAt: { $lt: new Date(Date.now() - 60_000) } }).sort({ updatedAt: 1 }).limit(100);
  for (const order of refunds) await recoverRefund(order, `reconcile-refund:${id(order._id)}`);
  return orders.length + grants.length + refunds.length;
}

router.get('/config', (_req, res) => res.set('Cache-Control', 'no-store').json({ success: true,
  data: { provider: 'stripe', mode: 'test', checkoutAvailable: stripe.configured } }));

router.post('/orders', protect, activeCommerce, catchAsync(async (req, res) => {
  const input = MarketplaceOrderRequest.safeParse(req.body);
  if (!input.success) throw new AppError('Invalid purchase order request', 400);
  const { listingId } = input.data;
  const key = req.get('idempotency-key');
  if (!oid(listingId) || !uuid(key)) throw new AppError('Valid listing and Idempotency-Key are required', 400);
  const prior = await Orders.findOne({ buyerId: requireUser(req).id, idempotencyKey: key });
  if (prior) {
    if (id(prior.listingId) !== listingId) throw new AppError('Idempotency key belongs to another listing', 409);
    return res.set('Cache-Control', 'no-store').json({ success: true, data: { order: publicOrder(prior) } });
  }
  const listing = await Listings.findOne({ _id: listingId, status: 'published', ...discoverableListingFilter }).lean();
  if (!listing || !(await sellerIsDiscoverable(listing.sellerId))) throw new AppError('Listing not found', 404);
  if (listing.price <= 0) throw new AppError('Claim free listings without checkout', 400);
  if (id(listing.sellerId) === requireUser(req).id) throw new AppError('Creators cannot purchase their own listings', 403);
  if ((await accessFor(listing, requireUser(req).id)).canView) throw new AppError('You already have access', 409);
  const activeOrder = await Orders.findOne({ buyerId: requireUser(req).id, listingId, active: true });
  if (activeOrder) return res.set('Cache-Control', 'no-store').json({ success: true, data: { order: publicOrder(activeOrder) } });
  if (!['USD', 'EUR', 'GBP', 'INR'].includes(listing.currency)) throw new AppError('Currency is not supported by sandbox checkout', 400);
  const amountMinor = Math.round(listing.price * 100);
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 1 || Math.abs(listing.price * 100 - amountMinor) > 1e-6) {
    throw new AppError('Invalid currency precision', 400);
  }
  const commissionMinor = Math.round(amountMinor * commissionBps / 10000);
  const visit = await findMarketplaceVisit(id(listing._id), id(listing.sellerId), requireUser(req).id);
  await reserveListingTerms(listing);
  const version = await capturePurchaseVersion(listing);
  try {
    const order = await Orders.create({ listingId: listing._id, buyerId: requireUser(req).id, sellerId: listing.sellerId,
      purchaseVersionId: version.versionId, purchaseVersionHash: version.hash,
      ...(visit ? { analyticsVisitId: visit._id } : {}),
      idempotencyKey: key, active: true, amountMinor, commissionMinor, sellerMinor: amountMinor - commissionMinor,
      currency: listing.currency, licenseType: listing.licenseType || 'single_user', status: 'pending', listingTitle: listing.title,
      contentRefs: version.snapshot.contents });
    await audit(order, 'order_created');
    res.status(201).set('Cache-Control', 'no-store').json({ success: true, data: { order: publicOrder(order) } });
  } catch (error: unknown) {
    if (!hasErrorCode(error, 11000)) throw error;
    const order = await Orders.findOne({ buyerId: requireUser(req).id, $or: [{ idempotencyKey: key }, { listingId, active: true }] });
    if (!order) throw error;
    if (id(order.listingId) !== listingId) throw new AppError('Idempotency key belongs to another listing', 409);
    res.set('Cache-Control', 'no-store').json({ success: true, data: { order: publicOrder(order) } });
  }
}));

router.post('/checkout', protect, activeCommerce, catchAsync(async (req, res) => {
  if (!stripe.configured) throw new AppError('Stripe test checkout is not configured', 503);
  const input = MarketplaceCheckoutRequest.safeParse(req.body);
  if (!input.success) throw new AppError('Invalid checkout request', 400);
  const { orderId } = input.data;
  if (!oid(orderId)) throw new AppError('Invalid order ID', 400);
  const order = await Orders.findOne({ _id: orderId, buyerId: requireUser(req).id });
  if (!order) throw new AppError('Order not found', 404);
  const listing = await Listings.findOne({ _id: order.listingId, status: 'published', ...discoverableListingFilter }).lean();
  if (!listing || !(await sellerIsDiscoverable(listing.sellerId))) {
    throw new AppError('Listing is unavailable for checkout', 409);
  }
  if (order.status === 'checkout_open' && order.checkoutUrl) return res.json({ success: true,
    data: { order: publicOrder(order), checkoutUrl: order.checkoutUrl } });
  if (order.status !== 'pending') throw new AppError('Order cannot enter checkout', 409);
  if (Math.abs(listing.price * 100 - order.amountMinor) > 1e-6 || listing.currency !== order.currency) {
    throw new AppError('Listing price or availability changed', 409);
  }
  const seller = await Sellers.findOne({ userId: order.sellerId }).lean();
  const accountId = seller?.payoutSettings?.stripeAccountId;
  if (!accountId || !/^acct_[A-Za-z0-9]+$/.test(accountId)) throw new AppError('Seller payout onboarding is incomplete', 409);
  const account = await stripe.retrieveAccount(accountId);
  if (!account.charges_enabled || !account.payouts_enabled) throw new AppError('Seller payout account is not eligible', 409);
  const locked = await Orders.findOneAndUpdate({ _id: order._id, buyerId: order.buyerId, status: 'pending' },
    { $set: { status: 'processing' } }, { new: true });
  if (!locked) throw new AppError('Checkout is already being prepared', 409);
  try {
    const site = clientOrigin();
    const session = await stripe.createCheckout({ orderId: id(order._id), title: order.listingTitle,
      amountMinor: order.amountMinor, currency: order.currency, sellerAccountId: accountId,
      commissionMinor: order.commissionMinor, ...(requireUser(req).email ? { buyerEmail: requireUser(req).email } : {}),
      successUrl: `${site}/marketplace/${id(order.listingId)}?checkout=success&order=${id(order._id)}`,
      cancelUrl: `${site}/marketplace/${id(order.listingId)}?checkout=cancelled&order=${id(order._id)}` });
    if (!/^cs_test_[A-Za-z0-9_]+$/.test(session.id) || !/^https:\/\/checkout\.stripe\.com\//.test(session.url)) {
      throw new Error('Unexpected Stripe checkout session');
    }
    locked.status = 'checkout_open'; locked.providerSessionId = session.id; locked.checkoutUrl = session.url;
    await locked.save();
    await audit(locked, 'checkout_opened');
    res.set('Cache-Control', 'no-store').json({ success: true, data: { order: publicOrder(locked), checkoutUrl: session.url } });
  } catch (error) {
    await Orders.updateOne({ _id: order._id, status: 'processing' }, { $set: { status: 'pending' } });
    throw error;
  }
}));

router.get('/orders/my', protect, activeCommerce, catchAsync(async (req, res) => {
  const orders = await Orders.find({ buyerId: requireUser(req).id }).sort({ createdAt: -1 }).limit(100).lean();
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { orders: orders.map(publicOrder) } });
}));

router.post('/orders/:id/reconcile', protect, activeCommerce, catchAsync(async (req, res) => {
  if (!oid(req.params.id)) throw new AppError('Order not found', 404);
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || !('listingId' in body) || !oid(body.listingId) ||
      Object.keys(body).some(key => key !== 'listingId')) throw new AppError('Invalid payment verification request', 400);
  const order = await Orders.findOne({ _id: req.params.id, buyerId: requireUser(req).id, listingId: body.listingId });
  if (!order) throw new AppError('Order not found', 404);
  if (order.providerSessionId && !['cancelled', 'refunded', 'disputed', 'chargeback'].includes(order.status)) {
    const lock = await Orders.updateOne({ _id: order._id, buyerId: requireUser(req).id,
      $or: [{ buyerReconciledAt: null }, { buyerReconciledAt: { $lte: new Date(Date.now() - 10000) } }] },
    { $set: { buyerReconciledAt: new Date() } });
    if (!lock.modifiedCount) {
      res.set('Retry-After', '10');
      throw new AppError('Payment verification is already in progress. Try again shortly.', 429);
    }
    await reconcileVerifiedOrder(id(order._id), `buyer-reconcile:${id(order._id)}`);
  }
  const current = await Orders.findById(order._id).lean();
  if (!current) throw new AppError('Order is unavailable', 503);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { order: publicOrder(current) } });
}));

router.get('/orders/:id/receipt', protect, activeCommerce, catchAsync(async (req, res) => {
  if (!oid(req.params.id)) throw new AppError('Receipt not found', 404);
  const order = await Orders.findOne({ _id: req.params.id, buyerId: requireUser(req).id }).lean();
  if (!order || !['completed', 'refund_pending', 'refunded', 'disputed', 'chargeback'].includes(order.status)) throw new AppError('Receipt not found', 404);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { receipt: {
    receiptNumber: id(order._id), listing: order.listingTitle, currency: order.currency,
    licenseType: order.licenseType || 'single_user',
    subtotalMinor: order.amountMinor, taxMinor: order.taxMinor || 0,
    totalMinor: order.amountMinor + (order.taxMinor || 0), status: order.status,
    paidAt: order.paidAt, refundedAt: order.refundedAt,
  } } });
}));

router.post('/orders/:id/cancel', protect, activeCommerce, catchAsync(async (req, res) => {
  if (!oid(req.params.id)) throw new AppError('Order not found', 404);
  const order = await Orders.findOne({ _id: req.params.id, buyerId: requireUser(req).id });
  if (!order) throw new AppError('Order not found', 404);
  if (!['pending', 'checkout_open'].includes(order.status)) throw new AppError('Order cannot be cancelled', 409);
  if (order.providerSessionId) await stripe.expireCheckout(order.providerSessionId);
  order.status = 'cancelled'; order.active = false; await order.save(); await audit(order, 'cancelled');
  res.json({ success: true, data: { order: publicOrder(order) } });
}));

router.post('/orders/:id/refund', protect, activeCommerce, catchAsync(async (req, res) => {
  if (requireUser(req).role !== 'admin') throw new AppError('Refund permission required', 403);
  if (!oid(req.params.id)) throw new AppError('Order not found', 404);
  const order = await Orders.findById(req.params.id);
  if (!order || order.status !== 'completed' || !order.paymentIntentId) throw new AppError('Order cannot be refunded', 409);
  const locked = await Orders.findOneAndUpdate({ _id: order._id, status: 'completed' },
    { $set: { status: 'refund_pending', providerRefundId: null, failureCode: null },
      $inc: { refundAttempt: 1 } }, { new: true });
  if (!locked) throw new AppError('Refund already processing', 409);
  try {
    const refund = await stripe.createRefund(paymentIntent(locked), id(locked._id), locked.refundAttempt);
    if (!/^re_[A-Za-z0-9]+$/.test(refund.id || '')) throw new Error('Unexpected Stripe refund');
    await Orders.updateOne({ _id: locked._id, providerRefundId: null },
      { $set: { providerRefundId: refund.id } });
    const current = await Orders.findById(locked._id);
    if (!current) throw new AppError('Order is unavailable', 503);
    await audit(current, 'refund_requested');
    res.json({ success: true, data: { order: publicOrder(current) } });
  } catch {
    await Orders.updateOne({ _id: order._id, status: 'refund_pending' },
      { $set: { failureCode: 'refund_provider_unconfirmed' } });
    await audit(locked, 'refund_unconfirmed');
    throw new AppError('Refund verification is pending; reconciliation will retry', 503);
  }
}));

router.post('/seller/onboarding', protect, activeCommerce, catchAsync(async (req, res) => {
  if (!stripe.configured) throw new AppError('Stripe test mode is not configured', 503);
  await assertApprovedActiveSeller(requireUser(req).id);
  const country = process.env.STRIPE_CONNECT_COUNTRY;
  if (!country || !/^[A-Z]{2}$/.test(country)) throw new AppError('Stripe Connect country is not configured', 503);
  let profile = await Sellers.findOne({ userId: requireUser(req).id });
  if (!profile) {
    const user: unknown = await database().collection('users').findOne({ _id: new mongoose.Types.ObjectId(requireUser(req).id) },
      { projection: { username: 1, displayName: 1 } });
    const displayName = record(user) && typeof user.displayName === 'string' && user.displayName ? user.displayName
      : record(user) && typeof user.username === 'string' && user.username ? user.username : 'Creator';
    profile = await Sellers.create({ userId: requireUser(req).id, displayName: displayName.slice(0, 50) });
  }
  let accountId = profile.payoutSettings?.stripeAccountId;
  if (!accountId) {
    const account = await stripe.createAccount(requireUser(req).email || '', country, requireUser(req).id);
    accountId = account.id;
    profile.payoutSettings.stripeAccountId = accountId;
    profile.payoutSettings.status = 'pending';
    await profile.save();
  }
  const site = clientOrigin();
  const link = await stripe.createAccountLink(accountId, `${site}/marketplace/manage?onboarding=return`,
    `${site}/marketplace/manage?onboarding=refresh`);
  res.set('Cache-Control', 'no-store').json({ success: true, data: { url: link.url, status: profile.payoutSettings.status } });
}));

router.get('/seller/earnings', protect, activeCommerce, catchAsync(async (req, res) => {
  const profile = await Sellers.findOne({ userId: requireUser(req).id }).lean();
  const orders = await Orders.find({ sellerId: requireUser(req).id, status: { $in: ['completed', 'refunded', 'refund_pending', 'disputed', 'chargeback'] } })
    .sort({ createdAt: -1 }).limit(100).lean();
  const totals = await Orders.aggregate([{ $match: { sellerId: new mongoose.Types.ObjectId(requireUser(req).id), status: 'completed' } },
    { $group: { _id: '$currency', sellerMinor: { $sum: '$sellerMinor' }, commissionMinor: { $sum: '$commissionMinor' },
      sales: { $sum: 1 } } }, { $project: { _id: 0, currency: '$_id', sellerMinor: 1, commissionMinor: 1, sales: 1 } }]);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: {
    onboardingStatus: profile?.payoutSettings?.status || 'unlinked', totals, orders: orders.map(publicOrder),
  } });
}));

router.get('/seller/payouts', protect, activeCommerce, catchAsync(async (req, res) => {
  const profile = await Sellers.findOne({ userId: requireUser(req).id }).lean();
  const accountId = profile?.payoutSettings?.stripeAccountId;
  if (!accountId) return res.json({ success: true, data: { payouts: [] } });
  const payouts = await stripe.listPayouts(accountId);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { payouts: (payouts.data || []).map((payout) => ({
    id: payout.id, amountMinor: payout.amount, currency: payout.currency?.toUpperCase(), status: payout.status,
    arrivalDate: payout.arrival_date ? new Date(payout.arrival_date * 1000).toISOString() : null,
  })) } });
}));

router.get('/seller/earnings/report', protect, activeCommerce, catchAsync(async (req, res) => {
  const data = await readEarningsReport(requireUser(req).id, req.query.from, req.query.to);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data });
}));

router.get('/seller/conversion/report', protect, activeCommerce, catchAsync(async (req, res) => {
  const data = await readConversionReport(requireUser(req).id, req.query.from, req.query.to);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data });
}));

router.get('/seller/downloads/report', protect, activeCommerce, catchAsync(async (req, res) => {
  const data = await readDownloadReport(requireUser(req).id, req.query.from, req.query.to);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data });
}));

router.post('/admin/orders/:id/reconcile', protect, activeCommerce, catchAsync(async (req, res) => {
  if (requireUser(req).role !== 'admin') throw new AppError('Reconciliation permission required', 403);
  if (!oid(req.params.id)) throw new AppError('Order not found', 404);
  const order = await Orders.findById(req.params.id);
  if (!order || !order.providerSessionId) throw new AppError('Checkout session not found', 404);
  await reconcileVerifiedOrder(id(order._id), `admin-reconcile:${randomUUID()}`);
  const updated = await Orders.findById(order._id).lean();
  if (!updated) throw new AppError('Order is unavailable', 503);
  res.set('Cache-Control', 'no-store').json({ success: true, data: { order: publicOrder(updated) } });
}));

export async function stripeWebhook(req: Request<Record<string, string>, unknown, unknown>, res: Response<unknown>) {
  let event: StripeEvent;
  try { event = verifyStripeWebhook(req.body, req.get('stripe-signature')); }
  catch { return res.status(400).json({ success: false, message: 'Invalid webhook signature' }); }
  if (!event?.id || !event?.type || event.livemode !== false) return res.status(400).json({ success: false, message: 'Invalid test event' });
  try {
    const events = database().collection<{ _id: string; type: string; processed: boolean; processedAt: Date }>('marketplacewebhookevents');
    if (await events.findOne({ _id: event.id, processed: true })) return res.json({ received: true });
    let financialOrder: Order | null = null;
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const object = CheckoutNotice.parse(event.data.object);
      const session = await stripe.retrieveCheckout(object.id);
      const orderId = session.metadata?.orderId || session.client_reference_id;
      const order = oid(orderId) ? await Orders.findById(orderId) : null;
      financialOrder = order;
      await fulfillVerifiedCheckout(order, session, event.id);
    } else if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
      const object = CheckoutNotice.parse(event.data.object);
      financialOrder = await Orders.findOneAndUpdate({ providerSessionId: object.id,
        status: { $in: ['pending', 'processing', 'checkout_open'] } },
      { $set: { status: event.type.endsWith('expired') ? 'cancelled' : 'failed', active: false, failureCode: event.type } },
      { new: true });
    } else if (event.type === 'charge.refunded') {
      const object = ChargeRefundNotice.parse(event.data.object);
      const order = object.payment_intent ? await Orders.findOne({ paymentIntentId: object.payment_intent }) : null;
      financialOrder = order;
      if (order && object.amount_refunded >= order.amountMinor + (order.taxMinor || 0)) {
        await settleIfFullyRefunded(order, event.id);
      }
    } else if (event.type === 'refund.updated' || event.type === 'refund.failed') {
      const object = RefundNotice.parse(event.data.object);
      const order = await Orders.findOne({ $or: [
        { providerRefundId: object.id }, ...(object.payment_intent ? [{ paymentIntentId: object.payment_intent }] : []),
      ] });
      financialOrder = order;
      if (order?.status === 'refund_pending' && order.providerRefundId === object.id) await reconcileRefund(order, event.id);
      else if (order && event.type === 'refund.updated' && object.payment_intent === order.paymentIntentId) {
        await settleIfFullyRefunded(order, event.id);
      }
    } else if (event.type === 'charge.dispute.created') {
      const object = DisputeNotice.parse(event.data.object);
      const charge = await stripe.retrieveCharge(object.charge);
      const order = await Orders.findOne({ paymentIntentId: charge.payment_intent });
      financialOrder = order;
      if (order && order.status === 'completed') {
        const disputed = await Orders.updateOne({ _id: order._id, status: 'completed' }, { $set: { status: 'disputed' },
          $push: { pendingCommerceEvents: { $each: createCommerceReceipts(order, 'disputed', new Date()) } } });
        if (disputed.modifiedCount) {
          // A dispute must not overwrite an independent revocation or a concurrent refund.
          await Entitlements.updateOne({ listingId: order.listingId, userId: order.buyerId, orderId: order._id, status: 'active' },
            { $set: { status: 'revoked', revokedAt: new Date(), revokedReason: 'payment_disputed' } });
          await audit({ ...order.toObject(), status: 'disputed' }, 'dispute_opened', event.id);
        }
      }
    } else if (event.type === 'charge.dispute.closed') {
      const object = ClosedDisputeNotice.parse(event.data.object);
      const charge = await stripe.retrieveCharge(object.charge);
      const order = await Orders.findOne({ paymentIntentId: charge.payment_intent, status: 'disputed' });
      financialOrder = order;
      if (order) {
        const won = object.status === 'won';
        const resolved = await Orders.updateOne({ _id: order._id, status: 'disputed' }, { $set: { status: won ? 'completed' : 'chargeback' },
          $push: { pendingCommerceEvents: { $each: createCommerceReceipts(order, won ? 'dispute_won' : 'chargeback', new Date()) } } });
        if (resolved.modifiedCount) {
          if (won) await Entitlements.updateOne({ listingId: order.listingId, userId: order.buyerId,
            orderId: order._id, status: 'revoked', revokedReason: 'payment_disputed',
            $or: [{ validUntil: null }, { validUntil: { $gt: new Date() } }] },
          { $set: { status: 'active', revokedAt: null, revokedReason: null } });
          else await Entitlements.updateOne({ listingId: order.listingId, userId: order.buyerId, orderId: order._id, status: 'active' },
            { $set: { status: 'revoked', revokedAt: new Date(), revokedReason: 'payment_disputed' } });
          await audit({ ...order.toObject(), status: won ? 'completed' : 'chargeback' },
            won ? 'dispute_won' : 'dispute_lost', event.id);
        }
      }
    } else if (event.type === 'account.updated') {
      const object = Account.parse(event.data.object);
      await Sellers.updateOne({ 'payoutSettings.stripeAccountId': object.id }, { $set: {
        'payoutSettings.status': object.charges_enabled && object.payouts_enabled ? 'active' : 'restricted',
      } });
    }
    const finalOrder = financialOrder ? await Orders.findById(financialOrder._id).lean() : null;
    await database().collection<{ _id: string }>('marketplacetransactions').updateOne({ _id: event.id },
      { $setOnInsert: { type: event.type, provider: 'stripe', orderId: finalOrder?._id || null,
        amountMinor: finalOrder?.amountMinor || null, taxMinor: finalOrder?.taxMinor || null,
        currency: finalOrder?.currency || null, orderStatus: finalOrder?.status || null,
        providerSessionId: finalOrder?.providerSessionId || null,
        paymentIntentId: finalOrder?.paymentIntentId || null, occurredAt: new Date() } }, { upsert: true });
    await events.updateOne({ _id: event.id }, { $setOnInsert: { type: event.type, processed: true, processedAt: new Date() } }, { upsert: true });
    return res.json({ received: true });
  } catch {
    return res.status(500).json({ received: false });
  }
}

export default router;
