import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';

const database = 'mcq_commerce_dispute_' + randomUUID().replaceAll('-', '');
Object.assign(process.env, { NODE_ENV: 'test', CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: 'quizfocus-dispute-race-isolated-fixture-secret-32bytes',
  MONGO_URI: `mongodb://127.0.0.1:27017/${database}`,
  STRIPE_SECRET_KEY: 'sk_test_dispute_fixture', STRIPE_WEBHOOK_SECRET: 'whsec_dispute_fixture' });
const { app } = await import('../dist/server.js');
const { reconcileOutstandingOrders } = await import('../dist/routes/commerce.routes.js');
const { default: Orders } = await import('../dist/models/MarketplaceOrder.model.js');
const { default: Entitlements } = await import('../dist/models/MarketplaceEntitlement.model.js');
const { accessFor } = await import('../dist/services/access.service.js');
const charges = new Map(), refunds = new Map(), sessions = new Map();
let server, provider, base;

before(async () => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 2500 });
  assert.equal(mongoose.connection.name, database);
  await Promise.all([Orders.init(), Entitlements.init()]);
  provider = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const body = url.pathname.startsWith('/v1/checkout/sessions/') ? sessions.get(url.pathname.split('/').at(-1))
      : url.pathname.startsWith('/v1/charges/') ? charges.get(url.pathname.split('/').at(-1))
      : url.pathname === '/v1/refunds' ? { data: refunds.get(url.searchParams.get('payment_intent')) || [] } : null;
    res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' }); res.end(JSON.stringify(body || {}));
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  process.env.STRIPE_TEST_API_BASE = `http://127.0.0.1:${provider.address().port}`;
  server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace`;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (provider) await new Promise(resolve => provider.close(resolve));
  if (mongoose.connection.readyState === 1) {
    assert.match(mongoose.connection.name, /^mcq_commerce_dispute_[a-f0-9]{32}$/);
    assert.equal(mongoose.connection.name, database);
    await mongoose.connection.db.dropDatabase();
  }
  await mongoose.disconnect();
});

async function fixture({ orderStatus = 'disputed', licenseStatus = 'revoked', reason = 'payment_disputed', validUntil = null } = {}) {
  const orderId = new mongoose.Types.ObjectId(), listingId = new mongoose.Types.ObjectId();
  const buyerId = new mongoose.Types.ObjectId(), sellerId = new mongoose.Types.ObjectId(), quizId = new mongoose.Types.ObjectId();
  const paymentIntentId = 'pi_' + orderId, chargeId = 'ch_' + orderId;
  const providerSessionId = 'cs_test_' + orderId;
  const listing = { _id: listingId, sellerId, status: 'published', price: 9.99, allowDownload: true };
  await mongoose.connection.db.collection('marketplacelistings').insertOne({ ...listing, slug: 'recovery-' + listingId, title: 'Recovery fixture', currency: 'USD', salesCount: 0 });
  const order = await Orders.create({ _id: orderId, listingId, buyerId, sellerId, idempotencyKey: randomUUID(),
    active: false, amountMinor: 999, currency: 'USD', commissionMinor: 149, sellerMinor: 850,
    status: orderStatus, paymentIntentId, providerSessionId, listingTitle: 'Concurrent dispute fixture',
    contentRefs: [{ contentType: 'quiz', contentId: String(quizId) }] });
  if (licenseStatus !== null) await Entitlements.create({ listingId, userId: buyerId, orderId, source: 'purchase',
    contentRef: { contentType: 'quiz', contentId: String(quizId) },
    status: licenseStatus, revokedReason: reason, validUntil });
  charges.set(chargeId, { id: chargeId, payment_intent: paymentIntentId });
  refunds.set(paymentIntentId, [{ id: 're_' + orderId, status: 'succeeded', payment_intent: paymentIntentId, amount: 999, currency: 'usd' }]);
  sessions.set(providerSessionId, { id: providerSessionId, livemode: false, currency: 'usd', amount_subtotal: 999,
    amount_total: 999, total_details: { amount_tax: 0 }, metadata: { orderId: String(orderId) },
    client_reference_id: String(orderId), payment_status: 'paid', payment_intent: paymentIntentId });
  return { order, listing, buyerId, chargeId, paymentIntentId, providerSessionId };
}

async function event(type, object, expectedStatus = 200) {
  const raw = JSON.stringify({ id: 'evt_' + randomUUID().replaceAll('-', ''), type, livemode: false, data: { object } });
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
  const response = await fetch(base + '/webhooks/stripe', { method: 'POST', headers: {
    'content-type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${digest}`,
  }, body: raw });
  const body = await response.json(); assert.equal(response.status, expectedStatus, JSON.stringify(body));
}

