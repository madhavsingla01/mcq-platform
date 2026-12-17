import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
const database = `qf_seller_delivery_${randomUUID().replaceAll('-', '')}`;
Object.assign(process.env, { NODE_ENV: 'test', PORT: '5013', CLIENT_URL: 'http://localhost:5173',
  MONGO_URI: `mongodb://127.0.0.1:27017/${database}`, JWT_SECRET: 'seller-delivery-local-user-key-at-least-32-bytes',
  MARKETPLACE_NOTIFICATION_SIGNING_KEY: 'seller-delivery-local-service-key-at-least-32-bytes', ANALYTICS_INGEST_KEY: '',
  MAX_FILE_SIZE_GUEST: '20480', MAX_FILE_SIZE_AUTH: '52428800', MAX_IMPORT_ROWS: '10000', CACHE_DEFAULT_TTL_MS: '30000' });
const { createSellerReceipt, flushSellerReceipts } = await import('../dist/services/seller-events.service.js');
const { OutboxEvent, publishOutboxEvent } = await import('../dist/services/outbox.service.js');
const { default: Applications } = await import('../dist/models/SellerApplication.model.js');
const { default: Accounts } = await import('../dist/models/SellerAccount.model.js');
const { receiveMarketplaceNotification } = await import('../../../packages/social-core/src/controllers/marketplaceNotifications.controller.js');
const { default: Notification } = await import('../../../packages/social-core/src/models/Notification.model.js');
const coreRequire = createRequire(new URL('../../../packages/social-core/package.json', import.meta.url));
const coreMongoose = coreRequire('mongoose');

test('seller notifications recover failed staging and lost acknowledgments with private, owner-bound, deduplicated events', async t => {
  await Promise.all([mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 }), coreMongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 })]);
  assert.equal(mongoose.connection.name, database); assert.match(database, /^qf_seller_delivery_[a-f0-9]{32}$/);
  t.after(async () => { await mongoose.connection.db.dropDatabase(); await Promise.all([mongoose.disconnect(), coreMongoose.disconnect()]); });
  await Promise.all([Applications.init(), Accounts.init(), OutboxEvent.init(), Notification.init()]);
  const owner = new mongoose.Types.ObjectId(), admin = new mongoose.Types.ObjectId(), appId = new mongoose.Types.ObjectId(), accountId = new mongoose.Types.ObjectId();
  await mongoose.connection.db.collection('users').insertOne({ _id: owner, isDeleted: false });
  const applicationReceipt = createSellerReceipt({ recipientId: String(owner), applicationId: String(appId), subjectType: 'application', action: 'APPROVED', revision: 3 }, String(admin));
  const accountReceipt = createSellerReceipt({ recipientId: String(owner), applicationId: String(appId), accountId: String(accountId), subjectType: 'account', action: 'SUSPENDED', revision: 1 }, String(admin));
  await Applications.collection.insertOne({ _id: appId, userId: owner, state: 'APPROVED', pendingSellerEvents: [applicationReceipt] });
  await Accounts.collection.insertOne({ _id: accountId, userId: owner, applicationId: appId, pendingSellerEvents: [accountReceipt] });
  const original = OutboxEvent.findOneAndUpdate;
  OutboxEvent.findOneAndUpdate = () => { throw new Error('Injected staging outage'); };
  try { assert.equal(await flushSellerReceipts(), 0); } finally { OutboxEvent.findOneAndUpdate = original; }
  assert.equal((await Applications.collection.findOne({ _id: appId })).pendingSellerEvents.length, 1);
  OutboxEvent.findOneAndUpdate = async function (...args) { await original.apply(this, args); throw new Error('Injected post-write acknowledgement loss'); };
  try { assert.equal(await flushSellerReceipts(), 0); } finally { OutboxEvent.findOneAndUpdate = original; }
  assert.equal(await OutboxEvent.countDocuments({ eventType: 'marketplace.seller.v1' }), 2);
  assert.equal(await flushSellerReceipts(), 2); assert.equal(await flushSellerReceipts(), 0);
  assert.equal(await mongoose.connection.db.collection('marketplaceauditlogs').countDocuments({ actorId: admin }), 2);
  assert.equal((await Accounts.collection.findOne({ _id: accountId })).pendingSellerEvents.length, 0);
  let lostAck = true;
  const social = express(); social.use(express.json()); social.post('/internal/marketplace-events', (req, res, next) => {
    if (lostAck) { const send = res.json.bind(res); res.json = body => { if (body.success) { res.destroy(); return res; } return send(body); }; }
    next();
  }, receiveMarketplaceNotification);
  const server = social.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => new Promise(resolve => server.close(resolve)));
  process.env.SOCIAL_FEED_SERVICE_URL = `http://127.0.0.1:${server.address().port}`;
  const sign = body => jwt.sign({ scope: 'marketplace-notifications', requestHash: createHash('sha256').update(JSON.stringify(body)).digest('hex') }, process.env.MARKETPLACE_NOTIFICATION_SIGNING_KEY,
    { issuer: 'quizfocus-marketplace-service', audience: 'quizfocus-social-events', expiresIn: '30s' });
  const send = async (body, token = sign(body)) => { const response = await fetch(process.env.SOCIAL_FEED_SERVICE_URL + '/internal/marketplace-events', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) }); await response.text(); return response.status; };
  for (const queued of await OutboxEvent.find({ eventType: 'marketplace.seller.v1' })) {
    lostAck = true; await publishOutboxEvent(queued._id);
    assert.equal((await OutboxEvent.findById(queued._id)).status, 'pending'); assert.equal(await Notification.countDocuments({ sourceEventId: queued.eventId }), 1);
    const readAt = new Date(); await Notification.updateOne({ sourceEventId: queued.eventId }, { $set: { readAt } });
    lostAck = false; await OutboxEvent.updateOne({ _id: queued._id }, { $set: { nextRetryAt: new Date(0) } });
    await publishOutboxEvent(queued._id); assert.equal((await OutboxEvent.findById(queued._id)).status, 'published');
    const notice = await Notification.findOne({ sourceEventId: queued.eventId });
    assert.equal(notice.verb, 'marketplace_seller'); assert.equal(notice.readAt.getTime(), readAt.getTime());
    assert.equal(notice.metadata.actorId, undefined); assert.equal(notice.metadata.reason, undefined); assert.equal(notice.metadata.accountId, undefined);
    const event = { eventId: queued.eventId, eventType: queued.eventType, producer: queued.producer, version: queued.version, timestamp: queued.timestamp.toISOString(), data: queued.data };
    assert.deepEqual(await Promise.all(Array.from({ length: 5 }, () => send(event))), [200, 200, 200, 200, 200]);
    const injected = { ...event, eventId: randomUUID(), data: { ...event.data, reason: 'Private evidence' } };
    assert.equal(await send(injected), 400);
    assert.equal(await send({ ...event, data: { ...event.data, revision: 99 } }), 409);
    assert.equal(await send(event, jwt.sign({ id: String(owner) }, process.env.JWT_SECRET, { expiresIn: '1h' })), 401);
  }
  const invalid = createSellerReceipt({ recipientId: String(admin), applicationId: String(appId), subjectType: 'application', action: 'REJECTED', revision: 4 }, String(admin));
  await Applications.collection.updateOne({ _id: appId }, { $push: { pendingSellerEvents: invalid } });
  assert.equal(await flushSellerReceipts(), 0, 'A mismatched recipient cannot be routed from another owner document');
  assert.equal(await OutboxEvent.countDocuments(), 2); assert.equal(await Notification.countDocuments(), 2);
});
