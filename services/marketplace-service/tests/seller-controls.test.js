import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
process.env.NODE_ENV = 'test'; process.env.PORT = '5013'; process.env.CLIENT_URL = 'http://localhost:5173';
process.env.JWT_SECRET = 'seller-controls-local-session-key-at-least-32-bytes';
process.env.AUTH_MARKETPLACE_PROOF_KEY = 'seller-controls-local-proof-key-at-least-32-bytes';
process.env.SELLER_PII_KEY_ID = 'test'; process.env.SELLER_PII_KEYS = JSON.stringify({ test: randomBytes(32).toString('base64') });
process.env.SELLER_REGISTRATION_POLICY = JSON.stringify({ version: 'test-policy', agreementVersion: 'test-agreement', agreementUrl: 'https://example.com/test-agreement',
  countries: [{ country: 'IN', version: 'test-country', sellerTypes: ['INDIVIDUAL'], requiredFields: [], businessRequiredFields: [],
    identityVerificationRequired: false, taxVerificationRequired: false, paidSalesEnabled: false, currencies: [] }] });
const { app } = await import('../dist/server.js');
const { default: Applications } = await import('../dist/models/SellerApplication.model.js');
const { default: Accounts } = await import('../dist/models/SellerAccount.model.js');
const { encryptSellerFields, encryptSellerNote } = await import('../dist/services/seller-pii.service.js');