function pauseWrite(model, predicate) {
  const original = model.updateOne;
  let entered, resume;
  const waiting = new Promise(resolve => { entered = resolve; });
  const release = new Promise(resolve => { resume = resolve; });
  let paused = false;
  model.updateOne = function (...args) {
    if (!paused && predicate(...args)) {
      paused = true; entered();
      return release.then(() => original.apply(this, args));
    }
    return original.apply(this, args);
  };
  return { waiting, resume, restore() { resume(); model.updateOne = original; } };
}

async function assertRevoked(subject, status = 'refunded') {
  assert.equal((await Orders.findById(subject.order._id)).status, status);
  const license = await Entitlements.findOne({ orderId: subject.order._id }).lean();
  assert.equal(license.status, 'revoked');
  assert.equal((await accessFor(subject.listing, String(subject.buyerId))).canView, false);
  assert.equal((await accessFor(subject.listing, String(subject.buyerId))).canDownload, false);
}

test('a full refund winning before the won-dispute CAS cannot restore access', { timeout: 15000 }, async () => {
  const subject = await fixture();
  const gate = pauseWrite(Orders, (filter, update) => String(filter._id) === String(subject.order._id) &&
    filter.status === 'disputed' && update.$set?.status === 'completed');
  const won = event('charge.dispute.closed', { charge: subject.chargeId, status: 'won' });
  try {
    await gate.waiting;
    await event('charge.refunded', { payment_intent: subject.paymentIntentId, amount_refunded: 999 });
    gate.resume(); await won;
    await assertRevoked(subject);
    assert.equal((await Orders.findById(subject.order._id).select('+pendingCommerceEvents')).pendingCommerceEvents
      .some(receipt => receipt.data.decision === 'dispute_won'), false);
  } finally { gate.restore(); await won; }
});

test('a full refund after won-dispute CAS but before license restoration cannot restore access', { timeout: 15000 }, async () => {
  const subject = await fixture();
  const gate = pauseWrite(Entitlements, (filter, update) => String(filter.orderId) === String(subject.order._id) && update.$set?.status === 'active');
  const won = event('charge.dispute.closed', { charge: subject.chargeId, status: 'won' });
  try {
    await gate.waiting;
    await event('charge.refunded', { payment_intent: subject.paymentIntentId, amount_refunded: 999 });
    gate.resume(); await won;
    await assertRevoked(subject);
    assert.equal((await Entitlements.findOne({ orderId: subject.order._id })).revokedReason, 'payment_refunded');
  } finally { gate.restore(); await won; }
});

test('a chargeback winning a competing dispute decision cannot be undone by a stale won response', { timeout: 15000 }, async () => {
  const subject = await fixture();
  const gate = pauseWrite(Orders, (filter, update) => String(filter._id) === String(subject.order._id) && update.$set?.status === 'completed');
  const won = event('charge.dispute.closed', { charge: subject.chargeId, status: 'won' });
  try {
    await gate.waiting;
    await event('charge.dispute.closed', { charge: subject.chargeId, status: 'lost' });
    gate.resume(); await won;
    await assertRevoked(subject, 'chargeback');
  } finally { gate.restore(); await won; }
});

test('dispute resolution preserves administrative revocation and expired licenses', async () => {
  for (const values of [
    { orderStatus: 'completed', licenseStatus: 'revoked', reason: 'administrative_revocation' },
    { orderStatus: 'completed', licenseStatus: 'expired', reason: null },
    { orderStatus: 'disputed', licenseStatus: 'revoked', reason: 'payment_disputed', validUntil: new Date(Date.now() - 60000) },
  ]) {
    const subject = await fixture(values);
    if (values.orderStatus === 'completed') await event('charge.dispute.created', { charge: subject.chargeId });
    await event('charge.dispute.closed', { charge: subject.chargeId, status: 'won' });
    const license = await Entitlements.findOne({ orderId: subject.order._id }).lean();
    assert.equal(license.status, values.licenseStatus);
    assert.equal(license.revokedReason, values.reason);
    assert.equal((await accessFor(subject.listing, String(subject.buyerId))).canView, false);
  }
});

