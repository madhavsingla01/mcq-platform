import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { approvedSellerFixture } from '../../../tests/fixtures/approved-marketplace-seller.mjs';
const database = `qf_purchase_versions_${randomUUID().replaceAll('-', '')}`;
Object.assign(process.env, { NODE_ENV: 'test', PORT: '5013', CLIENT_URL: 'http://localhost:5173', JWT_SECRET: 'purchase-versions-isolated-secret-at-least-32-bytes',
  MONGO_URI: `mongodb://127.0.0.1:27017/${database}` });
const { app } = await import('../dist/server.js');
const { default: Listings } = await import('../dist/models/MarketplaceListing.model.js');
const { default: Versions } = await import('../dist/models/MarketplacePurchaseVersion.model.js');
const { default: Entitlements } = await import('../dist/models/MarketplaceEntitlement.model.js');
const { default: Accounts } = await import('../dist/models/SellerAccount.model.js');
const { default: Applications } = await import('../dist/models/SellerApplication.model.js');
const { capturePurchaseVersion, purchaseSnapshotHash } = await import('../dist/services/purchase-version.service.js');
const { isEffective, entitlementFor } = await import('../dist/services/access.service.js');

test('entitlement checks reject malformed expiry and query identities without accessing storage', async () => {
  assert.equal(isEffective({ status: 'active' }), true);
  assert.equal(isEffective({ status: 'active', validUntil: null }), true);
  assert.equal(isEffective({ status: 'active', validUntil: new Date(Date.now() + 60000) }), true);
  assert.equal(isEffective({ status: 'active', validUntil: new Date(Date.now() + 60000).toISOString() }), true);
  for (const value of [null, {}, { status: 'revoked' }, { status: 'expired' },
    ...['', false, 0, {}, [], 'invalid-date', new Date(0), new Date(NaN)]
      .map(validUntil => ({ status: 'active', validUntil }))]) assert.equal(isEffective(value), false);
  const buyer = String(new mongoose.Types.ObjectId());
  for (const listingId of [undefined, null, {}, { $ne: null }, [], 42, 'invalid']) assert.equal(await entitlementFor(listingId, buyer), null);
  assert.equal(await entitlementFor(String(new mongoose.Types.ObjectId()), 'invalid'), null);
});

