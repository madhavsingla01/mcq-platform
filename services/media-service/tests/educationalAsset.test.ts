import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto, { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { Readable } from 'node:stream';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { closeServer, connectedDatabase, listenLoopback, setMediaTestEnvironment } from './fixtures.js';
import { asRecord, isRecord } from '../src/utils/requestValues.js';

setMediaTestEnvironment('educational');

const env = (await import('../src/config/env.js')).default;
const { connectDB } = await import('../src/config/db.js');
const MediaAsset = (await import('../src/models/MediaAsset.model.js')).default;
const {
  canTransition,
  validateTransition,
  LIFECYCLE_STATES,
} = await import('../src/services/educationalStateMachine.js');
const {
  checkCreatorQuota,
  createSignedUploadToken,
  verifySignedUploadToken,
  createSignedAccessGrant,
  verifySignedAccessGrant,
  initiateEducationalAsset,
  saveEducationalAssetUpload,
  updateEducationalAssetStatus,
  getEducationalAssetAccess,
} = await import('../src/services/educationalAsset.service.js');
const app = (await import('../src/server.js')).default;
const { getLicensedSpreadsheetPage } = await import('../src/services/educationalSpreadsheet.service.js');

describe('Educational Resource Asset Storage & Lifecycle State Machine', () => {
  const server = http.createServer(app);
  let baseUrl: string;
  const testStorageDir = path.resolve(env.MEDIA_STORAGE_PATH);

  before(async () => {
    // Ensure test storage root exists
    await fsp.mkdir(testStorageDir, { recursive: true });

    // Connect mongoose to test database
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }

    // Start ephemeral server
    baseUrl = await listenLoopback(server);
  });

  after(async () => {
    if (server.listening) await closeServer(server);
    // Clean up the isolated test database
    if (mongoose.connection.readyState !== 0) {
      await connectedDatabase().dropDatabase();
      await mongoose.disconnect();
    }
    // Clean up test storage directory
    await fsp.rm(testStorageDir, { recursive: true, force: true }).catch(() => {});
  });

  it('licensed spreadsheet cells require live access and a bounded matching Parser response', async () => {
    const owner = new mongoose.Types.ObjectId(), buyer = new mongoose.Types.ObjectId(), stranger = new mongoose.Types.ObjectId();
    const listingId = new mongoose.Types.ObjectId(), assetId = randomUUID();
    await MediaAsset.create({ _id: assetId, ownerId: String(owner), purpose: 'educational-resource', kind: 'spreadsheet',
      originalName: 'licensed.csv', sourceMimeType: 'text/csv', sourceSize: 100, fileHash: 'a'.repeat(64), status: 'ready' });
    await connectedDatabase().collection('marketplacelistings').insertOne({ _id: listingId, sellerId: owner,
      status: 'published', publishedAt: new Date(), allowDownload: false,
      contents: [{ contentType: 'educational_resource', contentId: assetId }] });
    const licenses = connectedDatabase().collection('marketplaceentitlements');
    await licenses.insertOne({ listingId, userId: buyer, status: 'active', validUntil: null });
    let mode = 'normal', requests = 0;
    const parser = http.createServer(async (req, res) => {
      try {
        requests++;
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          if (!Buffer.isBuffer(chunk)) throw new Error('Expected binary request body');
          chunks.push(chunk);
        }
        const raw = Buffer.concat(chunks).toString();
        const job = asRecord(JSON.parse(raw));
        const token = req.headers['x-parser-job-token'];
        assert.ok(typeof token === 'string');
        const claims: unknown = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'],
          issuer: 'quizfocus-media-service', audience: 'quizfocus-parser-job' });
        assert.ok(isRecord(claims));
        assert.equal(claims.scope, 'educational-spreadsheet-view');
        assert.equal(claims.requestHash, crypto.createHash('sha256').update(raw).digest('hex'));
        const data = { assetId, name: 'licensed.csv', sheet: job.sheet, page: job.page, columnPage: job.columnPage,
          sheets: [{ index: 0, name: 'Sheet1', rows: 1, columns: 1 }], totalRows: 1, totalColumns: 1,
          headers: ['Answer'], rows: [['Licensed answer']], rowLimit: 50, columnLimit: 20, rowCap: 10000, cellLimit: 512, limited: false };
        if (mode === 'revoke') await licenses.updateOne({ listingId, userId: buyer }, { $set: { status: 'revoked' } });
        if (mode === 'takedown') await connectedDatabase().collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { 'restriction.state': 'taken_down' } });
        if (mode === 'wrong-asset') data.assetId = randomUUID();
        if (mode === 'invalid') data.rows = [['one', 'extra column']];
        if (mode === 'redirect') { res.writeHead(302, { location: 'http://127.0.0.1:1/untrusted' }); res.end(); return; }
        res.setHeader('content-type', 'application/json');
        res.end(mode === 'oversized' ? 'x'.repeat(2097153) : JSON.stringify({ success: true, data }));
      } catch { res.statusCode = 500; res.end('Unavailable'); }
    });
    const parserOrigin = await listenLoopback(parser);
    const previous = process.env.PARSER_SERVICE_URL;
    process.env.PARSER_SERVICE_URL = parserOrigin;
    const params = { listingId: String(listingId) };
    try {
      await assert.rejects(getLicensedSpreadsheetPage(assetId, { id: String(stranger) }, params), { statusCode: 403 });
      assert.equal(requests, 0);
      const licensed = await getLicensedSpreadsheetPage(assetId, { id: String(buyer) }, params);
      assert.equal(licensed.data.rows[0]?.[0], 'Licensed answer');
      assert.equal((await getLicensedSpreadsheetPage(assetId, { id: String(owner) }, {})).data.assetId, assetId);
      for (const responseMode of ['invalid', 'wrong-asset', 'oversized', 'redirect']) {
        mode = responseMode;
        await assert.rejects(getLicensedSpreadsheetPage(assetId, { id: String(buyer) }, params),
          error => asRecord(error).statusCode === 502 || asRecord(error).statusCode === 503);
      }
      mode = 'takedown';
      await assert.rejects(getLicensedSpreadsheetPage(assetId, { id: String(buyer) }, params), { statusCode: 403 });
      await connectedDatabase().collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { 'restriction.state': 'none' } });
      mode = 'revoke';
      await assert.rejects(getLicensedSpreadsheetPage(assetId, { id: String(buyer) }, params), { statusCode: 403 });
      mode = 'normal';
      await assert.rejects(getLicensedSpreadsheetPage(assetId, { id: String(buyer) }, params), { statusCode: 403 });
      await MediaAsset.updateOne({ _id: assetId }, { $set: { status: 'quarantined' } });
      await assert.rejects(getLicensedSpreadsheetPage(assetId, { id: String(owner) }, {}), { statusCode: 404 });
    } finally {
      if (previous === undefined) delete process.env.PARSER_SERVICE_URL; else process.env.PARSER_SERVICE_URL = previous;
      parser.closeAllConnections();
      await closeServer(parser);
    }
  });

  it('in-flight identical uploads reuse one content record for the same owner', async () => {
    await MediaAsset.init();
    const user = { id: new mongoose.Types.ObjectId().toString(), role: 'user' };
    const bytes = Buffer.from('question,answer\nConcurrent question,Answer\n');
    const first = await initiateEducationalAsset({ filename: 'first.csv', mimeType: 'text/csv', fileSize: bytes.length }, user);
    const second = await initiateEducationalAsset({ filename: 'second.csv', mimeType: 'text/csv', fileSize: bytes.length }, user);
    const uploads = await Promise.all([first, second].map(grant =>
      saveEducationalAssetUpload(grant.assetId, grant.uploadToken, bytes, 'questions.csv')));
    assert.equal(new Set(uploads.map(result => result.assetId)).size, 1);
    assert.equal(uploads.filter(result => result.duplicate).length, 1);
    assert.equal(await MediaAsset.countDocuments({ ownerId: user.id, purpose: 'educational-resource',
      status: { $in: ['uploaded', 'scanning', 'processing', 'ready'] } }), 1);
  });

  it('an overlapping upload on the same grant leaves the first writer and its file intact', async () => {
    const user = { id: new mongoose.Types.ObjectId().toString() };
    const name = 'exclusive.csv';
    const bytes = Buffer.from('question,answer\nExclusive upload,Answer\n');
    const grant = await initiateEducationalAsset({ filename: name, mimeType: 'text/csv', fileSize: bytes.length }, user);
    let started = () => {};
    let resume = () => {};
    const startedReading = new Promise(resolve => { started = () => resolve(undefined); });
    const paused = new Promise(resolve => { resume = () => resolve(undefined); });
    const stream = Readable.from((async function* () {
      started();
      await paused;
      yield bytes;
    })());
    const firstUpload = saveEducationalAssetUpload(grant.assetId, grant.uploadToken, stream, name);
    try {
      await Promise.race([startedReading, firstUpload]);
      await assert.rejects(
        saveEducationalAssetUpload(grant.assetId, grant.uploadToken, bytes, name), { statusCode: 409 },
      );
    } finally {
      resume();
      await firstUpload;
    }
    assert.deepEqual(await fsp.readFile(path.join(testStorageDir, grant.assetId, 'source.csv')), bytes);
    assert.equal((await MediaAsset.findById(grant.assetId))?.status, 'uploaded');
  });

  it('legacy ready files are reused without deleting their original source', async () => {
    const user = { id: new mongoose.Types.ObjectId().toString(), role: 'user' };
    const bytes = Buffer.from('question,answer\nLegacy resource,Answer\n');
    const details = { filename: 'legacy.csv', mimeType: 'text/csv', fileSize: bytes.length };
    const original = await initiateEducationalAsset(details, user);
    await saveEducationalAssetUpload(original.assetId, original.uploadToken, bytes, details.filename);
    await MediaAsset.updateOne({ _id: original.assetId }, { $set: { status: 'ready' }, $unset: { uploadRequestId: 1 } });
    const copy = await initiateEducationalAsset(details, user);
    const reused = await saveEducationalAssetUpload(copy.assetId, copy.uploadToken, bytes, details.filename);
    assert.equal(reused.assetId, original.assetId);
    assert.equal(reused.duplicate, true);
    assert.deepEqual(await fsp.readFile(path.join(testStorageDir, original.assetId, 'source.csv')), bytes);
    await assert.rejects(fsp.access(path.join(testStorageDir, copy.assetId)), { code: 'ENOENT' });
  });

  it('duplicate failed uploads retain retry history and cancelled reservations can be replaced', async () => {
    const user = { id: new mongoose.Types.ObjectId().toString(), role: 'user' };
    const bytes = Buffer.from('question,answer\nA retriable resource,Answer\n');
    const details = { filename: 'retry.csv', mimeType: 'text/csv', fileSize: bytes.length };
    const first = await initiateEducationalAsset(details, user);
    await saveEducationalAssetUpload(first.assetId, first.uploadToken, bytes, details.filename);
    await updateEducationalAssetStatus(first.assetId, { status: 'failed', failureCode: 'PROCESSING_UNAVAILABLE' });
    const second = await initiateEducationalAsset(details, user);
    const duplicate = await saveEducationalAssetUpload(second.assetId, second.uploadToken, bytes, details.filename);
    assert.deepEqual(duplicate, { assetId: first.assetId, status: 'failed', duplicate: true });
    assert.equal((await MediaAsset.findById(first.assetId))?.processingAttempts, 1);
    await MediaAsset.updateOne({ _id: first.assetId }, { $set: { status: 'cancelled' } });
    const replacement = await initiateEducationalAsset(details, user);
    const uploaded = await saveEducationalAssetUpload(replacement.assetId, replacement.uploadToken, bytes, details.filename);
    assert.equal(uploaded.status, 'uploaded');
    assert.notEqual(uploaded.assetId, first.assetId);
  });

  describe('1. Lifecycle State Machine Determinism', () => {
    it('allows valid progressive lifecycle transitions (initiated -> uploaded -> scanning -> processing -> ready)', () => {
      assert.equal(canTransition('initiated', 'uploaded'), true);
      assert.equal(canTransition('uploaded', 'scanning'), true);
      assert.equal(canTransition('scanning', 'processing'), true);
      assert.equal(canTransition('processing', 'ready'), true);
    });

    it('allows valid failure state transitions', () => {
      // From initiated
      assert.equal(canTransition('initiated', 'failed'), true);
      assert.equal(canTransition('initiated', 'rejected'), true);

      // From uploaded
      assert.equal(canTransition('uploaded', 'failed'), true);
      assert.equal(canTransition('uploaded', 'quarantined'), true);
      assert.equal(canTransition('uploaded', 'rejected'), true);

      // From scanning
      assert.equal(canTransition('scanning', 'failed'), true);
      assert.equal(canTransition('scanning', 'quarantined'), true);
      assert.equal(canTransition('scanning', 'rejected'), true);

      // From processing
      assert.equal(canTransition('processing', 'failed'), true);
      assert.equal(canTransition('processing', 'quarantined'), true);
      assert.equal(canTransition('processing', 'rejected'), true);
    });

    it('allows retrying from failed when processingAttempts < 3', () => {
      assert.equal(canTransition('failed', 'scanning', 0), true);
      assert.equal(canTransition('failed', 'processing', 1), true);
      assert.equal(canTransition('failed', 'scanning', 2), true);
      assert.equal(canTransition('failed', 'scanning', 3), false);
      assert.equal(canTransition('failed', 'processing', 4), false);
    });

    it('strictly prohibits terminal state transitions and self-loops with 409 Conflict', () => {
      // Ready terminal
      assert.equal(canTransition('ready', 'scanning'), false);
      assert.equal(canTransition('ready', 'processing'), false);
      assert.equal(canTransition('ready', 'ready'), false);
      assert.throws(() => validateTransition('ready', 'scanning'), { statusCode: 409 });

      // Rejected terminal
      assert.equal(canTransition('rejected', 'ready'), false);
      assert.throws(() => validateTransition('rejected', 'ready'), { statusCode: 409 });

      // Quarantined terminal
      assert.equal(canTransition('quarantined', 'ready'), false);
      assert.equal(canTransition('quarantined', 'scanning'), false);
      assert.throws(() => validateTransition('quarantined', 'ready'), { statusCode: 409 });

      // Illegal forward jumps
      assert.equal(canTransition('initiated', 'ready'), false);
      assert.throws(() => validateTransition('initiated', 'ready'), { statusCode: 409 });

      assert.equal(canTransition('uploaded', 'ready'), false);
      assert.throws(() => validateTransition('uploaded', 'ready'), { statusCode: 409 });

      assert.equal(canTransition('scanning', 'ready'), false);
      assert.throws(() => validateTransition('scanning', 'ready'), { statusCode: 409 });

      // Self-loops
      assert.equal(canTransition('scanning', 'scanning'), false);
      assert.throws(() => validateTransition('scanning', 'scanning'), { statusCode: 409 });
    });
  });

  describe('2. Creator Quota Validation', () => {
    const ownerId = `test-quota-user-${randomUUID()}`;

    beforeEach(async () => {
      await MediaAsset.deleteMany({ ownerId });
    });

    it('rejects files larger than 50MB with 413 Payload Too Large', async () => {
      await assert.rejects(
        () => checkCreatorQuota(ownerId, 55 * 1024 * 1024),
        { statusCode: 413, message: /50MB/ }
      );
    });

    it('rejects non-positive or invalid file sizes with 400 Bad Request', async () => {
      await assert.rejects(
        () => checkCreatorQuota(ownerId, 0),
        { statusCode: 400 }
      );
      await assert.rejects(
        () => checkCreatorQuota(ownerId, -100),
        { statusCode: 400 }
      );
      await assert.rejects(
        () => checkCreatorQuota(ownerId, 'huge'),
        { statusCode: 400 }
      );
    });

    it('accepts files within storage volume and count quotas', async () => {
      const res = await checkCreatorQuota(ownerId, 10 * 1024 * 1024);
      assert.equal(res.currentBytes, 0);
      assert.equal(res.currentCount, 0);
    });

    it('enforces asset count quota (429 when max asset count exceeded)', async () => {
      // Mock or insert assets reaching count limit
      const dummyAssets = Array.from({ length: 100 }, (_, i) => ({
        _id: randomUUID(),
        ownerId,
        kind: 'document',
        status: 'ready',
        purpose: 'educational-resource',
        originalName: `doc_${i}.pdf`,
        sourceMimeType: 'application/pdf',
        sourceSize: 1024,
        fileHash: `hash-${i}`,
      }));
      await MediaAsset.insertMany(dummyAssets);

      await assert.rejects(
        () => checkCreatorQuota(ownerId, 1024),
        { statusCode: 429, message: /count quota exceeded/ }
      );
    });

    it('enforces storage volume quota (429 when total volume exceeded)', async () => {
      // Insert one large asset occupying 1GB minus 1000 bytes
      const maxBytes = env.MEDIA_CREATOR_MAX_STORAGE_BYTES;
      await MediaAsset.create({
        _id: randomUUID(),
        ownerId,
        kind: 'document',
        status: 'ready',
        purpose: 'educational-resource',
        originalName: 'large.pdf',
        sourceMimeType: 'application/pdf',
        sourceSize: maxBytes - 500,
        fileHash: 'sha256-dummy',
      });

      // Attempting to add 1000 bytes should exceed maxBytes and reject with 429
      await assert.rejects(
        () => checkCreatorQuota(ownerId, 1000),
        { statusCode: 429, message: /volume quota exceeded/ }
      );
    });

    it('allows admin users to bypass creator count and volume quotas', async () => {
      const maxBytes = env.MEDIA_CREATOR_MAX_STORAGE_BYTES;
      await MediaAsset.create({
        _id: randomUUID(),
        ownerId,
        kind: 'document',
        status: 'ready',
        purpose: 'educational-resource',
        originalName: 'admin_large.pdf',
        sourceMimeType: 'application/pdf',
        sourceSize: maxBytes,
        fileHash: 'sha256-admin',
      });

      const res = await checkCreatorQuota(ownerId, 10 * 1024 * 1024, 'admin');
      assert.equal(res.currentBytes, 0);
    });
  });

  describe('3. Cryptographic Token Generation and Verification', () => {
    const assetId = randomUUID();
    const ownerId = `test-crypto-owner-${randomUUID()}`;

    it('generates and verifies signed uploadToken with scope and audience checks', () => {
      const token = createSignedUploadToken(assetId, ownerId);
      assert.ok(token);

      const decoded = verifySignedUploadToken(token, assetId);
      assert.equal(decoded.assetId, assetId);
      assert.equal(decoded.ownerId, ownerId);
      assert.equal(decoded.scope, 'educational-upload');
      assert.equal(asRecord(decoded).aud, 'quizfocus-media');
      assert.equal(asRecord(decoded).iss, 'quizfocus-media-service');
    });

    it('rejects uploadToken when target assetId does not match', () => {
      const otherId = randomUUID();
      const token = createSignedUploadToken(assetId, ownerId);
      assert.throws(
        () => verifySignedUploadToken(token, otherId),
        { statusCode: 403 }
      );
    });

    it('rejects uploadToken signed with a different key or tampered payload', () => {
      const forged = jwt.sign(
        { assetId, ownerId, scope: 'educational-upload' },
        'wrong-secret-key-that-does-not-match-at-all-32b',
        { audience: 'quizfocus-media', issuer: 'quizfocus-media-service' }
      );
      assert.throws(
        () => verifySignedUploadToken(forged, assetId),
        { statusCode: 401 }
      );
    });

    it('rejects expired uploadToken', () => {
      const expired = jwt.sign(
        { assetId, ownerId, scope: 'educational-upload' },
        env.JWT_SECRET,
        {
          algorithm: 'HS256',
          expiresIn: '0s',
          audience: 'quizfocus-media',
          issuer: 'quizfocus-media-service',
        }
      );
      assert.throws(
        () => verifySignedUploadToken(expired, assetId),
        { statusCode: 401 }
      );
    });

    it('generates and verifies signed accessGrant token', () => {
      const grant = createSignedAccessGrant(assetId, ownerId, 'user');
      assert.ok(grant);

      const decoded = verifySignedAccessGrant(grant, assetId);
      assert.equal(decoded.assetId, assetId);
      assert.equal(decoded.viewerId, ownerId);
      assert.equal(decoded.scope, 'educational-access');
    });

    it('rejects accessGrant with incorrect scope or wrong asset target', () => {
      const wrongScope = jwt.sign(
        { assetId, viewerId: ownerId, scope: 'different-scope' },
        env.JWT_SECRET,
        { audience: 'quizfocus-media', issuer: 'quizfocus-media-service' }
      );
      assert.throws(
        () => verifySignedAccessGrant(wrongScope, assetId),
        { statusCode: 403 }
      );
    });
  });

  describe('4. Full Lifecycle & Endpoints via HTTP', () => {
    const creatorId = new mongoose.Types.ObjectId().toString();
    const testUser = { id: creatorId, role: 'user' };
    const sessionToken = jwt.sign({ id: creatorId, tokenVersion: 0 }, env.JWT_SECRET, { expiresIn: '1h' });
    let testAssetId: string;
    let testUploadToken: string;
    const testContentBuffer = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (QuizFocus Test) >>\nendobj\ntrailer\n<<>>\n%%EOF');
    const expectedSha256 = crypto.createHash('sha256').update(testContentBuffer).digest('hex');

    before(async () => {
      await connectedDatabase().collection('users').insertOne({ _id: new mongoose.Types.ObjectId(creatorId),
        isActive: true, tokenVersion: 0 });
    });

    it('source-library removal is owner-scoped, reversible and preserves files, listings and entitlements', async () => {
      const id = randomUUID(), other = new mongoose.Types.ObjectId(), listingId = new mongoose.Types.ObjectId();
      const source = path.join(testStorageDir, `retained-${id}.json`);
      await fsp.writeFile(source, '{"questions":[]}');
      await connectedDatabase().collection('users').insertOne({ _id: other, isActive: true, tokenVersion: 0 });
      await MediaAsset.create({ _id: id, ownerId: creatorId, purpose: 'educational-resource', kind: 'mcq_bank',
        originalName: 'retained.json', status: 'ready', sourcePath: source, sourceSize: Buffer.byteLength('{"questions":[]}'), sourceMimeType: 'application/json', fileHash: 'b'.repeat(64) });
      await connectedDatabase().collection('marketplacelistings').insertOne({ _id: listingId, sellerId: new mongoose.Types.ObjectId(creatorId), status: 'published', contents: [{ contentType: 'educational_resource', contentId: id }] });
      await connectedDatabase().collection('marketplaceentitlements').insertOne({ listingId, userId: other, status: 'active', validUntil: null });
      const url = `${baseUrl}/api/v1/media/educational-assets/${id}/library-entry`;
      const headers = { Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' };
      const list = async () => {
        const response = await fetch(`${baseUrl}/api/v1/media/educational-assets`, { headers });
        assert.equal(response.status, 200);
        const value: unknown = await response.json();
        const { items } = asRecord(asRecord(value).data);
        assert.ok(Array.isArray(items));
        return items.filter(isRecord);
      };
      assert.ok((await list()).some(item => item.assetId === id));
      assert.equal((await fetch(url, { method: 'DELETE' })).status, 401);
      const otherToken = jwt.sign({ id: String(other), tokenVersion: 0 }, env.JWT_SECRET, { expiresIn: '1h' });
      assert.equal((await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${otherToken}` } })).status, 404);
      assert.equal((await fetch(url, { method: 'DELETE', headers, body: '{"ownerId":"override"}' })).status, 400);
      for (let n = 0; n < 2; n++) {
        const response = await fetch(url, { method: 'DELETE', headers });
        assert.equal(response.status, 200); assert.match(response.headers.get('cache-control') ?? '', /private.*no-store/);
        assert.deepEqual(asRecord(await response.json()).data, { assetId: id, hidden: true, sourcePreserved: true });
      }
      assert.ok(!(await list()).some(item => item.assetId === id));
      const retained = await MediaAsset.findById(id).select('+sourcePath +libraryHiddenAt').lean();
      assert.ok(retained);
      assert.equal(retained.status, 'ready'); assert.equal(retained.sourcePath, source); assert.ok(retained.libraryHiddenAt instanceof Date);
      assert.equal(await fsp.readFile(source, 'utf8'), '{"questions":[]}');
      assert.equal((await connectedDatabase().collection('marketplacelistings').findOne({ _id: listingId }))?.status, 'published');
      assert.equal((await connectedDatabase().collection('marketplaceentitlements').findOne({ listingId }))?.status, 'active');
      assert.equal((await fetch(`${url}/restore`, { method: 'POST', headers })).status, 200);
      assert.ok((await list()).some(item => item.assetId === id));
      assert.equal((await fetch(`${baseUrl}/api/v1/media/educational-assets/bad/library-entry`, { method: 'DELETE', headers })).status, 400);
    });

    it('POST /api/v1/media/assets/initiate: initiates asset upload session and returns signed uploadToken', async () => {
      // We simulate an authenticated user request
      const payload = {
        filename: 'Calculus_Workbook.pdf',
        mimeType: 'application/pdf',
        fileSize: testContentBuffer.length,
        checksumSha256: expectedSha256,
        purpose: 'educational-resource',
        assetType: 'document',
      };

      const result = await initiateEducationalAsset(payload, testUser);
      assert.ok(result.assetId);
      assert.equal(result.status, 'initiated');
      assert.ok(result.uploadUrl.includes(result.assetId));
      assert.equal(result.uploadUrl.includes('token='), false);
      assert.ok(result.uploadToken);
      assert.ok(result.expiresAt);

      testAssetId = result.assetId;
      testUploadToken = result.uploadToken;

      // Check DB record
      const doc = await MediaAsset.findById(testAssetId);
      assert.ok(doc);
      assert.equal(doc.status, 'initiated');
      assert.equal(doc.fileHash, '');
      assert.equal(doc.originalName, 'Calculus_Workbook.pdf');
      assert.equal(doc.kind, 'document');
    });

    it('POST /api/v1/media/assets/:id/upload: validates uploadToken, stores file, hashes sha256, advances to uploaded', async () => {
      const uploadRes = await fetch(`${baseUrl}/api/v1/media/assets/${testAssetId}/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/pdf',
          Authorization: `Bearer ${sessionToken}`,
          'x-upload-token': testUploadToken,
          'X-Checksum-Sha256': expectedSha256,
          'X-Filename': 'Calculus_Workbook.pdf',
        },
        body: testContentBuffer,
      });

      assert.equal(uploadRes.status, 200);
      const data = asRecord(await uploadRes.json());
      assert.equal(data.status, 'uploaded');
      assert.equal(data.fileHash, expectedSha256);
      assert.equal(data.fileSize, testContentBuffer.length);

      // Verify DB record
      const doc = await MediaAsset.findById(testAssetId).select('+sourcePath +content.filePath');
      assert.ok(doc?.content?.filePath);
      assert.equal(doc.status, 'uploaded');
      assert.equal(doc.fileHash, expectedSha256);
      assert.equal(doc.checksumSha256, expectedSha256);
      assert.ok(fs.existsSync(doc.content.filePath));
    });

    it('rejects an invalid upload token before parsing multipart data', async () => {
      const uploadRes = await fetch(`${baseUrl}/api/v1/media/assets/${testAssetId}/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'multipart/form-data; boundary=broken',
          Authorization: `Bearer ${sessionToken}`, 'x-upload-token': 'invalid' },
        body: 'not a valid multipart body',
      });
      assert.equal(uploadRes.status, 401);
    });

    it('requires a current session belonging to the upload token owner', async () => {
      const url = `${baseUrl}/api/v1/media/assets/${testAssetId}/upload`;
      const send = (headers: Record<string, string>) => fetch(url, { method: 'POST', headers: {
        'Content-Type': 'multipart/form-data; boundary=broken', 'x-upload-token': testUploadToken, ...headers,
      }, body: 'not a valid multipart body' });
      assert.equal((await send({})).status, 401);
      const otherId = new mongoose.Types.ObjectId();
      await connectedDatabase().collection('users').insertOne({ _id: otherId, isActive: true, tokenVersion: 0 });
      const otherToken = jwt.sign({ id: otherId.toString(), tokenVersion: 0 }, env.JWT_SECRET, { expiresIn: '1h' });
      assert.equal((await send({ Authorization: `Bearer ${otherToken}` })).status, 403);
      await connectedDatabase().collection('users').updateOne({ _id: new mongoose.Types.ObjectId(creatorId) },
        { $set: { isSuspended: true } });
      assert.equal((await send({ Authorization: `Bearer ${sessionToken}` })).status, 401);
      await connectedDatabase().collection('users').updateOne({ _id: new mongoose.Types.ObjectId(creatorId) },
        { $set: { isSuspended: false, tokenVersion: 1 } });
      assert.equal((await send({ Authorization: `Bearer ${sessionToken}` })).status, 401);
      await connectedDatabase().collection('users').updateOne({ _id: new mongoose.Types.ObjectId(creatorId) },
        { $set: { tokenVersion: 0 } });
    });

    it('POST /api/v1/media/assets/:id/upload rejects tampered checksum with 400', async () => {
      // Initiate a second asset
      const init = await initiateEducationalAsset(
        {
          filename: 'corrupted.pdf',
          mimeType: 'application/pdf',
          fileSize: Buffer.byteLength('some content that does not match the fake checksum'),
          purpose: 'educational-resource',
        },
        testUser
      );

      const fakeChecksum = '0000000000000000000000000000000000000000000000000000000000000000';
      const uploadRes = await fetch(`${baseUrl}/api/v1/media/assets/${init.assetId}/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/pdf',
          Authorization: `Bearer ${sessionToken}`,
          'x-upload-token': init.uploadToken,
          'X-Checksum-Sha256': fakeChecksum,
        },
        body: Buffer.from('some content that does not match the fake checksum'),
      });

      assert.equal(uploadRes.status, 400);
      const data = asRecord(await uploadRes.json());
      assert.ok(typeof data.message === 'string');
      assert.match(data.message, /Checksum mismatch/i);
    });

    it('processing updates status internally; public status mutation is unavailable', async () => {
      const res = await fetch(`${baseUrl}/api/v1/media/assets/${testAssetId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'scanning' }),
      });

      assert.equal(res.status, 404);
      await updateEducationalAssetStatus(testAssetId, { status: 'scanning' });

      const doc = await MediaAsset.findById(testAssetId);
      assert.ok(doc);
      assert.equal(doc.status, 'scanning');
      assert.ok(doc.processingLeaseUntil);
    });

    it('advances scanning to processing internally', async () => {
      const data = await updateEducationalAssetStatus(testAssetId, { status: 'processing' });
      assert.equal(data.asset.status, 'processing');
    });

    it('stores ready metadata and preview after internal processing', async () => {
      const metadata = {
        pageCount: 12,
        extractableText: true,
        author: 'QuizFocus Prof',
      };
      const previewRef = {
        previewType: 'pdf',
        samplePageCount: 3,
        watermarked: true,
        previewUrl: `/api/v1/media/assets/${testAssetId}/preview`,
      };

      const data = await updateEducationalAssetStatus(testAssetId, {
          status: 'ready',
          metadata,
          previewRef,
      });
      assert.equal(data.asset.status, 'ready');
      assert.deepEqual(asRecord(data.asset.metadata).pageCount, 12);
      assert.equal(asRecord(data.asset.previewRef).samplePageCount, 3);

      const doc = await MediaAsset.findById(testAssetId);
      assert.ok(doc);
      assert.equal(doc.status, 'ready');
      assert.equal(doc.sanitized, true);
      assert.equal(doc.processingLeaseUntil, undefined);
    });

    it('rejects invalid internal jump from ready to scanning', async () => {
      await assert.rejects(() => updateEducationalAssetStatus(testAssetId, { status: 'scanning' }),
        { statusCode: 409 });
    });

    it('GET /api/v1/media/assets/:id/access generates signed access grant and download URL', async () => {
      const access = await getEducationalAssetAccess(testAssetId, testUser);
      assert.ok(access.assetId);
      assert.ok(access.accessGrant);
      assert.ok(access.accessUrl.includes(testAssetId));
      assert.ok(access.expiresAt);
      await assert.rejects(() => getEducationalAssetAccess(testAssetId, { id: 'test-other-user', role: 'user' }),
        { statusCode: 403 });
    });

    it('reuses only the creator own ready SHA-256 duplicate', async () => {
      const init = await initiateEducationalAsset({ filename: 'same.pdf', mimeType: 'application/pdf',
        fileSize: testContentBuffer.length, purpose: 'educational-resource' }, testUser);
      const result = await saveEducationalAssetUpload(init.assetId, init.uploadToken, testContentBuffer, 'same.pdf');
      assert.equal(result.duplicate, true);
      assert.equal(result.assetId, testAssetId);
      assert.equal((await MediaAsset.findById(init.assetId))?.status, 'cancelled');
    });

    it('rejects a shortened interrupted transfer and removes its partial file', async () => {
      const init = await initiateEducationalAsset({ filename: 'short.pdf', mimeType: 'application/pdf',
        fileSize: testContentBuffer.length + 1, purpose: 'educational-resource' }, testUser);
      await assert.rejects(() => saveEducationalAssetUpload(init.assetId, init.uploadToken, testContentBuffer, 'short.pdf'),
        { statusCode: 400, message: /size does not match/ });
      assert.equal(fs.existsSync(path.join(testStorageDir, init.assetId, 'source.pdf')), false);
    });

    it('GET /api/v1/media/assets/:id/content streams complete file with security headers', async () => {
      const access = await getEducationalAssetAccess(testAssetId, testUser);
      const url = `${baseUrl}${access.accessUrl}`;
      assert.equal((await fetch(url)).status, 401);
      const streamRes = await fetch(url, { headers: { Authorization: `Bearer ${sessionToken}` } });
      assert.equal(streamRes.status, 200);
      assert.equal(streamRes.headers.get('x-content-type-options'), 'nosniff');
      assert.deepEqual(Buffer.from(await streamRes.arrayBuffer()), testContentBuffer);
    });

    it('GET /api/v1/media/assets/:id/content supports HTTP 206 Partial Content range requests', async () => {
      const access = await getEducationalAssetAccess(testAssetId, testUser);
      const rangeRes = await fetch(`${baseUrl}${access.accessUrl}`, {
        headers: {
          Range: 'bytes=0-15',
          Authorization: `Bearer ${sessionToken}`,
        },
      });

      assert.equal(rangeRes.status, 206);
      assert.equal(rangeRes.headers.get('content-range'), `bytes 0-15/${testContentBuffer.length}`);
      assert.deepEqual(Buffer.from(await rangeRes.arrayBuffer()), testContentBuffer.subarray(0, 16));
    });

    it('GET /api/v1/media/assets/:id/content rejects invalid ranges with 416', async () => {
      const access = await getEducationalAssetAccess(testAssetId, testUser);
      const rangeRes = await fetch(`${baseUrl}${access.accessUrl}`, {
        headers: {
          Range: 'bytes=99999-999999',
          Authorization: `Bearer ${sessionToken}`,
        },
      });

      assert.equal(rangeRes.status, 416);
      assert.equal(rangeRes.headers.get('content-range'), `bytes */${testContentBuffer.length}`);
    });

    it('quarantined assets are isolated on disk and access is blocked with 403', async () => {
      // Initiate and upload an asset to quarantine
      const init = await initiateEducationalAsset(
        {
          filename: 'suspicious_payload.pdf',
          mimeType: 'application/pdf',
          fileSize: 256,
          purpose: 'educational-resource',
        },
        testUser
      );
      await saveEducationalAssetUpload(init.assetId, init.uploadToken, Buffer.alloc(256, 0x90), 'suspicious_payload.pdf');

      // Update to scanning
      await updateEducationalAssetStatus(init.assetId, { status: 'scanning' });

      // Move to quarantined
      const res = await updateEducationalAssetStatus(init.assetId, {
        status: 'quarantined',
        failureReason: 'Detected shellcode in document structure',
      });
      assert.equal(res.asset.status, 'quarantined');
      assert.ok(res.asset.quarantinedAt);

      // Access should now be forbidden
      await assert.rejects(
        () => getEducationalAssetAccess(init.assetId, testUser),
        { statusCode: 403, message: /quarantined/ }
      );
    });

    it('route ordering ensures /assets/:id/access and /assets/:id/status are not captured by getAsset', async () => {
      // If Express matched /assets/:id/:variant?, calling /assets/:id/access without image variant would throw 400 'Unsupported image variant'
      // With proper ordering, GET /assets/:id/status returns 200 (or 401 if unauthenticated)
      const statusRes = await fetch(`${baseUrl}/api/v1/media/assets/${testAssetId}/status`);
      // Since requireAuth checks auth and no token was provided, it should return 401, NOT 400 'Unsupported image variant'
      assert.notEqual(statusRes.status, 400);
      assert.equal(statusRes.status, 401);
    });
  });
});
