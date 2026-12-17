import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, writeFile, readFile, unlink, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const require = createRequire(new URL('../services/media-service/package.json', import.meta.url));
const mongoose = require('mongoose'), jwt = require('jsonwebtoken');
function port(name, fallback) { const raw = process.env[name] ?? String(fallback); assert.match(raw, /^\d{1,5}$/); const value = Number(raw); assert.ok(value > 0 && value < 65536); return value; }
const replicaPort = port('QUIZ_RELEASE_TEST_REPLICA_PORT', 27018), standalonePort = port('QUIZ_RELEASE_TEST_STANDALONE_PORT', 27017);
assert.notEqual(replicaPort, standalonePort);
const database = `qf_media_release_${randomUUID().replaceAll('-', '')}`, parent = await realpath(tmpdir());
const storageRoot = await mkdtemp(path.join(parent, 'qf-media-release-api-'));
Object.assign(process.env, { NODE_ENV: 'test', PORT: '5007', CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: 'isolated-media-release-test-key-at-least-32-bytes', MEDIA_STORAGE_PATH: storageRoot,
  MONGO_URI: `mongodb://127.0.0.1:${replicaPort}/${database}?directConnection=true`, MEDIA_MAX_FILE_SIZE: '12582912',
  MEDIA_EDUCATIONAL_MAX_FILE_SIZE: '1024', MEDIA_RELEASE_MAX_STORAGE_BYTES: '4096', MEDIA_RELEASE_MAX_COUNT: '20' });
process.env.MEDIA_CONTENT_MONGO_URI = process.env.MONGO_URI;
const { default: app } = await import('../services/media-service/dist/server.js');
const { connectDB } = await import('../services/media-service/dist/config/db.js');
const { default: Assets } = await import('../services/media-service/dist/models/MediaAsset.model.js');
const { default: Releases } = await import('../services/media-service/dist/models/MediaSourceRelease.model.js');
const { MediaReleaseDraft: Drafts, MediaReleaseReceipt: Receipts, MediaReleaseBudget: Budgets } = await import('../services/media-service/dist/models/MediaReleaseCapture.model.js');
const { recoverResourceReleaseCaptures, captureResourceRelease } = await import('../services/media-service/dist/services/resourceRelease.service.js');
function verifyDatabase() { assert.match(database, /^qf_media_release_[a-f\d]{32}$/); assert.equal(mongoose.connection.name, database); assert.equal(mongoose.connection.host, '127.0.0.1'); }