test('new claims and orders bind immutable purchase terms; history is isolated, old grants stay unversioned and integrity failures deny access', async t => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 }); assert.equal(mongoose.connection.name, database);
  const db = mongoose.connection.db, server = http.createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([Listings.init(), Versions.init(), Accounts.init(), Applications.init(), Entitlements.init()]);
  const seller = new mongoose.Types.ObjectId(), buyer = new mongoose.Types.ObjectId(), other = new mongoose.Types.ObjectId(), quiz = new mongoose.Types.ObjectId();
  await db.collection('users').insertMany([seller, buyer, other].map(_id => ({ _id, isActive: true, tokenVersion: 0, role: 'user' })));
  await approvedSellerFixture(db, seller);
  await db.collection('quizzes').insertOne({ _id: quiz, uploader: seller, questionCount: 1, title: 'Current source quiz' });
  const refs = [{ contentType: 'quiz', contentId: String(quiz) }];
  const free = await Listings.create({ sellerId: seller, title: 'Free practice resource', slug: 'free-version-resource', description: 'Original terms', price: 0, currency: 'INR',
    status: 'published', publishedAt: new Date(), contents: refs, contentRef: refs[0], allowDownload: true, allowReuse: false });
  const paid = await Listings.create({ sellerId: seller, title: 'Paid practice resource', slug: 'paid-version-resource', price: 12.34, currency: 'INR', status: 'published',
    publishedAt: new Date(), contents: refs, contentRef: refs[0], allowDownload: false, allowReuse: true, licenseType: 'team' });
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace`;
  const request = async (path, method = 'GET', body, actor = buyer, extra = {}) => {
    const response = await fetch(base + path, { method, headers: { authorization: `Bearer ${jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' })}`,
      'content-type': 'application/json', ...extra }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
  };
  const claims = await Promise.all(Array.from({ length: 4 }, () => request(`/listings/${free._id}/claim`, 'POST', {})));
  assert.equal(claims.every(result => result.status === 200), true);
  const bindingId = claims[0].body.data.access.purchaseVersionId; assert.match(bindingId, /^[a-f\d]{24}$/);
  assert.equal(new Set(claims.map(result => result.body.data.access.purchaseVersionId)).size, 1);
  assert.equal(await Versions.countDocuments(), 1); assert.equal(await Entitlements.countDocuments(), 1);
  const license = await Entitlements.findOne({ listingId: free._id, userId: buyer }).lean();
  assert.equal(license.allowDownload, true); assert.equal(license.allowReuse, false); assert.equal(license.licensedContents[0].contentId, String(quiz));
  const path = `/listings/${free._id}/purchase-versions/${bindingId}`;
  const history = await request(path); assert.equal(history.status, 200); assert.equal(history.cache, 'private, no-store');
  assert.equal(history.body.data.version.snapshot.sourceBinding, 'live_source_references');
  assert.equal(history.body.data.version.hash, purchaseSnapshotHash(history.body.data.version.snapshot));
  assert.equal((await request(path, 'GET', undefined, other)).status, 404);
  assert.equal((await request(path, 'GET', undefined, seller)).status, 200);
  assert.equal((await request(`/listings/${paid._id}/purchase-versions/${bindingId}`, 'GET', undefined, seller)).status, 404);
  assert.equal((await request(`/listings/${free._id}/purchase-versions/${new mongoose.Types.ObjectId()}`, 'GET', undefined, seller)).status, 404);
  await Listings.updateOne({ _id: free._id }, { $set: { allowDownload: false, allowReuse: true, title: 'Changed current listing title' } });
  const access = await request(`/listings/${free._id}/access`); assert.equal(access.body.data.access.canDownload, true); assert.equal(access.body.data.access.canReuse, false);
  assert.equal((await request(path)).body.data.version.snapshot.title, 'Free practice resource');
  await assert.rejects(() => Versions.updateOne({ _id: bindingId }, { $set: { hash: 'b'.repeat(64) } }), /immutable/);
  await assert.rejects(() => Versions.deleteOne({ _id: bindingId }), /immutable/);
  const row = await Versions.findById(bindingId).lean();
  await assert.rejects(() => new Versions({ ...row, snapshot: { ...row.snapshot, questions: [] } }).validate(), /Invalid purchase version metadata/);
  await db.collection(Versions.collection.name).updateOne({ _id: row._id }, { $set: { 'snapshot.allowDownload': false } });
  assert.equal((await request(`/listings/${free._id}/access`)).status, 503);
  await db.collection(Versions.collection.name).updateOne({ _id: row._id }, { $set: { snapshot: row.snapshot } });
  await Entitlements.updateOne({ _id: license._id }, { $set: { status: 'revoked' } });
  assert.equal((await request(`/listings/${free._id}/access`)).body.data.access.canView, false);
  assert.equal((await request(path)).status, 200, 'License history remains readable after revocation without restoring access');
  const order = await request('/orders', 'POST', { listingId: String(paid._id) }, other, { 'idempotency-key': randomUUID() });
  assert.equal(order.status, 201); assert.match(order.body.data.order.purchaseVersionId, /^[a-f\d]{24}$/);
  const paidVersion = (await request(`/listings/${paid._id}/purchase-versions/${order.body.data.order.purchaseVersionId}`, 'GET', undefined, other)).body.data.version;
  assert.equal(paidVersion.snapshot.amountMinor, 1234); assert.equal(paidVersion.snapshot.licenseType, 'team');
  const legacy = await Entitlements.create({ userId: other, listingId: free._id, source: 'free', status: 'active', contentRef: { type: 'quiz', ...refs[0] } });
  assert.equal((await request(`/listings/${free._id}/access`, 'GET', undefined, other)).body.data.access.canDownload, false);
  assert.equal(legacy.purchaseVersionId, null, 'No historical version is invented for old grants');
  const before = await Versions.countDocuments(); const old = await capturePurchaseVersion(paid); assert.equal(old.versionId, order.body.data.order.purchaseVersionId);
  assert.equal(await Versions.countDocuments(), before);
  const fresh = await Listings.create({ sellerId: seller, title: 'Capture recovery resource', slug: 'capture-recovery-resource', price: 0, currency: 'INR',
    status: 'published', publishedAt: new Date(), contents: refs, contentRef: refs[0] });
  const originalCreate = Versions.create;
  Versions.create = async () => { throw new Error('Simulated purchase version storage outage'); };
  try {
    assert.equal((await request(`/listings/${fresh._id}/claim`, 'POST', {})).status, 500);
    assert.equal(await Entitlements.countDocuments({ listingId: fresh._id }), 0, 'Version storage failure cannot grant an unrecorded new license');
  } finally { Versions.create = originalCreate; }
  assert.equal((await request(`/listings/${fresh._id}/claim`, 'POST', {})).status, 200, 'Retry recovers after the reservation without duplicate grants');
  assert.equal(await Entitlements.countDocuments({ listingId: fresh._id }), 1);
});
