import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
process.env.NODE_ENV = 'test'; process.env.PORT = '5013'; process.env.CLIENT_URL = 'http://localhost:5173';
process.env.JWT_SECRET = 'seller-connections-test-key-at-least-32-bytes';
process.env.SELLER_PII_KEY_ID = 'test'; process.env.SELLER_PII_KEYS = JSON.stringify({ test: randomBytes(32).toString('base64') });
const { app } = await import('../dist/server.js');
const { default: Applications } = await import('../dist/models/SellerApplication.model.js');
const { default: Verifications } = await import('../dist/models/SellerVerification.model.js');
const { encryptSellerFields } = await import('../dist/services/seller-pii.service.js');

test('provider connection endpoints expose safe status and reject unconfigured sessions and forged callbacks without granting evidence', async t => {
  const database = `qf_seller_connections_${randomUUID().replaceAll('-', '')}`;
  await mongoose.connect(`mongodb://127.0.0.1:27017/${database}`, { serverSelectionTimeoutMS: 3000 });
  assert.equal(mongoose.connection.name, database);
  const server = http.createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); });
  await Promise.all([Applications.init(), Verifications.init()]);
  const owner = new mongoose.Types.ObjectId(), other = new mongoose.Types.ObjectId(), id = new mongoose.Types.ObjectId();
  await mongoose.connection.db.collection('users').insertMany([{ _id: owner, role: 'user', tokenVersion: 0 }, { _id: other, role: 'user', tokenVersion: 0 }]);
  await Applications.create({ _id: id, userId: owner, encryptedFields: encryptSellerFields({ country: 'IN', sellerType: 'INDIVIDUAL' }, String(id), String(owner)) });
  const request = async (path, method = 'GET', body, actor = owner, headers = {}) => {
    const token = jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/marketplace${path}`, { method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
  const connections = await request('/seller/verification/connections'); assert.equal(connections.status, 200);
  assert.equal(connections.body.data.providers.length, 2);
  assert.ok(connections.body.data.providers.every(row => row.connected === false && row.environment === 'test' && row.kinds.length === 0));
  const input = { expectedVersion: 0, provider: 'razorpay', kind: 'identity' }, headers = { 'idempotency-key': randomUUID() };
  assert.equal((await request('/seller/verification/sessions', 'POST', input)).status, 400);
  assert.equal((await request('/seller/verification/sessions', 'POST', { ...input, userId: String(other) }, owner, headers)).status, 400);
  assert.equal((await request('/seller/verification/sessions', 'POST', input, other, headers)).status, 404);
  assert.equal((await request('/seller/verification/sessions', 'POST', { ...input, expectedVersion: 99 }, owner, headers)).status, 409);
  assert.equal((await request('/seller/verification/sessions', 'POST', input, owner, headers)).status, 503);
  assert.equal((await request('/webhooks/seller-verification/razorpay', 'POST', { status: 'VERIFIED', userId: String(owner) })).status, 503);
  assert.equal((await request('/webhooks/seller-verification/unknown', 'POST', { status: 'VERIFIED' })).status, 404);
  assert.equal(await Verifications.countDocuments(), 0); assert.equal((await Applications.findById(id)).state, 'DRAFT');
  await Verifications.create({ userId: owner, provider: 'razorpay', environment: 'test', kind: 'identity', country: 'IN', status: 'VERIFIED',
    accountReference: 'private-provider-account', evidenceReference: 'private-evidence-ref', observedAt: new Date(Date.now() - 60000), validUntil: new Date(Date.now() - 1000) });
  const status = await request('/seller/verification'); assert.equal(status.status, 200); assert.equal(status.body.data.verifications[0].status, 'EXPIRED');
  assert.equal(JSON.stringify(status.body).includes('private-provider-account'), false); assert.equal(JSON.stringify(status.body).includes('private-evidence-ref'), false);
  assert.deepEqual((await request('/seller/verification?userId=' + owner, 'GET', undefined, other)).body.data.verifications, []);
});
