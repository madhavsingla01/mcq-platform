import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
process.env.NODE_ENV = 'test'; process.env.PORT = '5013'; process.env.CLIENT_URL = 'http://localhost:5173';
process.env.JWT_SECRET = 'seller-review-local-session-key-at-least-32-bytes';
process.env.AUTH_MARKETPLACE_PROOF_KEY = 'seller-review-local-proof-key-at-least-32-bytes';
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/qf_seller_review_${randomUUID().replaceAll('-', '')}`;
process.env.SELLER_PII_KEY_ID = 'test'; process.env.SELLER_PII_KEYS = JSON.stringify({ test: randomBytes(32).toString('base64') });
process.env.SELLER_REGISTRATION_POLICY = JSON.stringify({ version: 'test-policy', agreementVersion: 'test-agreement', agreementUrl: 'https://example.com/test-agreement',
  countries: [{ country: 'IN', version: 'test-country', sellerTypes: ['INDIVIDUAL'], requiredFields: [], businessRequiredFields: [],
    identityVerificationRequired: true, taxVerificationRequired: false, paidSalesEnabled: false, currencies: [] }] });
const { app } = await import('../dist/server.js');
const { default: Applications } = await import('../dist/models/SellerApplication.model.js');
const { default: Accounts } = await import('../dist/models/SellerAccount.model.js');
const { encryptSellerFields } = await import('../dist/services/seller-pii.service.js');

test('independent review enforces authority, current evidence, encrypted feedback and recoverable activation without replaying suspension', async t => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 });
  const db = mongoose.connection.db, owner = new mongoose.Types.ObjectId(), admin = new mongoose.Types.ObjectId(), otherAdmin = new mongoose.Types.ObjectId();
  let emailVerified = true;
  const auth = http.createServer((req, res) => {
    if (req.url === '/api/v1/admin/session') { res.writeHead(403, { 'content-type': 'application/json' }); res.end(JSON.stringify({ success: false })); return; }
    const claims = jwt.verify(req.headers.authorization.replace(/^Bearer /, ''), process.env.AUTH_MARKETPLACE_PROOF_KEY,
      { issuer: 'marketplace-service', audience: 'auth-service', algorithms: ['HS256'] });
    assert.equal(claims.scope, 'read_email_verification'); assert.equal(claims.path, req.url); assert.equal(claims.method, 'GET');
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ success: true, data: { actorId: claims.sub,
      verified: emailVerified, deliveryConfigured: true, challengeId: null, expiresAt: null, resendAfter: null } }));
  });
  const server = http.createServer(app);
  await Promise.all([new Promise(resolve => auth.listen(0, '127.0.0.1', resolve)), new Promise(resolve => server.listen(0, '127.0.0.1', resolve))]);
  process.env.AUTH_SERVICE_URL = process.env.ADMIN_SERVICE_URL = `http://127.0.0.1:${auth.address().port}`;
  t.after(async () => { await Promise.all([new Promise(resolve => auth.close(resolve)), new Promise(resolve => server.close(resolve))]); await db.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([Applications.init(), Accounts.init()]);
  await db.collection('users').insertMany([{ _id: owner, role: 'user', isActive: true, tokenVersion: 0 },
    { _id: admin, role: 'admin', isActive: true, tokenVersion: 0 }, { _id: otherAdmin, role: 'admin', isActive: true, tokenVersion: 0 }]);
  async function fixture(suffix) {
    const id = new mongoose.Types.ObjectId();
    const encryptedFields = encryptSellerFields({ sellerType: 'INDIVIDUAL', country: 'IN', legalName: 'Private Legal Name', storeName: 'Store', storeSlug: `test-store-${suffix}`, contactEmail: 'private@example.com' }, String(id), String(owner));
    return Applications.create({ _id: id, userId: owner, state: 'UNDER_REVIEW', storeSlug: `test-store-${suffix}`,
      encryptedFields, currentSubmission: 1, submissions: [{ number: 1, fields: encryptedFields, policyVersion: 'test-policy', agreementVersion: 'test-agreement', agreementAcceptedAt: new Date(), submittedAt: new Date() }],
      submittedAt: new Date(), policyVersion: 'test-policy', agreementVersion: 'test-agreement', agreementAcceptedAt: new Date() });
  }
  const application = await fixture('one');
  await db.collection('sellerverifications').insertOne({ userId: owner, kind: 'identity', environment: 'test', country: 'IN', status: 'VERIFIED', observedAt: new Date(), validUntil: new Date(Date.now() + 60000) });
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace/review/seller-applications`;
  const request = async (path = '', method = 'GET', body, actor = admin) => {
    const token = jwt.sign({ id: String(actor), role: 'admin', tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const response = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await request('?state=UNDER_REVIEW', 'GET', undefined, owner)).status, 403, 'JWT role cannot override current account authority');
  const queue = await request('?state=UNDER_REVIEW'); assert.equal(queue.status, 200); assert.equal(queue.body.data.items.length, 1); assert.equal(queue.body.data.items[0].fields, undefined);
  assert.equal((await request('/' + application._id)).status, 200);
  const audit = await db.collection('marketplaceauditlogs').findOne({ action: 'seller_application_viewed' });
  assert.ok(audit); assert.equal(JSON.stringify(audit).includes('Private Legal Name'), false);
  const input = { expectedVersion: 0, decision: 'APPROVED', reason: 'Independent checks completed', missingFields: [] };
  await db.collection('users').updateOne({ _id: owner }, { $set: { role: 'admin' } });
  assert.equal((await request('/' + application._id, 'POST', input, owner)).status, 403);
  await db.collection('users').updateOne({ _id: owner }, { $set: { role: 'user' } });
  emailVerified = false; assert.equal((await request('/' + application._id, 'POST', input)).status, 422); emailVerified = true;
  const original = Accounts.findOneAndUpdate;
  let inject = true;
  Accounts.findOneAndUpdate = function (...args) { if (inject) { inject = false; throw new Error('Injected account storage outage'); } return original.apply(this, args); };
  try { assert.equal((await request('/' + application._id, 'POST', input)).status, 500); } finally { Accounts.findOneAndUpdate = original; }
  assert.equal((await Applications.findById(application._id)).state, 'APPROVED'); assert.equal(await Accounts.countDocuments(), 0);
  const replay = await request('/' + application._id, 'POST', input); assert.equal(replay.status, 200); assert.equal(replay.body.data.application.decisionReason, input.reason);
  assert.equal(await Accounts.countDocuments(), 1);
  const raw = await db.collection('sellerapplications').findOne({ _id: application._id });
  assert.equal(JSON.stringify(raw).includes(input.reason), false, 'Feedback can contain PII and must be encrypted');
  assert.equal(raw.history.filter(item => item.action === 'APPROVED').length, 1);
  await Accounts.updateOne({ userId: owner }, { $set: { state: 'SUSPENDED', reason: 'Policy review' } });
  assert.equal((await request('/' + application._id, 'POST', input)).status, 200);
  assert.equal((await Accounts.findOne({ userId: owner })).state, 'SUSPENDED');
  assert.equal((await request('/' + application._id, 'POST', input, otherAdmin)).status, 409);
  assert.equal((await request('/' + application._id, 'POST', { ...input, reason: 'Different' })).status, 409);
});