test('periodic reconciliation repairs a verified payment after the first license write fails without another callback', async () => {
  const subject = await fixture({ orderStatus: 'checkout_open', licenseStatus: null });
  const legacy = await fixture({ orderStatus: 'completed', licenseStatus: null });
  const originalCreate = Entitlements.create;
  Entitlements.create = function (...args) {
    if (String(args[0]?.orderId) === String(subject.order._id)) throw new Error('Injected first license storage failure');
    return originalCreate.apply(this, args);
  };
  try { await event('checkout.session.completed', { id: subject.providerSessionId }, 500); }
  finally { Entitlements.create = originalCreate; }
  const interrupted = await Orders.findById(subject.order._id).select('+entitlementGrantPending +pendingCommerceEvents').lean();
  assert.equal(interrupted.status, 'completed'); assert.equal(interrupted.entitlementGrantPending, true);
  assert.equal(await Entitlements.countDocuments({ orderId: subject.order._id }), 0);
  assert.equal((await mongoose.connection.db.collection('marketplacelistings').findOne({ _id: subject.listing._id })).salesCount, 1);
  assert.equal(await mongoose.connection.db.collection('marketplacefinancialaudit').countDocuments({ orderId: subject.order._id, action: 'payment_verified' }), 1);
  await Orders.collection.updateOne({ _id: subject.order._id }, { $set: { updatedAt: new Date(Date.now() - 120000) } });
  assert.equal(await reconcileOutstandingOrders(), 1);
  assert.equal(await reconcileOutstandingOrders(), 0);
  const recovered = await Orders.findById(subject.order._id).select('+entitlementGrantPending +pendingCommerceEvents').lean();
  assert.equal(recovered.entitlementGrantPending, false);
  assert.equal(recovered.pendingCommerceEvents.length, 2);
  assert.equal(await Entitlements.countDocuments({ orderId: subject.order._id }), 1);
  assert.equal((await accessFor(subject.listing, String(subject.buyerId))).canView, true);
  assert.equal((await mongoose.connection.db.collection('marketplacelistings').findOne({ _id: subject.listing._id })).salesCount, 1);
  assert.equal(await mongoose.connection.db.collection('marketplacefinancialaudit').countDocuments({ orderId: subject.order._id, action: 'payment_verified' }), 1);
  assert.equal(await Entitlements.countDocuments({ orderId: legacy.order._id }), 0, 'unmarked legacy completed orders are not inferred as grants');
  const index = (await Orders.collection.indexes()).find(row => row.name === 'pending_entitlement_grants');
  assert.deepEqual(index.key, { status: 1, entitlementGrantPending: 1, updatedAt: 1 });
  assert.deepEqual(index.partialFilterExpression, { entitlementGrantPending: true });
});

test('grant recovery preserves independent revocation, expiration, terminal payment states and a later purchase', async () => {
  for (const values of [
    { orderStatus: 'completed', licenseStatus: 'revoked', reason: 'administrative_revocation' },
    { orderStatus: 'completed', licenseStatus: 'expired', reason: null },
    { orderStatus: 'completed', licenseStatus: 'active', reason: null, validUntil: new Date(Date.now() - 60000) },
    { orderStatus: 'completed', licenseStatus: 'revoked', reason: 'payment_refunded' },
    { orderStatus: 'refunded', licenseStatus: 'revoked', reason: 'payment_refunded' },
    { orderStatus: 'disputed', licenseStatus: 'revoked', reason: 'payment_disputed' },
  ]) {
    const subject = await fixture(values);
    await Orders.collection.updateOne({ _id: subject.order._id }, { $set: { entitlementGrantPending: true, updatedAt: new Date(Date.now() - 120000) } });
    const expected = values.orderStatus === 'completed' ? 1 : 0;
    assert.equal(await reconcileOutstandingOrders(), expected);
    const license = await Entitlements.findOne({ orderId: subject.order._id }).lean();
    assert.equal(license.status, values.licenseStatus); assert.equal(license.revokedReason, values.reason);
    assert.equal((await accessFor(subject.listing, String(subject.buyerId))).canView, false);
  }
  const subject = await fixture({ orderStatus: 'completed', licenseStatus: 'expired', reason: null });
  const laterId = new mongoose.Types.ObjectId();
  await Orders.create({ ...subject.order.toObject(), _id: laterId, idempotencyKey: randomUUID(),
    providerSessionId: 'cs_test_' + laterId, paymentIntentId: 'pi_' + laterId,
    createdAt: new Date(subject.order.createdAt.getTime() + 60000) });
  await Entitlements.updateOne({ orderId: subject.order._id }, { $set: { orderId: laterId, status: 'revoked', revokedReason: 'administrative_revocation' } });
  await Orders.collection.updateOne({ _id: subject.order._id }, { $set: { entitlementGrantPending: true, updatedAt: new Date(Date.now() - 120000) } });
  assert.equal(await reconcileOutstandingOrders(), 1);
  const retained = await Entitlements.findOne({ listingId: subject.listing._id, userId: subject.buyerId }).lean();
  assert.equal(String(retained.orderId), String(laterId)); assert.equal(retained.status, 'revoked');
  assert.equal(retained.revokedReason, 'administrative_revocation');
});
