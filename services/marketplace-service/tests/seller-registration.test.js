import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { SellerApplicationResponse, SellerRegistrationAvailabilityResponse } from '@quizfocus/contracts/v1/seller.js';

process.env.NODE_ENV = 'test'; process.env.PORT = '5013'; process.env.CLIENT_URL = 'http://localhost:5173';
process.env.JWT_SECRET = 'seller-registration-tests-unique-session-secret-32bytes';
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/qf_seller_registration_${randomUUID().replaceAll('-', '')}`;
process.env.SELLER_PII_KEY_ID = 'test';
process.env.SELLER_PII_KEYS = JSON.stringify({ test: randomBytes(32).toString('base64') });
const { app } = await import('../dist/server.js');
const { default: Applications } = await import('../dist/models/SellerApplication.model.js');

test('registration draft API isolates applicants, encrypts PII and rejects stale/concurrent writes and direct privilege injection', async t => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 });
  const db = mongoose.connection.db;
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await db.dropDatabase(); await mongoose.disconnect(); });
  await Applications.init();
  const first = new mongoose.Types.ObjectId(), second = new mongoose.Types.ObjectId();
  await db.collection('users').insertMany([first, second].map(_id => ({ _id, isActive: true, role: 'user', tokenVersion: 0 })));
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace/seller`;
  const token = id => jwt.sign({ id: String(id), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  async function request(path, method = 'GET', body, id = first, extraHeaders = {}) {
    const response = await fetch(base + path, { method, headers: { authorization: `Bearer ${token(id)}`,
      ...(body ? { 'content-type': 'application/json' } : {}), ...extraHeaders }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
  }
  assert.equal((await fetch(base + '/application')).status, 401);
  assert.equal((await fetch(base + '/registration-availability')).status, 401);
  delete process.env.SELLER_REGISTRATION_POLICY;
  const unavailable = await request('/registration-availability');
  assert.equal(unavailable.status, 200); assert.equal(unavailable.cache, 'private, no-store');
  assert.deepEqual(SellerRegistrationAvailabilityResponse.parse(unavailable.body).data, { available: false });
  process.env.SELLER_REGISTRATION_POLICY = '{invalid';
  assert.equal((await request('/registration-availability')).body.data.available, false);
  process.env.SELLER_REGISTRATION_POLICY = JSON.stringify({ version: 'test-1', agreementVersion: 'test-1', agreementUrl: 'https://example.com/seller-agreement', countries: [] });
  assert.equal((await request('/registration-availability')).body.data.available, true);
  delete process.env.SELLER_REGISTRATION_POLICY;
  assert.equal((await request('/application')).body.data.application, null);
  assert.equal(await Applications.countDocuments(), 0, 'Read-only entry must not create an applicant or seller');
  const fields = { sellerType: 'INDIVIDUAL', legalName: 'Private Legal Name', country: 'IN', storeName: 'Learning',
    storeSlug: 'unique-learning', contactEmail: 'private@example.com' };
  const created = await request('/application', 'PUT', { expectedVersion: 0, fields });
  assert.equal(created.status, 200); assert.equal(created.cache, 'private, no-store');
  assert.equal(SellerApplicationResponse.safeParse(created.body).success, true);
  assert.equal(created.body.data.application.state, 'DRAFT');
  const raw = await db.collection('sellerapplications').findOne({ userId: first });
  assert.equal(JSON.stringify(raw).includes(fields.legalName), false);
  assert.equal(JSON.stringify(raw).includes(fields.contactEmail), false);
  assert.equal(await db.collection('selleraccounts').countDocuments(), 0);
  assert.equal(await db.collection('sellerprofiles').countDocuments(), 0);
  assert.equal((await request('/application?userId=' + first, 'GET', undefined, second)).body.data.application, null);
  assert.equal((await request('/application', 'PUT', { expectedVersion: 0, fields: { ...fields, state: 'APPROVED' } })).status, 400);
  assert.equal((await request('/application', 'PUT', { expectedVersion: 0, fields }, second)).status, 409, 'Store URL collision must not expose another applicant');
  const version = created.body.data.application.version;
  const simultaneous = await Promise.all(['One', 'Two'].map(storeName => request('/application', 'PUT', { expectedVersion: version, fields: { ...fields, storeName } })));
  assert.deepEqual(simultaneous.map(result => result.status).sort(), [200, 409]);
  assert.equal((await request('/application', 'PUT', { expectedVersion: version, fields })).status, 409);
  assert.equal((await request('/application', 'PUT', { expectedVersion: version + 1, fields }, first, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await request('/application', 'PUT', { expectedVersion: version + 1, fields }, first, { cookie: `accessToken=${token(first)}` })).status, 403);
  await Applications.updateOne({ userId: first }, { $set: { writeWindowAt: new Date(), writeWindowCount: 20 } });
  assert.equal((await request('/application', 'PUT', { expectedVersion: version + 1, fields })).status, 429);
  await Applications.updateOne({ userId: first }, { $set: { state: 'UNDER_REVIEW' } });
  assert.equal((await request('/application', 'PUT', { expectedVersion: version + 1, fields })).status, 409);
  await db.collection('users').updateOne({ _id: first }, { $set: { tokenVersion: 1 } });
  assert.equal((await request('/application')).status, 401);
  assert.equal((await request('/registration-policy', 'GET', undefined, second)).status, 503, 'No invented regional or legal policy');
});
