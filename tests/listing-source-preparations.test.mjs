import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import http from 'node:http';
import { approvedSellerFixture } from './fixtures/approved-marketplace-seller.mjs';

assert.equal(process.env.LISTING_SOURCE_TEST_ISOLATED, '1', 'Run through npm run test:listing-source-preparations');
const uri = new URL(process.env.MONGO_URI); assert.equal(uri.hostname, '127.0.0.1');
assert.equal(uri.port, process.env.QUIZ_RELEASE_TEST_REPLICA_PORT); assert.ok(!['27017', '27018'].includes(uri.port));
const name = uri.pathname.slice(1); assert.match(name, /^qf_listing_sources_[a-f\d]{32}$/);
const require = createRequire(new URL('../services/marketplace-service/package.json', import.meta.url));
const mongoose = require('mongoose'), jwt = require('jsonwebtoken');
const { app } = await import('../services/marketplace-service/dist/server.js');
const { default: Listings } = await import('../services/marketplace-service/dist/models/MarketplaceListing.model.js');
const { default: Preparations } = await import('../services/marketplace-service/dist/models/MarketplaceSourcePreparation.model.js');
const { default: Accounts } = await import('../services/marketplace-service/dist/models/SellerAccount.model.js');

test('listing preparation uses real Quiz/Media releases with owner/version binding, immutable history and no purchase activation', { timeout: 45000 }, async t => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 }); assert.equal(mongoose.connection.name, name);
  let server;
  t.after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); });
  await Promise.all([Listings.init(), Preparations.init(), Accounts.init()]);
  const db = mongoose.connection.db, seller = new mongoose.Types.ObjectId(), other = new mongoose.Types.ObjectId();
  await db.collection('users').insertMany([seller, other].map(_id => ({ _id, name: 'Isolated listing author', email: `${_id}@example.invalid`,
    username: `source_${String(_id).slice(-8)}`, userCode: `USR-${String(_id).slice(-8)}`, isActive: true, isDeleted: false, tokenVersion: 0, role: 'user' })));
  await approvedSellerFixture(db, seller);
  const quizId = new mongoose.Types.ObjectId(), assetId = randomUUID(), at = new Date(), content = Buffer.from('%PDF-1.4\nDisposable source-release fixture\n');
  const sourcePath = path.join(process.env.MEDIA_STORAGE_PATH, assetId, 'source.pdf');
  await mkdir(path.dirname(sourcePath), { recursive: true }); await writeFile(sourcePath, content);
  await db.collection('quizzes').insertOne({ _id: quizId, uploader: seller, title: 'Original quiz edition', description: '', category: 'General', difficulty: 'All Levels',
    contentKind: 'quiz', builderMode: 'exam', questionCount: 1, totalMarks: 1, quickModeEnabled: true, isChallenge: false, visibility: 'private', isPublic: false,
    metadata: { savedAsDraft: false }, createdAt: at, updatedAt: at, settings: { timeLimit: 0, timerMode: 'none', instantFeedback: false, shuffleQuestions: false,
      shuffleOptions: false, showExplanation: true, allowReview: true } });
  await db.collection('questions').insertOne({ _id: new mongoose.Types.ObjectId(), quizId, questionNumber: 1, orderIndex: 0, questionText: 'Original preserved question',
    questionType: 'multiple_choice', options: [{ optionId: 'option-a', label: 'A', text: 'Secret correct answer', isCorrect: true },
      { optionId: 'option-b', label: 'B', text: 'Other choice', isCorrect: false }], correctAnswer: 'A', explanation: '', marks: 1, negativeMarks: 0,
    category: 'General', difficulty: 'All Levels', accessibilityMedia: [], settings: {} });
  const hash = createHash('sha256').update(content).digest('hex');
  await db.collection('mediaassets').insertOne({ _id: assetId, ownerId: String(seller), kind: 'document', assetType: 'document', purpose: 'educational-resource',
    status: 'ready', sanitized: true, originalName: 'practice.pdf', sourceMimeType: 'application/pdf', sourceSize: content.length,
    sourcePath, fileHash: hash, checksumSha256: hash, createdAt: at, updatedAt: at, deletedAt: null,
    content: { filePath: sourcePath, fileSize: content.length, mimeType: 'application/pdf' } });
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace`;
  const token = actor => jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const request = async (url, { actor = seller, method = 'GET', body, key, headers = {} } = {}) => {
    const response = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(actor ? { authorization: `Bearer ${token(actor)}` } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
  };
  const refs = [{ contentType: 'quiz', contentId: String(quizId) }, { contentType: 'educational_resource', contentId: assetId }];
  const input = version => ({ schemaVersion: 1, expectedVersion: version, sources: refs.map(ref => ({ ...ref, expectedUpdatedAt: at.toISOString() })) });
  const create = async title => {
    const response = await request('/listings', { method: 'POST', body: { title, price: 0, currency: 'INR', contents: refs } });
    assert.equal(response.status, 201, JSON.stringify(response.body)); return response.body.data.listing;
  };
  const listing = await create('Preserved quiz and file bundle'), route = `/listings/${listing.listingId}/source-preparations`, key = randomUUID();
  let prepared;
  t.beforeEach(async () => {
    await Accounts.updateOne({ userId: seller }, { $set: { sourcePreparationWindowAt: null, sourcePreparationWindowCount: 0 } });
    await db.collection('mediareleasebudgets').updateOne({ _id: String(seller) }, { $set: { requestWindow: 0, requestCount: 0 } });
  });
  await t.test('ownership, active seller approval, CSRF, exact listing/source versions and strict inputs are mandatory', async () => {
    const options = { method: 'POST', body: input(listing.version), key };
    assert.equal((await request(route, { ...options, actor: null })).status, 401);
    assert.equal((await request(route, { ...options, actor: other })).status, 404);
    assert.equal((await request(route, { ...options, key: undefined })).status, 400);
    assert.equal((await request(route, { ...options, body: { ...options.body, sellerId: String(other) } })).status, 400);
    assert.equal((await request(route, { ...options, body: { ...options.body, expectedVersion: 100 } })).status, 409);
    assert.equal((await request(route, { ...options, body: { ...options.body, sources: [...options.body.sources].reverse() } })).status, 400);
    assert.equal((await request(route, { ...options, headers: { cookie: `accessToken=${token(seller)}` } })).status, 403);
    await Accounts.updateOne({ userId: seller }, { $set: { state: 'SUSPENDED' } });
    assert.equal((await request(route, options)).status, 403);
    await Accounts.updateOne({ userId: seller }, { $set: { state: 'ACTIVE' } });
    assert.equal(await Preparations.countDocuments(), 0);
  });
  await t.test('real producer captures are bound to the listing without copying questions or activating publication/purchases', async () => {
    const result = await request(route, { method: 'POST', body: input(listing.version), key });
    assert.equal(result.status, 201, JSON.stringify(result.body)); assert.equal(result.cache, 'private, no-store'); prepared = result.body.data;
    assert.equal(prepared.snapshot.scope, 'review_preparation'); assert.equal(prepared.snapshot.listingVersion, listing.version);
    assert.equal(prepared.snapshot.sources[0].release.quizId, String(quizId)); assert.equal(prepared.snapshot.sources[1].release.snapshot.assetId, assetId);
    assert.equal(prepared.snapshot.sources[1].release.snapshot.contentHash, hash);
    assert.equal(JSON.stringify(result.body).includes('Secret correct answer'), false); assert.equal(JSON.stringify(result.body).includes('sourcePath'), false);
    assert.equal((await Listings.findById(listing.listingId)).status, 'draft');
    assert.equal(await db.collection('marketplaceorders').countDocuments(), 0); assert.equal(await db.collection('marketplaceentitlements').countDocuments(), 0);
    assert.equal(await db.collection('quizsourcereleases').countDocuments(), 1); assert.equal(await db.collection('mediasourcereleases').countDocuments(), 1);
    assert.equal((await request(`${route}/${prepared.preparationId}`, { actor: other })).status, 404);
    const replay = await request(route, { method: 'POST', body: input(listing.version), key }); assert.equal(replay.status, 200);
    assert.equal(replay.body.data.preparationId, prepared.preparationId);
    assert.equal((await request(route, { method: 'POST', body: { ...input(listing.version), expectedVersion: 99 }, key })).status, 409);
  });
  await t.test('parallel identical preparations persist one owner-bound record', async () => {
    const row = await create('Concurrent prepared edition'), sameKey = randomUUID(), path = `/listings/${row.listingId}/source-preparations`;
    const results = await Promise.all([1, 2].map(() => request(path, { method: 'POST', body: input(row.version), key: sameKey })));
    assert.ok(results.every(result => [200, 201, 409].includes(result.status)), JSON.stringify(results));
    const replay = await request(path, { method: 'POST', body: input(row.version), key: sameKey }); assert.equal(replay.status, 200);
    assert.equal(await Preparations.countDocuments({ listingId: row.listingId }), 1);
  });
  await t.test('an edit while producer capture is pending cannot attach sources to the changed listing', async () => {
    const row = await create('Racing listing metadata'), mediaOrigin = process.env.MEDIA_SERVICE_URL;
    let enter, release; const entered = new Promise(resolve => { enter = resolve; }), wait = new Promise(resolve => { release = resolve; });
    const proxy = http.createServer(async (req, res) => {
      let body = ''; for await (const chunk of req) body += chunk; enter(); await wait;
      const response = await fetch(new URL(req.url, mediaOrigin), { method: 'POST', headers: { authorization: req.headers.authorization,
        'content-type': 'application/json', 'idempotency-key': req.headers['idempotency-key'] }, body });
      res.writeHead(response.status, { 'content-type': 'application/json' }); res.end(await response.text());
    });
    await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve)); process.env.MEDIA_SERVICE_URL = `http://127.0.0.1:${proxy.address().port}`;
    try {
      const pending = request(`/listings/${row.listingId}/source-preparations`, { method: 'POST', body: input(row.version), key: randomUUID() });
      await entered;
      assert.equal((await request(`/listings/${row.listingId}`, { method: 'PATCH', body: { expectedVersion: row.version, title: 'Edited during capture' } })).status, 200);
      release(); assert.equal((await pending).status, 409);
      assert.equal(await Preparations.countDocuments({ listingId: row.listingId }), 0);
    } finally { release(); process.env.MEDIA_SERVICE_URL = mediaOrigin; await new Promise(resolve => proxy.close(resolve)); }
  });
  await t.test('a lost database acknowledgment can be reconciled by key without another prepared record', async () => {
    const row = await create('Recoverable preparation'), path = `/listings/${row.listingId}/source-preparations`, operationKey = randomUUID(), save = Preparations.prototype.save;
    Preparations.prototype.save = async function (...args) { await save.apply(this, args); throw new Error('Injected lost preparation acknowledgment'); };
    try { assert.equal((await request(path, { method: 'POST', body: input(row.version), key: operationKey })).status, 500); }
    finally { Preparations.prototype.save = save; }
    const replay = await request(path, { method: 'POST', body: input(row.version), key: operationKey }); assert.equal(replay.status, 200);
    assert.equal(await Preparations.countDocuments({ listingId: row.listingId }), 1);
  });
  await t.test('preparation admission is durable and independent of duplicate-listing allowance', async () => {
    await Accounts.updateOne({ userId: seller }, { $set: { sourcePreparationWindowAt: new Date(), sourcePreparationWindowCount: 20 } });
    assert.equal((await request(route, { method: 'POST', body: input(listing.version), key: randomUUID() })).status, 429);
    const account = await Accounts.findOne({ userId: seller }).select('+listingDuplicateWindowCount'); assert.equal(account.listingDuplicateWindowCount, 0);
  });
  await t.test('source mutations do not rewrite preparation history; corruption and model mutation are refused', async () => {
    await db.collection('quizzes').updateOne({ _id: quizId }, { $set: { updatedAt: new Date(at.getTime() + 10000), title: 'Later live source' } });
    assert.equal((await request(route, { method: 'POST', body: input(listing.version), key: randomUUID() })).status, 409);
    const history = await request(`${route}/${prepared.preparationId}`); assert.equal(history.status, 200); assert.equal(history.body.data.hash, prepared.hash);
    const stored = await Preparations.findById(prepared.preparationId).select('+keyHash');
    await assert.rejects(stored.deleteOne(), /immutable/); await assert.rejects(Preparations.updateOne({ _id: stored._id }, { $set: { hash: 'd'.repeat(64) } }), /immutable/);
    await db.collection('marketplacesourcepreparations').updateOne({ _id: stored._id }, { $set: { 'snapshot.listingFingerprint': 'e'.repeat(64) } });
    assert.equal((await request(`${route}/${prepared.preparationId}`)).status, 503);
    await db.collection('marketplacesourcepreparations').updateOne({ _id: stored._id }, { $set: { snapshot: stored.snapshot } });
    assert.equal((await db.collection('quizsourcereleases').findOne()).payload.questions[0].questionText, 'Original preserved question');
  });
});
