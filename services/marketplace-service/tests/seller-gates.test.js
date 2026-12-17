import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { approvedSellerFixture } from '../../../tests/fixtures/approved-marketplace-seller.mjs';
const database = `qf_seller_gates_${randomUUID().replaceAll('-', '')}`;
Object.assign(process.env, { NODE_ENV: 'test', PORT: '5013', CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: 'seller-gates-isolated-test-secret-at-least-32-bytes', MONGO_URI: `mongodb://127.0.0.1:27017/${database}`,
  STRIPE_SECRET_KEY: 'sk_test_seller_gates', STRIPE_WEBHOOK_SECRET: 'whsec_seller_gates' });
const { app } = await import('../dist/server.js');
const { default: Listings } = await import('../dist/models/MarketplaceListing.model.js');
const { default: Accounts } = await import('../dist/models/SellerAccount.model.js');
const { default: Applications } = await import('../dist/models/SellerApplication.model.js');
const { default: Orders } = await import('../dist/models/MarketplaceOrder.model.js');

test('mandatory seller gates deny direct listing/sale bypass for every restricted state while buyer and creator history survives', async t => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 }); assert.equal(mongoose.connection.name, database);
  const db = mongoose.connection.db, seller = new mongoose.Types.ObjectId(), buyer = new mongoose.Types.ObjectId(), newcomer = new mongoose.Types.ObjectId(), admin = new mongoose.Types.ObjectId(), quiz = new mongoose.Types.ObjectId();
  const server = http.createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([Listings.init(), Accounts.init(), Applications.init(), Orders.init()]);
  await db.collection('users').insertMany([seller, buyer, newcomer, admin].map(_id => ({ _id, role: String(_id) === String(admin) ? 'admin' : 'user', isActive: true, tokenVersion: 0 })));
  await db.collection('sellerprofiles').insertOne({ userId: seller, accountType: 'organization', status: 'verified', payoutSettings: { status: 'active', stripeAccountId: 'acct_not_approval' } });
  await db.collection('quizzes').insertOne({ _id: quiz, uploader: seller, questionCount: 1, title: 'Source remains private' });
  const contents = [{ contentType: 'quiz', contentId: String(quiz) }];
  const free = await Listings.create({ sellerId: seller, slug: 'legacy-free', title: 'Legacy free product', price: 0, currency: 'INR', status: 'published', contents, contentRef: contents[0], allowDownload: true });
  const imageId = randomUUID(); await Listings.updateOne({ _id: free._id }, { $set: { coverAssetId: imageId } });
  const paid = await Listings.create({ sellerId: seller, slug: 'legacy-paid', title: 'Legacy paid product', price: 9.99, currency: 'INR', status: 'published', contents, contentRef: contents[0] });
  const draft = await Listings.create({ sellerId: seller, slug: 'legacy-draft', title: 'Legacy draft', price: 0, currency: 'INR', status: 'draft', contents, contentRef: contents[0] });
  const pending = await Listings.create({ sellerId: seller, slug: 'legacy-review', title: 'Legacy review', price: 0, currency: 'INR', status: 'pending_review', contents, contentRef: contents[0] });
  const entitlement = { userId: buyer, listingId: free._id, status: 'active', licenseType: 'single_user', source: 'free', validUntil: null };
  await db.collection('marketplaceentitlements').insertOne(entitlement);
  const order = await Orders.create({ buyerId: newcomer, listingId: paid._id, sellerId: seller, idempotencyKey: randomUUID(), amountMinor: 999, sellerMinor: 900,
    commissionMinor: 99, currency: 'INR', listingTitle: paid.title, contentRefs: contents, status: 'pending' });
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace`;
  const request = async (path, method = 'GET', body, actor, headers = {}) => {
    const token = actor ? jwt.sign({ id: String(actor), role: 'admin', tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' }) : null;
    const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
  const payload = { title: 'New product', price: 0, currency: 'INR', contents };
  const normalCapabilities = await request('/seller/capabilities', 'GET', undefined, seller);
  assert.equal(normalCapabilities.body.data.canCreateListing, false); assert.equal(normalCapabilities.body.data.approved, false);
  assert.equal((await request('/listings', 'POST', { ...payload, role: 'admin', state: 'APPROVED' }, seller)).status, 403);
  assert.equal((await request('/catalog')).body.data.pagination.total, 0);
  assert.equal((await request('/public-images/' + imageId)).status, 404);
  assert.equal((await request('/seller/onboarding', 'POST', {}, seller)).status, 403, 'Provider onboarding cannot grant seller rights');
  assert.equal((await request(`/review/${pending._id}`, 'POST', { decision: 'approve' }, admin)).status, 403);
  const account = await approvedSellerFixture(db, seller, admin);
  assert.equal((await request('/catalog')).body.data.pagination.total, 2);
  assert.equal((await request('/public-images/' + imageId)).status, 200);
  assert.equal((await request('/seller/capabilities', 'GET', undefined, seller)).body.data.canSubmitListing, true);
  for (const state of ['RESTRICTED', 'SUSPENDED', 'CLOSED']) {
    await Accounts.updateOne({ _id: account._id }, { $set: { state } });
    assert.equal((await request('/seller/capabilities', 'GET', undefined, seller)).body.data.canCreateListing, false, state);
    assert.equal((await request('/listings', 'POST', payload, seller)).status, 403, state);
    assert.equal((await request(`/listings/${draft._id}`, 'PATCH', { title: 'Changed' }, seller)).status, 403, state);
    assert.equal((await request(`/listings/${draft._id}/transition`, 'POST', { status: 'pending_review' }, seller)).status, 403, state);
    assert.equal((await request(`/review/${pending._id}`, 'POST', { decision: 'approve' }, admin)).status, 403, state);
    assert.equal((await request('/catalog')).body.data.pagination.total, 0, state);
    assert.equal((await request('/public-images/' + imageId)).status, 404, state);
    assert.equal((await request(`/listings/${free._id}`)).status, 404, state);
    assert.equal((await request(`/listings/${free._id}/claim`, 'POST', {}, newcomer)).status, 404, state);
    assert.equal((await request('/orders', 'POST', { listingId: String(paid._id) }, newcomer, { 'idempotency-key': randomUUID() })).status, 404, state);
    assert.equal((await request('/checkout', 'POST', { orderId: String(order._id) }, newcomer)).status, 409, state);
    const history = await request('/creator/listings', 'GET', undefined, seller); assert.equal(history.status, 200); assert.equal(history.body.data.pagination.total, 4);
    const access = await request(`/listings/${free._id}/access`, 'GET', undefined, buyer); assert.equal(access.status, 200); assert.equal(access.body.data.access.canView, true);
    assert.equal((await request('/entitlements', 'GET', undefined, buyer)).body.data.pagination.total, 1);
    assert.equal((await request(`/listings/${free._id}`, 'GET', undefined, buyer)).status, 200);
  }
  await Accounts.updateOne({ _id: account._id }, { $set: { state: 'ACTIVE', approvalEventId: randomUUID() } });
  assert.equal((await request('/catalog')).body.data.pagination.total, 0);
  assert.equal((await request('/listings', 'POST', payload, seller)).status, 403);
  await Accounts.updateOne({ _id: account._id }, { $set: { approvalEventId: account.approvalEventId } });
  await db.collection('sellerprofiles').updateOne({ userId: seller }, { $set: { status: 'suspended' } });
  assert.equal((await request('/catalog')).body.data.pagination.total, 0, 'Legacy suspension remains authoritative');
  assert.equal((await request('/seller/capabilities', 'GET', undefined, seller)).body.data.canCreateListing, false);
  assert.equal(await Listings.countDocuments(), 4); assert.equal(await Orders.countDocuments(), 1);
  assert.equal((await db.collection('quizzes').findOne({ _id: quiz })).title, 'Source remains private');
  assert.equal(await db.collection('marketplaceentitlements').countDocuments(), 1);
});
