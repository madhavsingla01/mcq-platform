import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { ApiClient } from '../e2e/helpers/api-client.js';
import { approvedSellerFixture } from '../fixtures/approved-marketplace-seller.mjs';
import { MarketplaceDetailsResponse, MarketplaceCatalogResponse, MarketplaceOrderResponse,
  MarketplaceEntitlementsResponse } from '../../contracts/dist/v1/marketplace.js';
const require = createRequire(new URL('../../services/auth-service/package.json', import.meta.url));
const { MongoClient, ObjectId } = require('mongoose').mongo;

async function waitFor(read, message) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const result = await read(); if (result) return result; await delay(200);
  }
  assert.fail(message);
}

test('Marketplace links, shops, verified order notices and revocation cross the real gateway and domain services', { timeout: 60000 }, async t => {
  assert.match(process.env.MONGO_URI || '', /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  assert.match(process.env.STRIPE_TEST_API_BASE || '', /^http:\/\/127\.0\.0\.1:\d+$/);
  const mongo = await new MongoClient(process.env.MONGO_URI).connect(); t.after(() => mongo.close());
  const db = mongo.db();
  const creator = new ApiClient(), buyer = new ApiClient(), stranger = new ApiClient(), admin = new ApiClient();
  const [seller, customer, outsider, reviewer] = await Promise.all([
    creator.registerTestUser('shop_seller'), buyer.registerTestUser('shop_buyer'),
    stranger.registerTestUser('shop_other'), admin.registerTestUser('shop_admin'),
  ]);
  await db.collection('users').updateOne({ _id: new ObjectId(reviewer.userId) }, { $set: { role: 'admin' } });
  await approvedSellerFixture(db, new ObjectId(seller.userId), new ObjectId(reviewer.userId));
  await db.collection('users').updateOne({ _id: new ObjectId(customer.userId) }, { $set: { 'preferences.allowMessagesFrom': 'none' } });
  await creator.post('/api/v1/messages/start', { recipientId: customer.userId, initialMessage: 'Disallowed' }, { expectedStatus: 403 });
  await db.collection('users').updateOne({ _id: new ObjectId(customer.userId) }, { $set: { 'preferences.allowMessagesFrom': 'everyone' } });
  await buyer.post(`/api/v1/social/users/${seller.username}/follow`, {}, { expectedStatus: 200 });
  const contacts = (await creator.get('/api/v1/social/share-contacts', { expectedStatus: 200 })).data.data;
  assert.ok(contacts.contacts.some(person => person._id === customer.userId));
  const profile = await buyer.get(`/api/v1/social/profile/${seller.username}`, { expectedStatus: 200 });
  assert.equal(profile.data.data.profile._id, seller.userId);
  const quiz = await creator.post('/api/v1/quiz/manual', { title: 'Marketplace social source', visibility: 'private', isPublic: false,
    questions: [{ questionType: 'multiple_choice', questionText: 'Two plus two?', correctAnswer: 'A',
      options: [{ label: 'A', text: 'Four', isCorrect: true }, { label: 'B', text: 'Five' }] }],
  }, { expectedStatus: 201 });
  const quizId = quiz.data.data.quizId;
  const draft = (await creator.post('/api/v1/marketplace/listings', { title: 'Connected practice pack',
    description: 'A paid resource for cross-service verification', price: 9.99, currency: 'USD',
    contents: [{ contentType: 'quiz', contentId: quizId }] }, { expectedStatus: 201 })).data.data.listing;
  const id = draft.listingId, path = `/api/v1/marketplace/listings/${id}`;
  assert.equal((await creator.get(path, { expectedStatus: 200 })).data.data.listing.shareable, false);
  await buyer.get(path, { expectedStatus: 404 });
  const shop = async () => MarketplaceCatalogResponse.parse((await buyer.get(
    `/api/v1/marketplace/catalog?sellerId=${seller.userId}`, { expectedStatus: 200 })).data).data.items;
  assert.equal((await shop()).some(item => item.listingId === id), false);
  await creator.post(path + '/transition', { status: 'pending_review', expectedVersion: draft.version }, { expectedStatus: 200 });
  await admin.post(`/api/v1/marketplace/review/${id}`, { decision: 'approve' }, { expectedStatus: 200 });
  const publicDetails = MarketplaceDetailsResponse.parse((await buyer.get(path, { expectedStatus: 200 })).data).data.listing;
  assert.equal(publicDetails.shareable, true);
  assert.equal((await shop()).some(item => item.listingId === id), true);
  assert.equal(JSON.stringify(publicDetails).includes(quizId), false);
  assert.equal((await buyer.get(path + '/access', { expectedStatus: 200 })).data.data.access.canView, false);
  const share = { recipientId: customer.userId, initialMessage: 'Practice together',
    link: `http://localhost:5173/marketplace/${id}`, clientMessageId: randomUUID() };
  const shared = (await creator.post('/api/v1/messages/start', share, { expectedStatus: 200 })).data.data;
  const replay = (await creator.post('/api/v1/messages/start', share, { expectedStatus: 200 })).data.data;
  assert.equal(shared.message._id, replay.message._id);
  const conversationId = shared.conversation._id;
  const received = (await buyer.get(`/api/v1/messages/conversations/${conversationId}`, { expectedStatus: 200 })).data.data.messages;
  assert.equal(received.length, 1); assert.equal(received[0].type, 'link'); assert.equal(received[0].link, share.link);
  assert.equal(received[0].quiz, null);
  assert.ok(received[0].media === null || Object.values(received[0].media).every(value => value === null));
  await stranger.get(`/api/v1/messages/conversations/${conversationId}`, { expectedStatus: 404 });
  await creator.post('/api/v1/messages/start', { ...share, clientMessageId: randomUUID(), link: 'javascript:alert(1)' }, { expectedStatus: 400 });
  const catalogUrl = new URL(received[0].link);
  await buyer.get('/api/v1/marketplace/listings/' + catalogUrl.pathname.split('/').at(-1), { expectedStatus: 200 });
  assert.equal((await buyer.get(path + '/access', { expectedStatus: 200 })).data.data.access.canView, false,
    'a shared URL cannot grant paid access');

  await db.collection('sellerprofiles').updateOne({ userId: new ObjectId(seller.userId) }, { $set: {
    payoutSettings: { stripeAccountId: 'acct_fixturecreator', status: 'active', currency: 'USD' },
  } }, { upsert: true });
  const order = MarketplaceOrderResponse.parse((await buyer.post('/api/v1/marketplace/orders', { listingId: id },
    { expectedStatus: 201, headers: { 'idempotency-key': randomUUID() } })).data).data.order;
  await buyer.post('/api/v1/marketplace/checkout', { orderId: order.orderId }, { expectedStatus: 200 });
  const notices = async (client, decision) => (await client.get('/api/v1/social/notifications', { expectedStatus: 200 })).data.data.notifications
    .filter(item => item.verb === 'marketplace_commerce' && item.metadata.orderId === order.orderId && item.metadata.decision === decision);
  assert.equal((await notices(buyer, 'payment_verified')).length, 0);
  const source = await db.collection('marketplaceorders').findOne({ _id: new ObjectId(order.orderId) });
  const settled = await fetch(process.env.STRIPE_TEST_API_BASE + '/__fixture/settle', { method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY }, body: new URLSearchParams({ sessionId: source.providerSessionId }) });
  assert.equal(settled.status, 200); await settled.body.cancel();
  const sendProviderEvent = async (eventId, type, object) => {
    const raw = JSON.stringify({ id: eventId, type, livemode: false, data: { object } });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest('hex');
    return buyer.post('/api/v1/marketplace/webhooks/stripe', raw, { expectedStatus: 200,
      headers: { 'stripe-signature': `t=${timestamp},v1=${signature}` } });
  };
  const paymentEvent = 'evt_' + randomUUID().replaceAll('-', '');
  await Promise.all(Array.from({ length: 6 }, () => sendProviderEvent(paymentEvent, 'checkout.session.completed', { id: source.providerSessionId })));
  const purchaseNotice = await waitFor(async () => (await notices(buyer, 'payment_verified'))[0], 'Verified purchase did not reach the buyer inbox');
  const saleNotice = await waitFor(async () => (await notices(creator, 'payment_verified'))[0], 'Verified sale did not reach the seller inbox');
  assert.equal(purchaseNotice.metadata.role, 'buyer'); assert.equal(saleNotice.metadata.role, 'seller');
  for (const notice of [purchaseNotice, saleNotice]) {
    assert.equal(notice.actor, null); assert.equal(notice.sourceEventId, undefined); assert.equal(notice.sourceDigest, undefined);
    assert.equal(notice.metadata.buyerId, undefined); assert.equal(notice.metadata.recipientId, undefined);
    assert.equal(notice.metadata.amountMinor, 999); assert.equal(notice.metadata.mode, 'test');
    assert.doesNotMatch(JSON.stringify(notice), /payment_intent|accessToken|refreshToken|sk_test_|whsec_/);
  }
  assert.equal((await notices(stranger, 'payment_verified')).length, 0);
  await buyer.patch(`/api/v1/social/notifications/${purchaseNotice._id}/read`, {}, { expectedStatus: 200 });
  await sendProviderEvent(paymentEvent, 'checkout.session.completed', { id: source.providerSessionId });
  assert.equal((await notices(buyer, 'payment_verified')).length, 1);
  assert.ok((await notices(buyer, 'payment_verified'))[0].readAt);
  const library = () => buyer.get('/api/v1/marketplace/entitlements', { expectedStatus: 200 });
  assert.equal(MarketplaceEntitlementsResponse.parse((await library()).data).data.entitlements.find(row => row.listingId === id).status, 'active');
  const owned = async () => (await creator.get(`/api/v1/marketplace/creator/listings/${id}`, { expectedStatus: 200 })).data.data.listing;
  await admin.post(`/api/v1/marketplace/moderation/listings/${id}`, { action: 'takedown', expectedVersion: (await owned()).version,
    category: 'security', reason: 'Cross-service access verification' }, { expectedStatus: 200 });
  assert.equal((await shop()).some(item => item.listingId === id), false);
  await stranger.get(path, { expectedStatus: 404 });
  assert.equal((await buyer.get(path, { expectedStatus: 200 })).data.data.listing.shareable, false);
  assert.equal((await buyer.get(path + '/access', { expectedStatus: 200 })).data.data.access.canView, false);
  assert.equal((await buyer.get(`/api/v1/messages/conversations/${conversationId}`, { expectedStatus: 200 })).data.data.messages[0].link, share.link);
  await admin.post(`/api/v1/marketplace/moderation/listings/${id}`, { action: 'reinstate', expectedVersion: (await owned()).version,
    category: 'security', reason: 'Verification resolved' }, { expectedStatus: 200 });
  await buyer.post(`/api/v1/marketplace/orders/${order.orderId}/refund`, {}, { expectedStatus: 403 });
  await admin.post(`/api/v1/marketplace/orders/${order.orderId}/refund`, {}, { expectedStatus: 200 });
  await admin.post(`/api/v1/marketplace/admin/orders/${order.orderId}/reconcile`, {}, { expectedStatus: 200 });
  await waitFor(async () => (await notices(buyer, 'refund_verified'))[0], 'Verified refund did not reach the buyer inbox');
  await waitFor(async () => (await notices(creator, 'refund_verified'))[0], 'Verified refund did not reach the seller inbox');
  assert.equal((await buyer.get(path + '/access', { expectedStatus: 200 })).data.data.access.canView, false);
  assert.equal(MarketplaceEntitlementsResponse.parse((await library()).data).data.entitlements.find(row => row.listingId === id).status, 'revoked');
  await sendProviderEvent(paymentEvent, 'checkout.session.completed', { id: source.providerSessionId });
  assert.equal((await notices(buyer, 'payment_verified')).length, 1);
  assert.equal((await notices(buyer, 'refund_verified')).length, 1);
  await db.collection('users').updateOne({ _id: new ObjectId(customer.userId) }, { $set: { sessions: [] } });
  await buyer.get('/api/v1/social/notifications', { expectedStatus: 401 });
  await buyer.get(`/api/v1/messages/conversations/${conversationId}`, { expectedStatus: 401 });
  await buyer.get('/api/v1/marketplace/entitlements', { expectedStatus: 401 });
  assert.ok(outsider.userId !== seller.userId);
});
