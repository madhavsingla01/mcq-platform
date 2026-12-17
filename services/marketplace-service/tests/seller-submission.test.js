import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
process.env.NODE_ENV = 'test'; process.env.PORT = '5013'; process.env.CLIENT_URL = 'http://localhost:5173';
process.env.JWT_SECRET = 'seller-submission-test-session-key-at-least-32-bytes';
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/qf_seller_submission_${randomUUID().replaceAll('-', '')}`;
process.env.SELLER_PII_KEY_ID = 'test'; process.env.SELLER_PII_KEYS = JSON.stringify({ test: randomBytes(32).toString('base64') });
process.env.SELLER_REGISTRATION_POLICY = JSON.stringify({ version: 'test-policy', agreementVersion: 'test-agreement',
  agreementUrl: 'https://example.com/test-agreement', countries: [{ country: 'IN', version: 'test-country', sellerTypes: ['INDIVIDUAL'],
    requiredFields: [], businessRequiredFields: [], identityVerificationRequired: true, taxVerificationRequired: true,
    paidSalesEnabled: false, currencies: [] }] });
const { app } = await import('../dist/server.js');
const { default: Applications } = await import('../dist/models/SellerApplication.model.js');

test('submission requires delegated email proof, current session, country evidence and agreement; concurrent submission freezes one snapshot', async t => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 });
  const db = mongoose.connection.db, owner = new mongoose.Types.ObjectId(), sid = randomUUID();
  let emailVerified = false, mismatchedActor = false;
  const auth = http.createServer((req, res) => {
    const actor = jwt.verify(req.headers.authorization.replace(/^Bearer /, ''), process.env.JWT_SECRET);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: { actorId: mismatchedActor ? String(new mongoose.Types.ObjectId()) : actor.id,
      verified: emailVerified, deliveryConfigured: true, challengeId: null, expiresAt: null, resendAfter: null } }));
  });
  const server = http.createServer(app);
  await Promise.all([new Promise(resolve => auth.listen(0, '127.0.0.1', resolve)), new Promise(resolve => server.listen(0, '127.0.0.1', resolve))]);
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${auth.address().port}`;
  t.after(async () => { await Promise.all([new Promise(resolve => auth.close(resolve)), new Promise(resolve => server.close(resolve))]); await db.dropDatabase(); await mongoose.disconnect(); });
  await Applications.init();
  await db.collection('users').insertOne({ _id: owner, isActive: true, tokenVersion: 0, sessions: [{ sessionId: sid, createdAt: new Date(), expiresAt: new Date(Date.now() + 3600000) }] });
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace/seller/application`;
  const token = jwt.sign({ id: String(owner), tokenVersion: 0, sid }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const request = async (path = '', method = 'GET', body) => {
    const response = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
  const fields = { sellerType: 'INDIVIDUAL', country: 'IN', legalName: 'Private Applicant', storeName: 'Sample Store', storeSlug: 'sample-store', contactEmail: 'private@example.com' };
  const draft = await request('', 'PUT', { expectedVersion: 0, fields }); assert.equal(draft.status, 200);
  const input = { expectedVersion: draft.body.data.application.version, policyVersion: 'test-policy', agreementVersion: 'test-agreement', agreementAccepted: true };
  assert.equal((await request('/submit', 'POST', input)).status, 422);
  assert.ok((await request('/requirements')).body.data.blockers.includes('EMAIL_VERIFICATION_REQUIRED'));
  emailVerified = true; mismatchedActor = true;
  assert.equal((await request('/requirements')).status, 503, 'Another user email proof must fail closed');
  mismatchedActor = false;
  assert.equal((await request('/submit', 'POST', input)).status, 422);
  await db.collection('sellerverifications').insertMany(['identity', 'tax'].map(kind => ({ userId: owner, kind, provider: 'stripe', environment: 'test',
    accountReference: 'test-provider-account', evidenceReference: 'test-evidence', country: 'IN', status: 'VERIFIED', observedAt: new Date(), validUntil: new Date(Date.now() + 60000) })));
  await db.collection('users').updateOne({ _id: owner }, { $set: { 'sessions.0.createdAt': new Date(Date.now() - 86400000) } });
  assert.ok((await request('/requirements')).body.data.blockers.includes('AUTHENTICATION_REVIEW_REQUIRED'));
  await db.collection('users').updateOne({ _id: owner }, { $set: { 'sessions.0.createdAt': new Date() } });
  assert.equal((await request('/requirements')).body.data.eligible, true);
  assert.equal((await request('/submit', 'POST', { ...input, agreementVersion: 'old' })).status, 422);
  const race = await Promise.all([request('/submit', 'POST', input), request('/submit', 'POST', input)]);
  assert.deepEqual(race.map(result => result.status).sort(), [200, 409]);
  const submitted = race.find(result => result.status === 200).body.data.application;
  assert.equal(submitted.state, 'SUBMITTED'); assert.equal(submitted.submissions, undefined);
  const raw = await db.collection('sellerapplications').findOne({ userId: owner });
  assert.equal(raw.submissions.length, 1); assert.equal(raw.currentSubmission, 1);
  assert.equal(JSON.stringify(raw.submissions).includes('Private Applicant'), false);
  assert.equal(await db.collection('selleraccounts').countDocuments(), 0, 'Submission does not grant seller privileges');
  assert.equal((await request('', 'PUT', { expectedVersion: submitted.version, fields })).status, 409);
  assert.equal((await request('/withdraw', 'POST', { expectedVersion: submitted.version })).body.data.application.state, 'WITHDRAWN');
  assert.equal((await db.collection('sellerapplications').findOne({ userId: owner })).submissions.length, 1);
});
