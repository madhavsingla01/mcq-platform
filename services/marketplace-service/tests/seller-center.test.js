import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
const database = `qf_seller_center_${randomUUID().replaceAll('-', '')}`;
Object.assign(process.env, { NODE_ENV: 'test', PORT: '5013', CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: 'seller-center-isolated-test-secret-at-least-32-bytes', MONGO_URI: `mongodb://127.0.0.1:27017/${database}`, MEDIA_DB_NAME: database,
  SELLER_PII_KEY_ID: 'test', SELLER_PII_KEYS: JSON.stringify({ test: randomBytes(32).toString('base64') }) });
const { app } = await import('../dist/server.js');
const { default: Applications } = await import('../dist/models/SellerApplication.model.js');
const { default: Accounts } = await import('../dist/models/SellerAccount.model.js');
const { default: Stores } = await import('../dist/models/SellerStore.model.js');
const { default: Listings } = await import('../dist/models/MarketplaceListing.model.js');
const { encryptSellerFields } = await import('../dist/services/seller-pii.service.js');
const { sellerInventory } = await import('../../../scripts/marketplace-seller-inventory.mjs');

test('Seller Center and stores require receipt-bound approval, isolate ownership and retain private/historical data through restriction', async t => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 }); assert.equal(mongoose.connection.name, database);
  const db = mongoose.connection.db, server = http.createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([Applications.init(), Accounts.init(), Stores.init()]);
  const owner = new mongoose.Types.ObjectId(), other = new mongoose.Types.ObjectId(), admin = new mongoose.Types.ObjectId(), applicationId = new mongoose.Types.ObjectId();
  await db.collection('users').insertMany([{ _id: owner, role: 'user', tokenVersion: 0 }, { _id: other, role: 'user', tokenVersion: 0 }]);
  await db.collection('sellerprofiles').insertOne({ userId: other, status: 'verified', accountType: 'organization', payoutSettings: { status: 'active', stripeAccountId: 'acct_legacy' } });
  const at = new Date(), receipt = randomUUID();
  await Applications.create({ _id: applicationId, userId: owner, state: 'APPROVED', approvalEventId: receipt, decidedBy: admin, decidedAt: at,
    encryptedFields: encryptSellerFields({ storeName: 'Learning store', storeSlug: 'learning-store', legalName: 'PRIVATE LEGAL SENTINEL', contactEmail: 'private-contact@example.com' }, String(applicationId), String(owner)) });
  const account = await Accounts.create({ userId: owner, applicationId, approvalEventId: receipt, state: 'ACTIVE', approvedBy: admin, approvedAt: at });
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace`;
  const request = async (path, method = 'GET', body, actor = owner, headers = {}) => {
    const token = jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const response = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  };
  const publicRequest = async path => { const response = await fetch(base + path); return { status: response.status, body: await response.json() }; };
  const date = at.toISOString().slice(0, 10), range = `?from=${date}&to=${date}`;
  assert.equal((await request('/seller/center' + range, 'GET', undefined, other)).status, 403, 'Legacy verification or payment reference grants no new capability');
  const opened = await request('/seller/store'); assert.equal(opened.status, 200); assert.equal(opened.body.data.store, null); assert.equal(await Stores.countDocuments(), 0);
  assert.equal(opened.body.data.reservation.slug, 'learning-store');
  const fields = { name: 'Learning store', description: 'Public educational resources', logoAssetId: null, bannerAssetId: null,
    categories: ['Math'], featuredListingIds: [], supportEmail: null, supportUrl: null, policies: { about: '', refunds: '', support: '' }, isPublished: false };
  assert.equal((await request('/seller/store', 'PUT', { expectedVersion: 0, fields }, other)).status, 403);
  assert.equal((await request('/seller/store', 'PUT', { expectedVersion: 0, fields: { ...fields, slug: 'hijack' } })).status, 400);
  const created = await request('/seller/store', 'PUT', { expectedVersion: 0, fields }); assert.equal(created.status, 200); assert.equal(created.cache, 'private, no-store');
  assert.equal(created.body.data.store.version, 0); assert.equal((await publicRequest('/stores/learning-store')).status, 404);
  const race = await Promise.all(['First', 'Second'].map(name => request('/seller/store', 'PUT', { expectedVersion: 0, fields: { ...fields, name } })));
  assert.deepEqual(race.map(value => value.status).sort(), [200, 409]);
  assert.equal((await request('/seller/store', 'PUT', { expectedVersion: 1, fields: { ...fields, isPublished: true } })).status, 422);
  const ownListing = new mongoose.Types.ObjectId(), otherListing = new mongoose.Types.ObjectId(), draftListing = new mongoose.Types.ObjectId();
  await Listings.collection.insertMany([{ _id: ownListing, slug: 'own-product', sellerId: owner, status: 'published', title: 'Public product', price: 0, currency: 'INR', isFree: true },
    { _id: otherListing, slug: 'other-product', sellerId: other, status: 'published', title: 'Other private seller product', price: 10, currency: 'USD' },
    { _id: draftListing, slug: 'draft-product', sellerId: owner, status: 'draft', title: 'DRAFT SENTINEL', price: 0, currency: 'INR' }]);
  const logo = randomUUID(); await db.collection('mediaassets').insertOne({ _id: logo, ownerId: String(other), purpose: 'marketplace-cover', kind: 'image', status: 'ready', sanitized: true, deletedAt: null });
  assert.equal((await request('/seller/store', 'PUT', { expectedVersion: 1, fields: { ...fields, logoAssetId: logo } })).status, 403);
  assert.equal((await request('/seller/store', 'PUT', { expectedVersion: 1, fields: { ...fields, featuredListingIds: [String(otherListing)] } })).status, 403);
  assert.equal((await request('/seller/store', 'PUT', { expectedVersion: 1, fields: { ...fields, featuredListingIds: [String(draftListing)] } })).status, 403);
  await db.collection('mediaassets').updateOne({ _id: logo }, { $set: { ownerId: String(owner) } });
  const published = { ...fields, logoAssetId: logo, isPublished: true, featuredListingIds: [String(ownListing)],
    policies: { about: 'Our public policy', refunds: 'Contact support for eligible refund requests.', support: 'Contact the store through QuizFocus.' } };
  assert.equal((await request('/seller/store', 'PUT', { expectedVersion: 1, fields: published })).status, 200);
  const view = await publicRequest('/stores/learning-store'); assert.equal(view.status, 200); assert.equal(view.body.data.store.approvedSeller, true);
  for (const secret of ['PRIVATE LEGAL SENTINEL', 'private-contact@example.com', 'stripeAccountId', 'approvalEventId']) assert.equal(JSON.stringify(view.body).includes(secret), false);
  assert.equal((await publicRequest('/store-images/' + logo)).body.data.ownerId, String(owner));
  const featured = await publicRequest('/stores/learning-store/featured'); assert.equal(featured.status, 200); assert.equal(featured.body.data.items[0].listingId, String(ownListing));
  assert.equal(JSON.stringify(featured.body).includes('DRAFT SENTINEL'), false);
  const options = await request('/seller/store/featured-options'); assert.deepEqual(options.body.data.items.map(value => value.listingId), [String(ownListing)]);
  await db.collection('marketplaceorders').insertMany([{ _id: new mongoose.Types.ObjectId(), buyerId: other, listingId: ownListing, idempotencyKey: 'inr-order', sellerId: owner, createdAt: at, paidAt: at,
    status: 'completed', provider: 'stripe', providerSessionId: 'cs_test_inr', paymentIntentId: 'pi_inr', currency: 'INR', amountMinor: 12345, sellerMinor: 11000, commissionMinor: 1345 },
    { _id: new mongoose.Types.ObjectId(), buyerId: other, listingId: ownListing, idempotencyKey: 'usd-order', sellerId: owner, createdAt: at, paidAt: at, refundedAt: at,
      status: 'refunded', provider: 'stripe', providerSessionId: 'cs_test_usd', paymentIntentId: 'pi_usd', currency: 'USD', amountMinor: 500, sellerMinor: 400, commissionMinor: 100 },
    { _id: new mongoose.Types.ObjectId(), buyerId: owner, listingId: otherListing, idempotencyKey: 'other-order', sellerId: other, createdAt: at, paidAt: at,
      status: 'completed', provider: 'stripe', providerSessionId: 'cs_test_other', paymentIntentId: 'pi_other', currency: 'INR', amountMinor: 999999, sellerMinor: 999999, commissionMinor: 0 }]);
  const overview = await request('/seller/center' + range); assert.equal(overview.status, 200); assert.equal(overview.body.data.orders.total, 2);
  assert.deepEqual(overview.body.data.finance.currencies, [{ currency: 'INR', grossSalesMinor: 12345, fullRefundsMinor: 0 }, { currency: 'USD', grossSalesMinor: 500, fullRefundsMinor: 500 }]);
  assert.equal(overview.body.data.finance.pendingPayoutsMinor, null); assert.equal(overview.body.data.finance.netEarningsMinor, null);
  assert.equal(overview.body.data.canSell, true);
  await db.collection('sellerprofiles').insertOne({ userId: owner, accountType: 'organization', status: 'pending' });
  const pendingOrganization = await request('/seller/center' + range);
  assert.equal(pendingOrganization.body.data.canSell, false);
  assert.equal(pendingOrganization.body.data.requiredActions.includes('ORGANIZATION_VERIFICATION_REQUIRED'), true);
  await db.collection('sellerprofiles').updateOne({ userId: owner }, { $set: { accountType: 'creator', status: 'suspended' } });
  const legacyRestriction = await request('/seller/center' + range);
  assert.equal(legacyRestriction.body.data.canSell, false);
  assert.equal(legacyRestriction.body.data.requiredActions.includes('ACCOUNT_RESTRICTED'), true);
  await db.collection('sellerprofiles').deleteOne({ userId: owner });
  const inventory = await sellerInventory(db); assert.equal(inventory.summary.approvedActiveOwners, 1); assert.equal(inventory.summary.blockedOwners, 1);
  assert.equal(inventory.summary.publishedWithoutEligibleSeller, 1); assert.equal(await Accounts.countDocuments(), 1, 'Inventory grants no approvals');
  assert.equal((await request('/seller/center?from=2026-02-31&to=2026-03-01')).status, 400);
  await db.collection('users').updateOne({ _id: owner }, { $set: { isPrivate: true } });
  assert.equal((await publicRequest('/stores/learning-store')).status, 404); assert.equal((await publicRequest('/store-images/' + logo)).status, 404);
  await db.collection('users').updateOne({ _id: owner }, { $set: { isPrivate: false } });
  const entitlement = { _id: new mongoose.Types.ObjectId(), userId: other, listingId: ownListing, status: 'active' };
  await db.collection('marketplaceentitlements').insertOne(entitlement);
  await Accounts.updateOne({ _id: account._id }, { $set: { state: 'SUSPENDED' } });
  assert.equal((await publicRequest('/stores/learning-store')).status, 404); assert.equal((await publicRequest('/stores/learning-store/featured')).status, 404);
  assert.equal((await request('/seller/store')).body.data.canManage, false);
  assert.equal((await request('/seller/store', 'PUT', { expectedVersion: 2, fields })).status, 403);
  assert.equal((await request('/seller/center' + range)).body.data.canSell, false);
  assert.deepEqual(await db.collection('marketplaceentitlements').findOne({ _id: entitlement._id }), entitlement);
  await Accounts.updateOne({ _id: account._id }, { $set: { state: 'ACTIVE', approvalEventId: randomUUID() } });
  assert.equal((await request('/seller/store')).status, 403, 'Mismatched account approval is not a grant');
  await Accounts.updateOne({ _id: account._id }, { $set: { approvalEventId: receipt } });
  assert.equal((await request('/seller/store', 'PUT', { expectedVersion: 2, fields })).status, 200);
  assert.equal((await publicRequest('/stores/learning-store')).status, 404);
});