test('Media source releases: authenticated durable snapshots, quota, idempotency, failure recovery and retained bytes', { timeout: 45000 }, async t => {
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    if (mongoose.connection.readyState === 1) { verifyDatabase(); await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); }
    const resolved = await realpath(storageRoot); assert.equal(path.dirname(resolved), parent); assert.match(path.basename(resolved), /^qf-media-release-api-/);
    await rm(resolved, { recursive: true, force: true });
  });
  await connectDB(); verifyDatabase();
  const db = mongoose.connection.db, hello = await db.admin().command({ hello: 1 }); assert.equal(hello.setName, 'quizfocusAnalytics');
  await Promise.all([Assets.init(), Releases.init(), Drafts.init(), Receipts.init(), Budgets.init()]);
  const owner = new mongoose.Types.ObjectId(), other = new mongoose.Types.ObjectId(), suspended = new mongoose.Types.ObjectId();
  await db.collection('users').insertMany([owner, other, suspended].map(_id => ({ _id, role: 'user', isActive: true, tokenVersion: 0, isSuspended: String(_id) === String(suspended) })));
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1/media`;
  const token = actor => jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const request = async (url, { method = 'GET', body, actor = owner, key, headers = {} } = {}) => {
    const response = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(actor ? { authorization: `Bearer ${token(actor)}` } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json(), captureId: response.headers.get('x-resource-capture-id'), cache: response.headers.get('cache-control'),
      exposed: response.headers.get('access-control-expose-headers') };
  };
  const fixture = async (extra = {}) => {
    const id = randomUUID(), content = Buffer.from(`Isolated educational source ${id}`), directory = path.join(storageRoot, id);
    await mkdir(directory); const sourcePath = path.join(directory, 'source.pdf'); await writeFile(sourcePath, content);
    const digest = createHash('sha256').update(content).digest('hex');
    const asset = await Assets.create({ _id: id, ownerId: String(owner), kind: 'document', assetType: 'document', status: 'ready', sanitized: true,
      purpose: 'educational-resource', originalName: 'practice.pdf', sourceMimeType: 'application/pdf', sourceSize: content.length, fileHash: digest,
      checksumSha256: digest, sourcePath, content: { filePath: sourcePath, fileSize: content.length, mimeType: 'application/pdf' }, ...extra });
    return { asset, content, sourcePath, url: `/assets/${id}/source-releases`, input: { schemaVersion: 1, expectedUpdatedAt: asset.updatedAt.toISOString() } };
  };
  const sample = await fixture(), key = randomUUID(); let made;
  t.beforeEach(async () => { await Budgets.updateMany({}, { $set: { requestWindow: 0, requestCount: 0 } }); });
  await t.test('current account, ownership, CSRF, scope, stale version and strict request/key validation', async () => {
    const options = { method: 'POST', body: sample.input, key };
    assert.equal((await request(sample.url, { ...options, actor: null })).status, 401);
    assert.equal((await request(sample.url, { ...options, actor: other })).status, 404);
    assert.equal((await request(sample.url, { ...options, actor: suspended })).status, 401);
    assert.equal((await request(sample.url, { ...options, headers: { authorization: `Bearer ${jwt.sign({ id: String(owner), tokenVersion: 5 }, process.env.JWT_SECRET, { expiresIn: '1h' })}` } })).status, 401);
    assert.equal((await request(sample.url, { ...options, key: undefined })).status, 400);
    assert.equal((await request(sample.url, { ...options, body: { ...sample.input, sourcePath: sample.sourcePath } })).status, 400);
    assert.equal((await request(sample.url, { ...options, body: { ...sample.input, expectedUpdatedAt: '2020-01-01T00:00:00.000Z' } })).status, 409);
    assert.equal((await request(sample.url, { ...options, headers: { cookie: `accessToken=${token(owner)}` } })).status, 403);
    assert.equal((await request(sample.url, { ...options, headers: { cookie: `accessToken=${token(owner)}; csrfToken=source-csrf`, 'x-csrf-token': 'source-csrf', origin: 'https://untrusted.example' } })).status, 403);
    assert.equal((await request(sample.url, { ...options, headers: { authorization: `Bearer ${jwt.sign({ id: String(owner), scope: 'educational-upload', aud: 'quizfocus-media' }, process.env.JWT_SECRET, { expiresIn: '1h' })}` } })).status, 401);
    assert.equal(await Releases.countDocuments(), 0); assert.equal(await Drafts.countDocuments(), 0);
    const status = await request(`/assets/${sample.asset._id}/status`); assert.equal(status.body.data.asset.updatedAt, sample.input.expectedUpdatedAt);
  });
  await t.test('capture creates a safe immutable manifest; replay/new keys reuse the edition and one allocation', async () => {
    const first = await request(sample.url, { method: 'POST', body: sample.input, key });
    assert.equal(first.status, 201); assert.equal(first.cache, 'private, no-store'); made = first.body.data;
    assert.equal(first.captureId, made.captureId); assert.equal(made.state, 'ready');
    assert.ok(first.exposed.toLowerCase().includes('x-resource-capture-id'));
    assert.equal(made.release.snapshot.byteBinding, 'sealed_original');
    assert.equal(JSON.stringify(first.body).includes(storageRoot), false); assert.equal(JSON.stringify(first.body).includes('sourcePath'), false);
    for (const replayKey of [key, randomUUID()]) {
      const replay = await request(sample.url, { method: 'POST', body: sample.input, key: replayKey });
      assert.equal(replay.status, 201); assert.equal(replay.body.data.releaseId, made.releaseId);
    }
    const budget = (await request('/resource-release-storage')).body.data;
    assert.equal(budget.allocatedBytes, sample.content.length); assert.equal(budget.readyBytes, sample.content.length); assert.equal(budget.allocatedReleases, 1);
    assert.equal(await Releases.countDocuments(), 1); assert.equal(await Drafts.countDocuments(), 1);
    assert.equal((await request(`${sample.url}/${made.releaseId}`, { actor: other })).status, 404);
    assert.equal((await request(`/assets/${randomUUID()}/source-releases/${made.releaseId}`)).status, 404);
    assert.equal((await request(`/resource-release-captures/${made.captureId}`, { actor: other })).status, 404);
    assert.equal((await request(sample.url, { method: 'POST', body: { ...sample.input, expectedUpdatedAt: '2020-01-01T00:00:00.000Z' }, key })).status, 409);
  });
  await t.test('parallel keys/replica-style requests reserve one edition and fencing prevents duplicate completion', async () => {
    const item = await fixture(); const keys = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const responses = await Promise.all(keys.map(key => request(item.url, { method: 'POST', body: item.input, key })));
    assert.ok(responses.every(response => [201, 409, 429].includes(response.status)));
    const final = await request(item.url, { method: 'POST', body: item.input, key: keys[0] }); assert.equal(final.status, 201);
    assert.equal(await Releases.countDocuments({ assetId: item.asset._id }), 1); assert.equal(await Drafts.countDocuments({ assetId: item.asset._id }), 1);
    const budget = await Budgets.findById(String(owner)); assert.equal(budget.allocatedReleases, 2); assert.equal(budget.readyReleases, 2);
  });
  await t.test('ready/sanitized/purpose/type checks run before any file effect; quotas remain atomic', async () => {
    for (const change of [{ status: 'processing' }, { sanitized: false }, { purpose: 'chat-attachment' }, { kind: 'spreadsheet' }, { sourceSize: 1025 }]) {
      const item = await fixture(change), result = await request(item.url, { method: 'POST', body: item.input, key: randomUUID() });
      assert.ok([404, 409, 413].includes(result.status)); assert.equal(await Drafts.countDocuments({ assetId: item.asset._id }), 0);
    }
    const item = await fixture(); const budget = await Budgets.findById(String(owner)).lean();
    await Budgets.updateOne({ _id: String(owner) }, { $set: { allocatedBytes: 4096 } });
    assert.equal((await request(item.url, { method: 'POST', body: item.input, key: randomUUID() })).status, 429);
    assert.equal(await Drafts.countDocuments({ assetId: item.asset._id }), 0);
    await Budgets.updateOne({ _id: String(owner) }, { $set: { allocatedBytes: budget.allocatedBytes } });
    await Budgets.updateOne({ _id: String(owner) }, { $set: { allocatedReleases: 20 } });
    assert.equal((await request(item.url, { method: 'POST', body: item.input, key: randomUUID() })).status, 429);
    await Budgets.updateOne({ _id: String(owner) }, { $set: { allocatedReleases: budget.allocatedReleases } });
  });
  await t.test('file success followed by database failure recovers without the original or a second reservation', async () => {
    const item = await fixture(), operationKey = randomUUID(), save = Releases.prototype.save;
    Releases.prototype.save = async function () { throw new Error('Injected storage acknowledgement failure'); };
    let response;
    try { response = await request(item.url, { method: 'POST', body: item.input, key: operationKey }); }
    finally { Releases.prototype.save = save; }
    assert.equal(response.status, 503); assert.match(response.captureId, /^[a-f\d]{24}$/);
    const pending = await request(`/resource-release-captures/${response.captureId}`); assert.equal(pending.body.data.state, 'pending');
    assert.equal(pending.body.data.lastFailureCode, 'COMMIT_UNAVAILABLE');
    const before = await Budgets.findById(String(owner)).lean();
    await unlink(item.sourcePath); await Assets.deleteOne({ _id: item.asset._id });
    await Drafts.updateOne({ assetId: item.asset._id }, { $set: { nextAttemptAt: new Date(0) } });
    await recoverResourceReleaseCaptures();
    const recovered = await request(`/resource-release-captures/${response.captureId}`); assert.equal(recovered.body.data.state, 'ready');
    assert.equal((await request(item.url, { method: 'POST', body: item.input, key: operationKey })).status, 201);
    const after = await Budgets.findById(String(owner)).lean(); assert.equal(after.allocatedBytes, before.allocatedBytes); assert.equal(after.allocatedReleases, before.allocatedReleases);
    assert.equal(after.readyReleases, before.readyReleases + 1); assert.equal(await Releases.countDocuments({ assetId: item.asset._id }), 1);
    const file = path.join(storageRoot, '.source-releases', String(owner), recovered.body.data.release.snapshot.contentHash);
    assert.deepEqual(await readFile(file), item.content);
  });
  await t.test('simultaneous different editions cannot exceed the preservation byte allowance', async () => {
    const first = await fixture({ ownerId: String(other) }), second = await fixture({ ownerId: String(other) });
    await Budgets.updateOne({ _id: String(other) }, { $set: { allocatedBytes: 4096 - first.content.length } });
    const responses = await Promise.all([first, second].map(item => request(item.url, { method: 'POST', body: item.input, key: randomUUID(), actor: other })));
    assert.deepEqual(responses.map(response => response.status).sort(), [201, 429]);
    assert.equal(await Releases.countDocuments({ ownerId: String(other) }), 1);
    assert.equal((await Budgets.findById(String(other))).allocatedBytes, 4096);
  });
  await t.test('a lost acknowledgment after a committed finalization does not duplicate records or ready counters', async () => {
    const item = await fixture(), operationKey = randomUUID(), transaction = mongoose.connection.transaction;
    let injected = false, response;
    mongoose.connection.transaction = async function (...args) {
      const result = await transaction.apply(this, args);
      if (!injected && result?.snapshot?.assetId === item.asset._id) { injected = true; throw new Error('Injected lost commit acknowledgment'); }
      return result;
    };
    try { response = await request(item.url, { method: 'POST', body: item.input, key: operationKey }); }
    finally { mongoose.connection.transaction = transaction; }
    assert.equal(injected, true); assert.equal(response.status, 503);
    assert.equal((await request(`/resource-release-captures/${response.captureId}`)).body.data.state, 'ready');
    const before = await Budgets.findById(String(owner)).lean();
    assert.equal((await request(item.url, { method: 'POST', body: item.input, key: operationKey })).status, 201);
    const after = await Budgets.findById(String(owner)).lean();
    assert.equal(after.allocatedBytes, before.allocatedBytes); assert.equal(after.readyBytes, before.readyBytes);
    assert.equal(after.allocatedReleases, before.allocatedReleases); assert.equal(after.readyReleases, before.readyReleases);
    assert.equal(await Releases.countDocuments({ assetId: item.asset._id }), 1);
  });
  await t.test('failed source copies keep a recoverable reservation; an expired lease can be retried exactly once', async () => {
    const item = await fixture(), operationKey = randomUUID(); await writeFile(item.sourcePath, Buffer.alloc(item.content.length, 'x'));
    const failed = await request(item.url, { method: 'POST', body: item.input, key: operationKey }); assert.equal(failed.status, 409);
    const status = (await request(`/resource-release-captures/${failed.captureId}`)).body.data;
    assert.equal(status.state, 'pending'); assert.equal(await Releases.countDocuments({ assetId: item.asset._id }), 0);
    const beforeRecovery = await Drafts.findOne({ assetId: item.asset._id });
    assert.ok(beforeRecovery.nextAttemptAt > new Date());
    await recoverResourceReleaseCaptures();
    assert.equal((await Drafts.findOne({ assetId: item.asset._id })).attempts, beforeRecovery.attempts);
    await writeFile(item.sourcePath, item.content);
    await Drafts.updateOne({ assetId: item.asset._id }, { $set: { leaseToken: randomUUID(), leaseUntil: new Date(Date.now() + 60000) } });
    assert.equal((await request(item.url, { method: 'POST', body: item.input, key: operationKey })).status, 409);
    await Drafts.updateOne({ assetId: item.asset._id }, { $set: { leaseUntil: new Date(0), nextAttemptAt: new Date(0) } });
    const budget = await Budgets.findById(String(owner)).lean();
    await Budgets.updateOne({ _id: String(owner) }, { $set: { readyBytes: budget.allocatedBytes + 1 } });
    await recoverResourceReleaseCaptures();
    assert.equal(await Releases.countDocuments({ assetId: item.asset._id }), 0);
    assert.equal((await request(`/resource-release-captures/${failed.captureId}`)).body.data.state, 'pending');
    await Budgets.updateOne({ _id: String(owner) }, { $set: { readyBytes: budget.readyBytes } });
    await Drafts.updateOne({ assetId: item.asset._id }, { $set: { nextAttemptAt: new Date(0) } });
    await recoverResourceReleaseCaptures();
    assert.equal((await request(`/resource-release-captures/${failed.captureId}`)).body.data.state, 'ready');
    assert.equal(await Releases.countDocuments({ assetId: item.asset._id }), 1);
  });
  await t.test('durable owner admission limits repeated verification and cannot be bypassed with new keys', async () => {
    await Budgets.updateOne({ _id: String(owner) }, { $set: { requestWindow: Math.floor(Date.now() / 60000), requestCount: 20 } });
    for (const idempotency of [key, randomUUID()]) assert.equal((await request(sample.url, { method: 'POST', body: sample.input, key: idempotency })).status, 429);
  });
  await t.test('corrupt accounting counters fail closed before accepting another capture', async () => {
    const budget = await Budgets.findById(String(owner)).lean(), item = await fixture();
    await Budgets.collection.updateOne({ _id: String(owner) }, { $set: { readyBytes: budget.allocatedBytes + 1 } });
    assert.equal((await request('/resource-release-storage')).status, 503);
    assert.equal((await request(item.url, { method: 'POST', body: item.input, key: randomUUID() })).status, 503);
    assert.equal(await Drafts.countDocuments({ assetId: item.asset._id }), 0);
    await Budgets.collection.updateOne({ _id: String(owner) }, { $set: { readyBytes: budget.readyBytes } });
  });
  await t.test('model mutation, raw-record corruption and missing sealed bytes fail closed; history outlives the live source', async () => {
    const document = await Releases.findById(made.releaseId);
    await assert.rejects(document.deleteOne(), /immutable/); await assert.rejects(Releases.updateOne({ _id: document._id }, { $set: { hash: 'c'.repeat(64) } }), /immutable/);
    await assert.rejects(Releases.bulkWrite([{ deleteOne: { filter: { _id: document._id } } }]), /immutable/);
    await assert.rejects(Receipts.updateOne({ _id: made.captureId }, { $set: { requestHash: 'c'.repeat(64) } }), /immutable/);
    const saved = document.snapshot;
    await Releases.collection.updateOne({ _id: document._id }, { $set: { 'snapshot.filename': 'corrupt.pdf' } });
    assert.equal((await request(`${sample.url}/${made.releaseId}`)).status, 503);
    await Releases.collection.updateOne({ _id: document._id }, { $set: { snapshot: saved } });
    await Assets.deleteOne({ _id: sample.asset._id }); await unlink(sample.sourcePath);
    assert.equal((await request(`${sample.url}/${made.releaseId}`)).status, 200);
    const filename = path.join(storageRoot, '.source-releases', String(owner), made.release.snapshot.contentHash);
    await writeFile(filename, Buffer.alloc(sample.content.length, 'z'));
    assert.equal((await request(sample.url, { method: 'POST', body: sample.input, key })).status, 503);
    assert.deepEqual(await readFile(filename), Buffer.alloc(sample.content.length, 'z'));
  });
});

test('standalone Media database refuses release capture before allocating storage', { timeout: 10000 }, async t => {
  const uri = `mongodb://127.0.0.1:${standalonePort}/${database}`;
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 }); verifyDatabase();
  t.after(async () => { verifyDatabase(); await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); });
  await assert.rejects(captureResourceRelease('a'.repeat(24), randomUUID(), { schemaVersion: 1, expectedUpdatedAt: new Date().toISOString() }, randomUUID()), error => error.statusCode === 503);
  assert.equal(await Budgets.countDocuments(), 0); assert.equal(await Releases.countDocuments(), 0);
});
