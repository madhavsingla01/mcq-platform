import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { approvedSellerFixture } from '../../../tests/fixtures/approved-marketplace-seller.mjs';
import jwt from 'jsonwebtoken';
import { createHmac, randomUUID } from 'node:crypto';
import { MarketplaceOrderResponse, MarketplaceCheckoutResponse } from '@quizfocus/contracts/v1/marketplace.js';

const suffix = randomUUID().replaceAll('-', '');
process.env.NODE_ENV = 'test';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.JWT_SECRET = 'quizfocus-marketplace-commerce-test-secret-32bytes';
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/mcq_commerce_${suffix}`;
process.env.STRIPE_SECRET_KEY = 'sk_test_local_mock';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_local_mock';
process.env.STRIPE_CONNECT_COUNTRY = 'US';

const { app } = await import('../dist/server.js');
const { reconcileOutstandingOrders } = await import('../dist/routes/commerce.routes.js');
const { default: Orders } = await import('../dist/models/MarketplaceOrder.model.js');

test('test-mode checkout verifies payments, deduplicates webhooks, and revokes on refund', async t => {
  try { await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 2500 }); }
  catch { t.skip('MongoDB is unavailable'); return; }
  const db = mongoose.connection.db;
  const sessions = new Map();
  const refunds = new Map();
  const refundRequests = new Map();
  let dropNextRefundResponse = false;
  const provider = http.createServer(async (req, res) => {
    const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (req.url?.startsWith('/v1/accounts/acct_testcreator')) return send(200, { id: 'acct_testcreator', charges_enabled: true, payouts_enabled: true });
    if (req.url === '/v1/charges/ch_mock123') return send(200, { id: 'ch_mock123', payment_intent: 'pi_mock123' });
    if (req.url === '/v1/checkout/sessions' && req.method === 'POST') {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const body = new URLSearchParams(Buffer.concat(chunks).toString());
      const id = `cs_test_${randomUUID().replaceAll('-', '')}`;
      sessions.set(id, { id, livemode: false, currency: body.get('line_items[0][price_data][currency]'),
        amount_subtotal: Number(body.get('line_items[0][price_data][unit_amount]')),
        amount_total: Number(body.get('line_items[0][price_data][unit_amount]')),
        total_details: { amount_tax: 0 }, client_reference_id: body.get('client_reference_id'),
        metadata: { orderId: body.get('client_reference_id') }, payment_status: 'unpaid',
        payment_intent: sessions.size === 0 ? 'pi_mock123' : `pi_${randomUUID().replaceAll('-', '')}` });
      return send(200, { id, url: 'https://checkout.stripe.com/test/session' });
    }
    if (req.url?.startsWith('/v1/checkout/sessions/cs_test_')) {
      const id = req.url.split('/')[4];
      return send(sessions.has(id) ? 200 : 404, sessions.get(id) || { error: { code: 'missing' } });
    }
    if (req.url === '/v1/refunds' && req.method === 'POST') {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const body = new URLSearchParams(Buffer.concat(chunks).toString());
      const key = req.headers['idempotency-key'];
      let refund = refundRequests.get(key);
      if (!refund) {
        refund = { id: `re_${randomUUID().replaceAll('-', '')}`, status: 'succeeded',
          payment_intent: body.get('payment_intent'), amount: 999, currency: 'usd',
          metadata: { orderId: body.get('metadata[orderId]'), attempt: body.get('metadata[attempt]') } };
        refunds.set(refund.id, refund);
        refundRequests.set(key, refund);
      }
      if (dropNextRefundResponse) { dropNextRefundResponse = false; res.destroy(); return; }
      return send(200, refund);
    }
    if (req.url?.startsWith('/v1/refunds?') && req.method === 'GET') {
      const intent = new URL(req.url, 'http://localhost').searchParams.get('payment_intent');
      return send(200, { data: [...refunds.values()].filter(refund => refund.payment_intent === intent) });
    }
    if (req.url?.startsWith('/v1/refunds/re_')) {
      const refund = refunds.get(req.url.split('/')[3]);
      return send(refund ? 200 : 404, refund || { error: { code: 'missing' } });
    }
    return send(404, { error: { code: 'unexpected_path' } });
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  process.env.STRIPE_TEST_API_BASE = `http://127.0.0.1:${provider.address().port}`;
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace`;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => provider.close(resolve));
    await db.dropDatabase(); await mongoose.disconnect();
    delete process.env.STRIPE_TEST_API_BASE;
  });

  const seller = new mongoose.Types.ObjectId();
  const buyer = new mongoose.Types.ObjectId();
  const stranger = new mongoose.Types.ObjectId();
  const admin = new mongoose.Types.ObjectId();
  const quizId = new mongoose.Types.ObjectId();
  const listingId = new mongoose.Types.ObjectId();
  await db.collection('users').insertMany([
    { _id: seller, username: 'seller', isActive: true, tokenVersion: 0 },
    { _id: buyer, username: 'buyer', isActive: true, tokenVersion: 0 },
    { _id: stranger, username: 'stranger', isActive: true, tokenVersion: 0 },
    { _id: admin, username: 'admin', role: 'admin', isActive: true, tokenVersion: 0 },
  ]);
  await db.collection('sellerprofiles').insertOne({ userId: seller, displayName: 'Seller', payoutSettings: {
    stripeAccountId: 'acct_testcreator', status: 'active', currency: 'USD' } });
  await approvedSellerFixture(db, seller, admin);
  await db.collection('marketplacelistings').insertOne({ _id: listingId, sellerId: seller, status: 'published',
    publishedAt: new Date(), title: 'Paid quiz', price: 9.99, currency: 'USD', contentType: 'quiz',
    contentRef: { contentType: 'quiz', contentId: quizId.toString() }, contents: [{ contentType: 'quiz', contentId: quizId.toString() }],
    allowDownload: false, allowReuse: false, salesCount: 0 });
  await Orders.init();
  const token = (id, role = 'user') => jwt.sign({ id: id.toString(), role, tokenVersion: 0 }, process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '1h' });
  const request = async (path, method = 'GET', body, who, headers = {}) => {
    const response = await fetch(`${base}${path}`, { method, headers: {
      ...(body ? { 'content-type': 'application/json' } : {}), ...(who ? { authorization: `Bearer ${token(who, who.equals(admin) ? 'admin' : 'user')}` } : {}),
      ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await request('/orders', 'POST', { listingId: listingId.toString() })).status, 401);
  assert.equal((await request('/orders', 'POST', { listingId: listingId.toString() }, seller,
    { 'idempotency-key': randomUUID() })).status, 403);
  await db.collection('users').updateOne({ _id: seller }, { $set: { isSuspended: true } });
  assert.equal((await request('/orders', 'POST', { listingId: listingId.toString() }, buyer,
    { 'idempotency-key': randomUUID() })).status, 404);
  await db.collection('users').updateOne({ _id: seller }, { $set: { isSuspended: false } });
  assert.equal((await request(`/listings/${listingId}`, 'GET', undefined, buyer)).status, 200);
  const visit = await db.collection('marketplacevisits').findOne({ listingId });
  assert.ok(visit);
  const conversionPath = `/seller/conversion/report?from=${visit.day}&to=${visit.day}`;
  const key = randomUUID();
  const orderResponse = await request('/orders', 'POST', { listingId: listingId.toString() }, buyer, { 'idempotency-key': key });
  assert.equal(orderResponse.status, 201, JSON.stringify(orderResponse.body));
  const orderId = orderResponse.body.data.order.orderId;
  const quotedVersion = await db.collection('marketplacepurchaseversions').findOne({ _id: new mongoose.Types.ObjectId(orderResponse.body.data.order.purchaseVersionId) });
  assert.equal(quotedVersion.snapshot.amountMinor, orderResponse.body.data.order.amountMinor);
  MarketplaceOrderResponse.parse(orderResponse.body);
  const concurrent = await Promise.all(Array.from({ length: 6 }, () => request('/orders', 'POST',
    { listingId: listingId.toString() }, buyer, { 'idempotency-key': randomUUID() })));
  assert.ok(concurrent.every(result => result.status === 200 && result.body.data.order.orderId === orderId));
  assert.equal(await Orders.countDocuments({ buyerId: buyer, listingId, active: true }), 1);
  assert.equal((await request('/orders', 'POST', { listingId: listingId.toString() }, buyer,
    { 'idempotency-key': key })).body.data.order.orderId, orderId);
  assert.equal((await request('/checkout', 'POST', { orderId }, stranger)).status, 404);
  assert.equal((await request(`/orders/${orderId}/receipt`, 'GET', undefined, stranger)).status, 404);
  await db.collection('users').updateOne({ _id: seller }, { $set: { isSuspended: true } });
  assert.equal((await request('/checkout', 'POST', { orderId }, buyer)).status, 409);
  await db.collection('users').updateOne({ _id: seller }, { $set: { isSuspended: false } });
  const checkout = await request('/checkout', 'POST', { orderId }, buyer);
  assert.equal(checkout.status, 200, JSON.stringify(checkout.body));
  MarketplaceCheckoutResponse.parse(checkout.body);
  await db.collection('users').updateOne({ _id: seller }, { $set: { isSuspended: true } });
  assert.equal((await request('/checkout', 'POST', { orderId }, buyer)).status, 409);
  await db.collection('users').updateOne({ _id: seller }, { $set: { isSuspended: false } });
  const sessionId = (await db.collection('marketplaceorders').findOne({ _id: new mongoose.Types.ObjectId(orderId) })).providerSessionId;
  const session = sessions.get(sessionId);
  assert.equal((await db.collection('marketplaceorders').findOne({ _id: new mongoose.Types.ObjectId(orderId) })).pendingCommerceEvents?.length ?? 0, 0,
    'checkout creation and client navigation never announce payment');
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, false);
  const unsigned = await fetch(`${base}/webhooks/stripe`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'checkout.session.completed' }) });
  assert.equal(unsigned.status, 400);
  session.payment_status = 'paid';
  await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { allowDownload: !quotedVersion.snapshot.allowDownload } });
  const eventId = `evt_${randomUUID().replaceAll('-', '')}`;
  const raw = JSON.stringify({ id: eventId, type: 'checkout.session.completed', livemode: false, data: { object: { id: sessionId } } });
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
  const sendEvent = () => fetch(`${base}/webhooks/stripe`, { method: 'POST', headers: { 'content-type': 'application/json',
    'stripe-signature': `t=${timestamp},v1=${digest}` }, body: raw });
  const concurrentWebhooks = await Promise.all(Array.from({ length: 6 }, sendEvent));
  assert.ok(concurrentWebhooks.every(response => response.status === 200),
    `Concurrent webhook statuses: ${concurrentWebhooks.map(response => response.status).join(', ')}`);
  assert.equal((await sendEvent()).status, 200);
  const paidLicense = await db.collection('marketplaceentitlements').findOne({ listingId, userId: buyer });
  assert.equal(String(paidLicense.purchaseVersionId), String(quotedVersion._id)); assert.equal(paidLicense.purchaseVersionHash, quotedVersion.hash);
  assert.equal(paidLicense.allowDownload, quotedVersion.snapshot.allowDownload);
  assert.deepEqual(paidLicense.licensedContents, quotedVersion.snapshot.contents);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canDownload, quotedVersion.snapshot.allowDownload);
  await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { allowDownload: quotedVersion.snapshot.allowDownload } });
  const paidReceipts = (await db.collection('marketplaceorders').findOne({ _id: new mongoose.Types.ObjectId(orderId) })).pendingCommerceEvents;
  assert.equal(paidReceipts.length, 2, 'concurrent verified webhooks stage exactly one buyer and one seller receipt');
  assert.deepEqual(paidReceipts.map(receipt => receipt.data.role).sort(), ['buyer', 'seller']);
  for (const receipt of paidReceipts) {
    assert.equal(receipt.data.decision, 'payment_verified');
    assert.equal(receipt.data.amountMinor, 999);
    assert.equal(receipt.data.mode, 'test');
    assert.equal(receipt.data.recipientId, String(receipt.data.role === 'buyer' ? buyer : seller));
  }
  assert.equal(JSON.stringify((await request(`/orders/${orderId}/receipt`, 'GET', undefined, buyer)).body).includes('pendingCommerceEvents'), false);
  const transaction = await db.collection('marketplacetransactions').findOne({ _id: eventId });
  assert.equal(transaction.orderId.toString(), orderId);
  assert.equal(transaction.amountMinor, 999);
  assert.equal(transaction.orderStatus, 'completed');
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, true);
  assert.equal((await db.collection('marketplacelistings').findOne({ _id: listingId })).salesCount, 1);
  const conversion = await request(conversionPath, 'GET', undefined, seller);
  assert.equal(conversion.status, 200, JSON.stringify(conversion.body));
  assert.deepEqual(conversion.body.data.summary, { visits: 1, previews: 0, freeClaims: 0, paidPurchases: 1, converted: 1 });
  assert.equal((await request(`/orders/${orderId}/receipt`, 'GET', undefined, buyer)).status, 200);
  const sendSigned = async (type, object) => {
    const raw = JSON.stringify({ id: `evt_${randomUUID().replaceAll('-', '')}`, type, livemode: false, data: { object } });
    const timestamp = Math.floor(Date.now() / 1000);
    const digest = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
    return fetch(`${base}/webhooks/stripe`, { method: 'POST', headers: { 'content-type': 'application/json',
      'stripe-signature': `t=${timestamp},v1=${digest}` }, body: raw });
  };
  await db.collection('marketplaceentitlements').updateOne({ listingId, userId: buyer },
    { $set: { status: 'revoked', revokedAt: new Date(), revokedReason: 'administrative_revocation' } });
  assert.equal((await sendSigned('checkout.session.completed', { id: sessionId })).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, false);
  await db.collection('marketplaceentitlements').updateOne({ listingId, userId: buyer },
    { $set: { status: 'active', revokedAt: null, revokedReason: null } });
  assert.equal((await sendSigned('charge.dispute.created', { charge: 'ch_mock123', status: 'needs_response' })).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, false);
  assert.equal((await sendSigned('charge.dispute.closed', { charge: 'ch_mock123', status: 'won' })).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, true);
  const refund = await request(`/orders/${orderId}/refund`, 'POST', {}, admin);
  assert.equal(refund.status, 200, JSON.stringify(refund.body));
  await db.collection('marketplaceorders').updateOne({ _id: new mongoose.Types.ObjectId(orderId) },
    { $set: { updatedAt: new Date(Date.now() - 2 * 60_000) } });
  assert.equal(await reconcileOutstandingOrders(), 1);
  assert.equal((await db.collection('marketplaceorders').findOne({ _id: new mongoose.Types.ObjectId(orderId) })).status, 'refunded');
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, false);
  const refundEvent = await sendSigned('charge.refunded', { payment_intent: 'pi_mock123', amount_refunded: 999 });
  assert.equal(refundEvent.status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, false);
  assert.equal((await sendEvent()).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, false);
  const finalReceipts = (await db.collection('marketplaceorders').findOne({ _id: new mongoose.Types.ObjectId(orderId) })).pendingCommerceEvents;
  assert.equal(finalReceipts.length, 8);
  for (const decision of ['payment_verified', 'disputed', 'dispute_won', 'refund_verified']) {
    assert.equal(finalReceipts.filter(receipt => receipt.data.decision === decision).length, 2,
      'replayed payment/refund events never duplicate ' + decision);
  }
  assert.equal((await request('/seller/earnings', 'GET', undefined, seller)).body.data.totals.length, 0);
  const retryOrder = await request('/orders', 'POST', { listingId: listingId.toString() }, buyer,
    { 'idempotency-key': randomUUID() });
  assert.equal(retryOrder.status, 201);
  const retryId = retryOrder.body.data.order.orderId;
  assert.equal((await request('/checkout', 'POST', { orderId: retryId }, buyer)).status, 200);
  const retryRecord = await db.collection('marketplaceorders').findOne({ _id: new mongoose.Types.ObjectId(retryId) });
  assert.equal((await sendSigned('checkout.session.async_payment_failed', { id: retryRecord.providerSessionId })).status, 200);
  assert.equal((await db.collection('marketplaceorders').findOne({ _id: retryRecord._id })).status, 'failed');
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, false);
  const cancellable = await request('/orders', 'POST', { listingId: listingId.toString() }, buyer,
    { 'idempotency-key': randomUUID() });
  assert.equal(cancellable.status, 201);
  const cancelled = await request(`/orders/${cancellable.body.data.order.orderId}/cancel`, 'POST', {}, buyer);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.data.order.status, 'cancelled');
  const missedWebhookOrder = await request('/orders', 'POST', { listingId: listingId.toString() }, buyer,
    { 'idempotency-key': randomUUID() });
  const missedId = missedWebhookOrder.body.data.order.orderId;
  assert.equal((await request('/checkout', 'POST', { orderId: missedId }, buyer)).status, 200);
  assert.equal((await request(`/admin/orders/${missedId}/reconcile`, 'POST', {}, buyer)).status, 403);
  const missedRecord = await db.collection('marketplaceorders').findOne({ _id: new mongoose.Types.ObjectId(missedId) });
  const verifyPath = `/orders/${missedId}/reconcile`;
  const verifyBody = { listingId: listingId.toString() };
  assert.equal((await request(verifyPath, 'POST', verifyBody, seller)).status, 404);
  assert.equal((await request(verifyPath, 'POST', { ...verifyBody, payment_status: 'paid' }, buyer)).status, 400);
  const pendingVerification = await request(verifyPath, 'POST', verifyBody, buyer);
  assert.equal(pendingVerification.status, 200);
  assert.equal(pendingVerification.body.data.order.status, 'checkout_open');
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, false);
  assert.equal((await request(verifyPath, 'POST', verifyBody, buyer)).status, 429);
  sessions.get(missedRecord.providerSessionId).payment_status = 'paid';
  await db.collection('marketplaceorders').updateOne({ _id: missedRecord._id },
    { $set: { updatedAt: new Date(Date.now() - 2 * 60_000), buyerReconciledAt: new Date(Date.now() - 11000) } });
  const recoveredPayment = await request(verifyPath, 'POST', verifyBody, buyer);
  MarketplaceOrderResponse.parse(recoveredPayment.body);
  assert.equal(recoveredPayment.status, 200);
  assert.equal(recoveredPayment.body.data.order.status, 'completed');
  assert.doesNotMatch(JSON.stringify(recoveredPayment.body), /paymentIntentId|providerSessionId|checkoutUrl/);
  assert.equal(await reconcileOutstandingOrders(), 0);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, true);
  assert.equal((await sendSigned('charge.refunded', { payment_intent: 'pi_mock123', amount_refunded: 999 })).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, true);
  const failedRefund = await request(`/orders/${missedId}/refund`, 'POST', {}, admin);
  assert.equal(failedRefund.status, 200);
  const failedRefundOrder = await db.collection('marketplaceorders').findOne({ _id: new mongoose.Types.ObjectId(missedId) });
  refunds.get(failedRefundOrder.providerRefundId).status = 'pending';
  assert.equal((await sendSigned('charge.refunded', { payment_intent: failedRefundOrder.paymentIntentId,
    amount_refunded: 999 })).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, true);
  refunds.get(failedRefundOrder.providerRefundId).status = 'failed';
  assert.equal((await sendSigned('refund.failed', { id: failedRefundOrder.providerRefundId })).status, 200);
  assert.equal((await db.collection('marketplaceorders').findOne({ _id: failedRefundOrder._id })).status, 'completed');
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, true);
  dropNextRefundResponse = true;
  assert.equal((await request(`/orders/${missedId}/refund`, 'POST', {}, admin)).status, 503);
  const unconfirmed = await db.collection('marketplaceorders').findOne({ _id: failedRefundOrder._id });
  assert.equal(unconfirmed.status, 'refund_pending');
  assert.equal(unconfirmed.providerRefundId, null);
  assert.equal(unconfirmed.refundAttempt, 2);
  await db.collection('marketplaceorders').updateOne({ _id: failedRefundOrder._id },
    { $set: { updatedAt: new Date(Date.now() - 2 * 60_000) } });
  assert.equal(await reconcileOutstandingOrders(), 1);
  assert.equal((await db.collection('marketplaceorders').findOne({ _id: failedRefundOrder._id })).status, 'refunded');
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, false);
  const finalOrder = await request('/orders', 'POST', { listingId: listingId.toString() }, buyer,
    { 'idempotency-key': randomUUID() });
  assert.equal(finalOrder.status, 201);
  const finalId = finalOrder.body.data.order.orderId;
  assert.equal((await request('/checkout', 'POST', { orderId: finalId }, buyer)).status, 200);
  const finalRecord = await db.collection('marketplaceorders').findOne({ _id: new mongoose.Types.ObjectId(finalId) });
  sessions.get(finalRecord.providerSessionId).payment_status = 'paid';
  assert.equal((await sendSigned('checkout.session.completed', { id: finalRecord.providerSessionId })).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, true);
  assert.equal((await request(`/orders/${finalId}/refund`, 'POST', {}, admin)).status, 200);
  const finalRefund = await db.collection('marketplaceorders').findOne({ _id: finalRecord._id });
  refunds.get(finalRefund.providerRefundId).status = 'pending';
  assert.equal((await sendSigned('refund.updated', { id: finalRefund.providerRefundId,
    payment_intent: finalRefund.paymentIntentId })).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, true);
  refunds.get(finalRefund.providerRefundId).status = 'succeeded';
  assert.equal((await sendSigned('refund.updated', { id: finalRefund.providerRefundId,
    payment_intent: finalRefund.paymentIntentId })).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, buyer)).body.data.access.canView, false);
  const beforeRejected = await db.collection('marketplaceorders').findOne({ _id: finalRecord._id });
  const rejectedCount = await db.collection('marketplacewebhookevents').countDocuments();
  for (const [type, object] of [
    ['account.updated', { id: 'acct_testcreator', charges_enabled: 'false', payouts_enabled: true }],
    ['checkout.session.expired', { id: { $ne: null } }],
    ['refund.failed', { id: { $ne: null } }],
    ['charge.refunded', { payment_intent: { $ne: null }, amount_refunded: 999 }],
  ]) assert.equal((await sendSigned(type, object)).status, 400);
  assert.equal((await db.collection('marketplaceorders').findOne({ _id: finalRecord._id })).status, beforeRejected.status);
  assert.equal(await db.collection('marketplacewebhookevents').countDocuments(), rejectedCount);
  assert.equal((await db.collection('sellerprofiles').findOne({ userId: seller })).payoutSettings.status, 'active');
});
