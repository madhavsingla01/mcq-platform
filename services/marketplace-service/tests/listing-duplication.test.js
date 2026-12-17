import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { approvedSellerFixture } from '../../../tests/fixtures/approved-marketplace-seller.mjs';

const database = `qf_listing_copies_${randomUUID().replaceAll('-', '')}`;
Object.assign(process.env, { NODE_ENV: 'test', PORT: '5013', CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: 'listing-copies-isolated-test-secret-at-least-32-bytes', MONGO_URI: `mongodb://127.0.0.1:27017/${database}`, MEDIA_DB_NAME: database });
const { app } = await import('../dist/server.js');
const { default: Listings } = await import('../dist/models/MarketplaceListing.model.js');
const { default: Accounts } = await import('../dist/models/SellerAccount.model.js');
const { default: Applications } = await import('../dist/models/SellerApplication.model.js');
const { flushDuplicateAuditReceipts } = await import('../dist/services/listing-duplicate-audit.service.js');

test('duplicate is owner-scoped, versioned, private, bounded and recoverably idempotent without copying grants or source content', async t => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 }); assert.equal(mongoose.connection.name, database);
  const db = mongoose.connection.db, server = http.createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([Listings.init(), Accounts.init(), Applications.init()]);
  const seller = new mongoose.Types.ObjectId(), other = new mongoose.Types.ObjectId(), unapproved = new mongoose.Types.ObjectId(), quiz = new mongoose.Types.ObjectId();
  await db.collection('users').insertMany([seller, other, unapproved].map(_id => ({ _id, isActive: true, tokenVersion: 0, role: 'user' })));
  await approvedSellerFixture(db, seller); await approvedSellerFixture(db, other);
  await db.collection('quizzes').insertOne({ _id: quiz, uploader: seller, title: 'Source question bank', questionCount: 1 });
  const contents = [{ contentType: 'quiz', contentId: String(quiz) }];
  const source = await Listings.create({ sellerId: seller, slug: 'original-study-pack', title: 'Original study pack', description: 'Original description',
    price: 12.34, currency: 'INR', contents, contentRef: contents[0], status: 'published', publishedAt: new Date(),
    termsLockedAt: new Date(), rating: 5, reviewCount: 9, salesCount: 12, currentRevision: 4, allowDownload: true,
    verificationResponse: 'PRIVATE REVIEW RESPONSE', moderationFeedback: { decision: 'approved', notes: 'PRIVATE REVIEW NOTES', decidedAt: new Date() } });
  const sourceSnapshot = await db.collection('marketplacelistings').findOne({ _id: source._id });
  await db.collection('marketplaceentitlements').insertOne({ userId: other, listingId: source._id, status: 'active' });
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace`;
  const request = async (key = randomUUID(), body = { expectedVersion: 0 }, actor = seller, extra = {}, targetId = source._id) => {
    const response = await fetch(`${base}/listings/${targetId}/duplicate`, { method: 'POST', headers: { 'content-type': 'application/json',
      authorization: `Bearer ${jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' })}`, 'idempotency-key': key, ...extra }, body: JSON.stringify(body) });
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  };
  assert.equal((await request(undefined, { expectedVersion: 0 }, unapproved)).status, 403);
  assert.equal((await request(undefined, { expectedVersion: 0 }, other)).status, 404);
  assert.equal((await request('bad-key')).status, 400);
  assert.equal((await request(undefined, { expectedVersion: 0, status: 'published' })).status, 400);
  assert.equal((await request(undefined, { expectedVersion: 1 })).status, 409);
  assert.equal((await request(undefined, undefined, seller, { origin: 'https://evil.invalid' })).status, 403);
  const cookie = `accessToken=${jwt.sign({ id: String(seller), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' })}; csrfToken=fixture-csrf`;
  assert.equal((await request(undefined, undefined, seller, { cookie })).status, 403);
  const key = randomUUID(), attempts = await Promise.all(Array.from({ length: 6 }, () => request(key)));
  assert.equal(attempts.filter(value => value.status === 201).length, 1);
  assert.equal(attempts.every(value => [200, 201].includes(value.status)), true);
  const copyId = attempts[0].body.data.listingId;
  assert.equal(new Set(attempts.map(value => value.body.data.listingId)).size, 1);
  assert.equal(attempts[0].cache, 'private, no-store');
  const copy = await db.collection('marketplacelistings').findOne({ _id: new mongoose.Types.ObjectId(copyId) });
  assert.equal(copy.status, 'draft'); assert.equal(copy.title, 'Copy of Original study pack'); assert.equal(copy.price, 12.34);
  assert.equal(copy.rating, 0); assert.equal(copy.salesCount, 0); assert.equal(copy.reviewCount, 0); assert.equal(copy.currentRevision, 1);
  assert.equal(copy.publishedAt, null); assert.equal(copy.termsLockedAt, null); assert.equal(copy.moderationFeedback, null); assert.equal(copy.verificationResponse, '');
  assert.equal(copy.contents[0].contentId, String(quiz)); assert.equal('questions' in copy, false);
  assert.equal((await fetch(`${base}/listings/${copyId}`)).status, 404, 'The new private copy is not publicly readable');
  assert.equal(copy.duplication.sourceVersion, 0); assert.equal(String(copy.duplication.sourceListingId), String(source._id));
  assert.equal(JSON.stringify(attempts).includes('PRIVATE REVIEW'), false); assert.equal(JSON.stringify(attempts).includes('keyHash'), false);
  assert.deepEqual(await db.collection('marketplacelistings').findOne({ _id: source._id }), sourceSnapshot);
  assert.equal(await db.collection('marketplaceentitlements').countDocuments(), 1);
  assert.equal(await db.collection('marketplaceauditlogs').countDocuments({ listingId: copy._id, action: 'duplicated' }), 1);
  assert.equal((await request(key, { expectedVersion: 1 })).status, 409);
  const auditPrototype = Object.getPrototypeOf(db.collection('marketplaceauditlogs')), originalUpdate = auditPrototype.updateOne;
  let failAudit;
  auditPrototype.updateOne = async function (...args) {
    if (this.collectionName === 'marketplaceauditlogs' && failAudit === 'before') { failAudit = null; throw new Error('Simulated audit storage outage'); }
    const result = await originalUpdate.apply(this, args);
    if (this.collectionName === 'marketplaceauditlogs' && failAudit === 'after') { failAudit = null; throw new Error('Simulated lost audit acknowledgement'); }
    return result;
  };
  try {
    for (const mode of ['before', 'after']) {
      failAudit = mode; const recoveryKey = randomUUID();
      assert.equal((await request(recoveryKey)).status, 500);
      assert.equal(await Listings.countDocuments({ duplicateAuditPending: true }), 1);
      await flushDuplicateAuditReceipts();
      assert.equal(await Listings.countDocuments({ duplicateAuditPending: true }), 0, 'Worker recovers the receipt even if the seller never retries');
      const recovered = await request(recoveryKey); assert.equal(recovered.status, 200); assert.equal(recovered.body.data.created, false);
      assert.equal(await db.collection('marketplaceauditlogs').countDocuments({ listingId: new mongoose.Types.ObjectId(recovered.body.data.listingId), action: 'duplicated' }), 1);
    }
  } finally { auditPrototype.updateOne = originalUpdate; }
  const fileId = randomUUID();
  await db.collection('mediaassets').insertOne({ _id: fileId, ownerId: String(seller), purpose: 'educational-resource', status: 'ready',
    deletedAt: null, originalName: 'practice.xlsx', sanitized: true });
  const bundleRefs = [...contents, { contentType: 'educational_resource', contentId: fileId }];
  const bundle = await Listings.create({ sellerId: seller, title: 'Mixed study bundle', slug: 'mixed-study-bundle', price: 0, currency: 'INR',
    contents: bundleRefs, contentRef: contents[0], contentType: 'bundle', status: 'draft', licenseType: 'team' });
  assert.equal((await request(key, undefined, seller, {}, bundle._id)).status, 409, 'One key cannot create copies of different sources');
  const bundleCopy = await request(undefined, undefined, seller, {}, bundle._id); assert.equal(bundleCopy.status, 201);
  const copiedBundle = await Listings.findById(bundleCopy.body.data.listingId).lean();
  assert.equal(copiedBundle.contentType, 'bundle'); assert.equal(copiedBundle.licenseType, 'team');
  assert.deepEqual(copiedBundle.contents.map(row => String(row.contentId)), [String(quiz), fileId]);
  assert.equal(await db.collection('mediaassets').countDocuments(), 1, 'Copying a listing never copies the source file');
  await db.collection('mediaassets').updateOne({ _id: fileId }, { $set: { status: 'quarantined' } });
  assert.equal((await request(undefined, undefined, seller, {}, bundle._id)).status, 403, 'A newly quarantined resource blocks duplication');
  await Accounts.updateOne({ userId: seller }, { $set: { state: 'SUSPENDED' } }); assert.equal((await request(key)).status, 403);
  await Accounts.updateOne({ userId: seller }, { $set: { state: 'ACTIVE' } });
  await Listings.updateOne({ _id: source._id }, { $set: { restriction: { state: 'taken_down', reason: 'Policy test', category: 'policy', changedAt: new Date() } } });
  assert.equal((await request()).status, 409);
  await Listings.updateOne({ _id: source._id }, { $set: { restriction: null } });
  await db.collection('quizzes').updateOne({ _id: quiz }, { $set: { uploader: other } }); assert.equal((await request()).status, 403);
  await db.collection('quizzes').updateOne({ _id: quiz }, { $set: { uploader: seller } });
  await Accounts.updateOne({ userId: seller }, { $set: { listingDuplicateWindowAt: new Date(), listingDuplicateWindowCount: 19 } });
  const limited = await Promise.all([request(), request(), request()]);
  assert.equal(limited.filter(value => value.status === 201).length, 1); assert.equal(limited.filter(value => value.status === 429).length, 2);
  assert.equal((await request(key)).status, 200, 'Successful retry does not consume exhausted creation quota');
  await Listings.updateOne({ _id: copy._id }, { $set: { deletedAt: new Date() } });
  assert.equal((await request(key)).status, 409, 'Replay never recreates a deleted draft');
  await Accounts.updateOne({ userId: seller }, { $set: { listingDuplicateWindowAt: new Date(Date.now() - 61_000) } });
  assert.equal((await request()).status, 201, 'Expired admission window permits a new draft');
  await Listings.updateOne({ _id: source._id }, { $set: { licenseType: 'subscription' } });
  assert.equal((await request()).status, 409, 'Unsupported legacy subscriptions never silently become permanent single-user licenses');
});