async function fixture(t, state) {
  await mongoose.connect(`mongodb://127.0.0.1:27017/qf_seller_controls_${randomUUID().replaceAll('-', '')}`, { serverSelectionTimeoutMS: 3000 });
  const db = mongoose.connection.db, owner = new mongoose.Types.ObjectId(), admin = new mongoose.Types.ObjectId(), second = new mongoose.Types.ObjectId(), outsider = new mongoose.Types.ObjectId();
  const id = new mongoose.Types.ObjectId(), receipt = randomUUID();
  const evidence = { verified: true };
  const auth = http.createServer((req, res) => {
    if (req.url === '/api/v1/admin/session') { res.writeHead(403, { 'content-type': 'application/json' }); res.end('{"success":false}'); return; }
    const claims = jwt.verify(req.headers.authorization.replace(/^Bearer /, ''), process.env.AUTH_MARKETPLACE_PROOF_KEY,
      { issuer: 'marketplace-service', audience: 'auth-service', algorithms: ['HS256'] });
    assert.equal(claims.sub, String(owner)); assert.equal(claims.scope, 'read_email_verification'); assert.equal(claims.path, req.url);
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ success: true, data: { actorId: String(owner),
      verified: evidence.verified, deliveryConfigured: true, challengeId: null, expiresAt: null, resendAfter: null } }));
  });
  const server = http.createServer(app);
  await Promise.all([new Promise(resolve => auth.listen(0, '127.0.0.1', resolve)), new Promise(resolve => server.listen(0, '127.0.0.1', resolve))]);
  process.env.AUTH_SERVICE_URL = process.env.ADMIN_SERVICE_URL = `http://127.0.0.1:${auth.address().port}`;
  t.after(async () => { await Promise.all([new Promise(resolve => auth.close(resolve)), new Promise(resolve => server.close(resolve))]); await db.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([Applications.init(), Accounts.init()]);
  await db.collection('users').insertMany([{ _id: owner, role: 'user', isActive: true, tokenVersion: 0 },
    { _id: admin, role: 'admin', isActive: true, tokenVersion: 0 }, { _id: second, role: 'admin', isActive: true, tokenVersion: 0 }, { _id: outsider, role: 'user', isActive: true, tokenVersion: 0 }]);
  const encryptedFields = encryptSellerFields({ sellerType: 'INDIVIDUAL', country: 'IN', legalName: 'Private name', storeName: 'Store', storeSlug: 'test-store', contactEmail: 'private@example.com' }, String(id), String(owner));
  const application = await Applications.create({ _id: id, userId: owner, state, storeSlug: 'test-store', encryptedFields,
    currentSubmission: 1, submissions: [{ number: 1, fields: encryptedFields, policyVersion: 'test-policy', agreementVersion: 'test-agreement', agreementAcceptedAt: new Date(), submittedAt: new Date() }],
    submittedAt: new Date(), policyVersion: 'test-policy', agreementVersion: 'test-agreement', agreementAcceptedAt: new Date(),
    decidedBy: admin, decidedAt: new Date(), approvalEventId: state === 'APPROVED' ? receipt : null,
    decisionReasonEncrypted: encryptSellerNote('Original review feedback', String(id), String(owner)) });
  const request = async (path, method = 'GET', body, actor = owner, headers = {}) => {
    const token = jwt.sign({ id: String(actor), role: 'admin', tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/marketplace${path}`, { method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
  return { db, owner, admin, second, outsider, application, receipt, request, evidence };
}

test('rejected application appeal is owner-scoped, atomic, encrypted and decided by a different reviewer', async t => {
  const { db, owner, admin, second, outsider, application, request } = await fixture(t, 'REJECTED');
  const appeal = { expectedVersion: 0, reason: 'Private appeal explanation' }, path = `/review/seller-applications/${application._id}`;
  assert.equal((await request('/seller/application/appeal', 'POST', appeal, outsider)).status, 404);
  assert.equal((await request('/seller/application/appeal', 'POST', { ...appeal, state: 'APPROVED' })).status, 400);
  assert.equal((await request('/seller/application/appeal', 'POST', { ...appeal, reason: '' })).status, 400);
  const attempts = await Promise.all([request('/seller/application/appeal', 'POST', appeal), request('/seller/application/appeal', 'POST', appeal)]);
  assert.deepEqual(attempts.map(value => value.status).sort(), [200, 409]);
  const opened = (await request('/seller/application')).body.data.application;
  assert.equal(opened.state, 'UNDER_REVIEW'); assert.equal(opened.appeal.reason, appeal.reason); assert.equal(opened.appeal.resolvedAt, null);
  assert.equal(opened.decisionReason, 'Original review feedback');
  assert.equal((await request('/seller/application/appeal', 'POST', { ...appeal, expectedVersion: 1 })).status, 409);
  const decision = { expectedVersion: opened.version, decision: 'APPROVED', reason: 'Appeal evidence independently checked', missingFields: [] };
  assert.equal((await request(path, 'POST', decision, admin)).status, 403, 'Rejecting reviewer cannot judge their own decision');
  const reviewed = await request(path, 'GET', undefined, second);
  assert.equal(reviewed.body.data.application.appeal.reason, appeal.reason);
  const races = await Promise.all([request(path, 'POST', decision, second), request(path, 'POST', { ...decision, decision: 'REJECTED' }, second)]);
  assert.deepEqual(races.map(value => value.status).sort(), [200, 409]);
  const final = (await request('/seller/application')).body.data.application;
  assert.ok(final.appeal.resolvedAt); assert.equal(final.appeal.decision, final.state);
  const raw = await db.collection('sellerapplications').findOne({ _id: application._id });
  assert.equal(raw.appeals.length, 1); assert.equal(raw.submissions.length, 1); assert.equal(raw.history.filter(value => value.action === 'APPEALED').length, 1);
  assert.equal(JSON.stringify(raw).includes(appeal.reason), false); assert.equal(String(raw.appeals[0].previousReviewer), String(admin));
  assert.equal(String(raw.appeals[0].resolvedBy), String(second));
  assert.equal((await request(path, 'GET', undefined, owner)).status, 403);
});

test('seller account controls are independent, versioned, evidence-checked and preserve old purchases', async t => {
  const { db, owner, admin, second, outsider, application, receipt, request, evidence } = await fixture(t, 'APPROVED');
  const account = await Accounts.create({ userId: owner, applicationId: application._id, approvalEventId: receipt,
    state: 'ACTIVE', approvedBy: admin, approvedAt: new Date() });
  const entitlement = { _id: new mongoose.Types.ObjectId(), userId: outsider, listingId: new mongoose.Types.ObjectId(), active: true };
  await db.collection('marketplaceentitlements').insertOne(entitlement);
  const path = `/review/seller-applications/${application._id}/account`, input = { expectedVersion: 0, state: 'SUSPENDED', reason: 'Private policy concern' };
  assert.equal((await request('/seller/account?userId=' + owner, 'GET', undefined, outsider)).body.data.account, null);
  assert.equal((await request(path, 'GET', undefined, owner)).status, 403);
  assert.equal((await request(path, 'POST', input, owner)).status, 403);
  assert.equal((await request(path, 'POST', { ...input, payoutEnabled: true }, admin)).status, 400);
  const token = jwt.sign({ id: String(admin), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  assert.equal((await request(path, 'POST', input, admin, { cookie: `accessToken=${token}` })).status, 403);
  await db.collection('users').updateOne({ _id: owner }, { $set: { role: 'admin' } });
  assert.equal((await request(path, 'POST', input, owner)).status, 403, 'Current admin still cannot change own seller privileges');
  await db.collection('users').updateOne({ _id: owner }, { $set: { role: 'user' } });
  const races = await Promise.all([request(path, 'POST', input, admin), request(path, 'POST', { ...input, state: 'RESTRICTED' }, second)]);
  assert.deepEqual(races.map(value => value.status).sort(), [200, 409]);
  const changed = (await request('/seller/account')).body.data.account;
  assert.equal(changed.version, 1); assert.equal(changed.reason, input.reason);
  assert.equal((await request(path, 'POST', input, admin)).status, 409);
  const activate = { expectedVersion: changed.version, state: 'ACTIVE', reason: 'Updated evidence checked' };
  evidence.verified = false; assert.equal((await request(path, 'POST', activate, admin)).status, 422);
  evidence.verified = true;
  await Applications.updateOne({ _id: application._id }, { $set: { approvalEventId: randomUUID() } });
  assert.equal((await request(path, 'POST', activate, admin)).status, 409);
  await Applications.updateOne({ _id: application._id }, { $set: { approvalEventId: receipt } });
  assert.equal((await request(path, 'POST', activate, admin)).status, 200);
  const raw = await db.collection('selleraccounts').findOne({ _id: account._id });
  assert.equal(raw.state, 'ACTIVE'); assert.equal(raw.history.length, 2); assert.equal(raw.reason, '');
  assert.equal(JSON.stringify(raw).includes(input.reason), false); assert.equal(JSON.stringify(raw).includes(activate.reason), false);
  assert.deepEqual(await db.collection('marketplaceentitlements').findOne({ _id: entitlement._id }), entitlement);
  assert.equal((await request(path, 'POST', { expectedVersion: raw.__v, state: 'CLOSED', reason: 'Final closure' }, admin)).status, 200);
  assert.equal((await request(path, 'POST', { ...activate, expectedVersion: raw.__v + 1 }, admin)).status, 409);
  assert.equal((await request(path, 'GET', undefined, admin)).body.data.account.state, 'CLOSED');
  assert.equal(await db.collection('marketplaceauditlogs').countDocuments({ action: 'seller_account_viewed' }), 1);
});
