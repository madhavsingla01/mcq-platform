import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { approvedSellerFixture } from '../../../tests/fixtures/approved-marketplace-seller.mjs';

const database = 'mcq_listing_restrictions_' + randomUUID().replaceAll('-', '');
Object.assign(process.env, { NODE_ENV: 'test', PORT: '5013', CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: 'marketplace-listing-restrictions-test-secret-32-bytes', MONGO_URI: `mongodb://127.0.0.1:27017/${database}` });
const { app } = await import('../dist/server.js');
const { default: Listings } = await import('../dist/models/MarketplaceListing.model.js');
const { MarketplaceRestrictionResponse, MarketplaceRestrictionsResponse } = await import('../../../contracts/dist/v1/marketplace.js');

test('listing restrictions separate sales suspension from licensed takedown and preserve source and commerce records', async t => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 2500 });
  assert.equal(mongoose.connection.name, database); assert.match(database, /^mcq_listing_restrictions_[a-f0-9]{32}$/);
  const db = mongoose.connection.db, seller = new mongoose.Types.ObjectId(), buyer = new mongoose.Types.ObjectId();
  const moderator = new mongoose.Types.ObjectId(), outsider = new mongoose.Types.ObjectId(), quizId = new mongoose.Types.ObjectId();
  let permissions = ['manage_content'];
  const authority = http.createServer((_req, res) => { res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ success: true, data: { actorId: String(moderator), permissions } })); });
  await new Promise(resolve => authority.listen(0, '127.0.0.1', resolve));
  process.env.ADMIN_SERVICE_URL = `http://127.0.0.1:${authority.address().port}`;
  const server = http.createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await Promise.all([new Promise(resolve => server.close(resolve)), new Promise(resolve => authority.close(resolve))]);
    await db.dropDatabase(); await mongoose.disconnect(); });
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace`;
  const request = async (path, actor = moderator, body, headers = {}) => {
    const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json',
      ...(actor ? { Authorization: 'Bearer ' + jwt.sign({ id: String(actor), tokenVersion: 0, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '1h' }) } : {}), ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
  };
  await db.collection('users').insertMany([seller, buyer, moderator, outsider].map(_id => ({ _id, isActive: true, tokenVersion: 0, username: String(_id) })));
  await approvedSellerFixture(db, seller, moderator);
  await db.collection('quizzes').insertOne({ _id: quizId, uploader: seller, title: 'Original source', questionCount: 1 });
  const listing = await Listings.create({ title: 'Restricted resource', slug: 'restricted-' + randomUUID(), sellerId: seller, price: 0,
    currency: 'USD', status: 'published', publishedAt: new Date(), allowDownload: true,
    contents: [{ contentType: 'quiz', contentId: quizId }], contentRef: { contentType: 'quiz', contentId: quizId } });
  const id = String(listing._id), path = '/moderation/listings/' + id;
  const license = { listingId: listing._id, userId: buyer, status: 'active', licenseType: 'single_user', validUntil: null };
  await db.collection('marketplaceentitlements').insertOne(license);
  await db.collection('marketplaceorders').insertOne({ listingId: listing._id, buyerId: buyer, status: 'completed', amountMinor: 0 });
  const payload = { action: 'suspend', expectedVersion: 0, category: 'policy', reason: 'Investigating a complaint' };
  assert.equal((await request('/moderation/listings')).status, 403, 'review permission alone cannot restrict content');
  assert.equal((await request(path, moderator, payload)).status, 403);
  permissions = ['restrict_content'];
  assert.equal((await request(path, null, payload)).status, 401);
  const { expectedVersion: omitted, ...unversioned } = payload;
  assert.equal((await request(path, moderator, unversioned)).status, 400);
  for (const invalid of [{ ...payload, reason: ' ' }, { ...payload, expectedVersion: -1 }, { ...payload, reason: 'x'.repeat(501) },
    { ...payload, restriction: { state: 'none' } }]) assert.equal((await request(path, moderator, invalid)).status, 400);
  assert.equal((await request(path, moderator, payload, { origin: 'https://attacker.invalid' })).status, 403);
  const queue = await request('/moderation/listings?state=all');
  assert.equal(queue.status, 200); assert.equal(queue.cache, 'private, no-store'); MarketplaceRestrictionsResponse.parse(queue.body);
  const concurrent = await Promise.all([request(path, moderator, payload), request(path, moderator, payload)]);
  assert.deepEqual(concurrent.map(result => result.status).sort(), [200, 409]);
  const suspended = MarketplaceRestrictionResponse.parse(concurrent.find(result => result.status === 200).body).data.listing;
  assert.equal(suspended.status, 'published'); assert.equal(suspended.restriction.state, 'suspended');
  assert.equal((await request('/catalog', null)).body.data.pagination.total, 0);
  assert.equal((await request('/listings/' + id, null)).status, 404);
  assert.equal((await request('/listings/' + id + '/claim', outsider, {})).status, 404);
  assert.equal((await request('/listings/' + id + '/access', buyer)).body.data.access.canView, true);
  assert.equal((await request('/listings/' + id + '/access', outsider)).status, 404);
  assert.equal((await request('/listings/' + id + '/transition', seller, { status: 'archived', expectedVersion: suspended.version })).status, 409);
  assert.equal((await request(path, moderator, { ...payload, action: 'takedown' })).status, 409);
  const taken = await request(path, moderator, { ...payload, action: 'takedown', expectedVersion: suspended.version, category: 'copyright', reason: 'Rights investigation' });
  assert.equal(taken.status, 200); const down = MarketplaceRestrictionResponse.parse(taken.body).data.listing;
  const access = await request('/listings/' + id + '/access', buyer);
  assert.equal(access.status, 200); assert.equal(access.body.data.access.state, 'taken_down');
  assert.equal(access.body.data.access.canView, false); assert.equal(access.body.data.access.canDownload, false); assert.deepEqual(access.body.data.contents, []);
  assert.equal((await request('/listings/' + id + '/preview', buyer)).status, 404);
  const details = await request('/listings/' + id, buyer);
  assert.equal(details.status, 200); assert.deepEqual(details.body.data.listing.previews, []);
  assert.equal(JSON.stringify(details.body).includes('Rights investigation'), false, 'creator-only reasons remain private');
  const library = await request('/entitlements', buyer);
  assert.equal(library.body.data.entitlements[0].availability, 'taken_down'); assert.equal(library.body.data.entitlements[0].status, 'active');
  assert.equal((await request('/creator/listings/' + id, seller)).body.data.listing.restriction.reason, 'Rights investigation');
  assert.equal((await request(path, moderator, { ...payload, expectedVersion: down.version })).status, 409, 'a takedown cannot be downgraded to sales suspension');
  await db.collection('marketplaceentitlements').updateOne({ listingId: listing._id }, { $set: { status: 'revoked' } });
  const reinstated = await request(path, moderator, { ...payload, action: 'reinstate', reason: 'Rights verified', expectedVersion: down.version });
  assert.equal(reinstated.status, 200); assert.equal(reinstated.body.data.listing.status, 'published');
  assert.equal((await request('/listings/' + id + '/access', buyer)).body.data.access.state, 'revoked');
  assert.equal((await request('/catalog', null)).body.data.pagination.total, 1);
  assert.equal(await db.collection('quizzes').countDocuments({ _id: quizId }), 1);
  assert.equal(await db.collection('marketplaceorders').countDocuments({ listingId: listing._id }), 1);
  assert.equal(await db.collection('marketplaceentitlements').countDocuments({ listingId: listing._id }), 1);
  const audits = await db.collection('marketplaceauditlogs').find({ listingId: listing._id }).sort({ occurredAt: 1 }).toArray();
  assert.deepEqual(audits.map(row => [row.action, row.fromStatus, row.toStatus]), [
    ['suspended', 'none', 'suspended'], ['taken_down', 'suspended', 'taken_down'], ['reinstated', 'taken_down', 'none'] ]);
  assert.equal(await db.collection('outbox_events').countDocuments({ eventType: 'marketplace.moderation.v1' }), 3);
  permissions = ['view_audit_logs'];
  await db.collection('marketplaceauditlogs').insertOne({ actorId: moderator, sellerId: seller, action: 'seller_verification_verified', occurredAt: new Date(),
    fromStatus: 'pending', toStatus: 'verified', notes: 'Legacy record', revisionNumber: null, category: null, caseId: null });
  await db.collection('marketplaceauditlogs').insertOne({ actorId: seller, action: 'seller_identity_updated', accountType: 'organization', occurredAt: new Date() });
  const audit = await request('/moderation/audit');
  assert.equal(audit.status, 200, JSON.stringify(audit.body)); assert.equal(audit.body.data.logs.length, 5);
  assert.equal(audit.body.data.logs.find(row => row.action === 'seller_identity_updated').targetId, String(seller));
  assert.equal('revisionNumber' in audit.body.data.logs.find(row => row.action === 'seller_verification_verified').metadata, false);
  permissions = [];
  assert.equal((await request('/moderation/listings')).status, 403, 'withdrawn scopes take effect immediately');
});
