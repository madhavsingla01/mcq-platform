import { test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { connectedDatabase, setMediaTestEnvironment } from './fixtures.js';

setMediaTestEnvironment('access');

const { connectDB } = await import('../src/config/db.js');
const { assertMarketplaceAssetAccess } = await import('../src/services/marketplaceAccess.service.js');

test('marketplace asset access enforces publication, entitlement, expiry and download license', async t => {
  try { await connectDB(); }
  catch (error) { if (process.env.MEDIA_TEST_MONGO_PORT) throw error; t.skip('MongoDB is unavailable'); return; }
  const db = connectedDatabase();
  t.after(async () => { await db.dropDatabase(); await mongoose.disconnect(); });
  const owner = new mongoose.Types.ObjectId();
  const buyer = new mongoose.Types.ObjectId();
  const listingId = new mongoose.Types.ObjectId();
  const asset = { _id: randomUUID(), ownerId: owner.toString() };
  const viewer = { id: buyer.toString() };
  await db.collection('marketplacelistings').insertOne({ _id: listingId, sellerId: owner,
    status: 'draft', contentRef: { contentType: 'educational_resource', contentId: asset._id }, allowDownload: false });
  await assert.rejects(() => assertMarketplaceAssetAccess(asset, viewer), { statusCode: 403 });
  await db.collection('marketplacelistings').updateOne({ _id: listingId },
    { $set: { status: 'published', publishedAt: new Date() } });
  await assert.rejects(() => assertMarketplaceAssetAccess(asset, viewer), { statusCode: 403 });
  await db.collection('marketplaceentitlements').insertOne({ listingId, userId: buyer, status: 'active' });
  await assertMarketplaceAssetAccess(asset, viewer);
  await assert.rejects(() => assertMarketplaceAssetAccess(asset, viewer, true), { statusCode: 403 });
  await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { allowDownload: true } });
  await assertMarketplaceAssetAccess(asset, viewer, true);
  const versionId = new mongoose.Types.ObjectId();
  await db.collection('marketplaceentitlements').updateOne({ userId: buyer }, { $set: { purchaseVersionId: versionId, purchaseVersionHash: 'a'.repeat(64),
    allowDownload: true, allowReuse: false, licensedContents: [{ contentType: 'educational_resource', contentId: asset._id }] } });
  await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { allowDownload: false } });
  await assertMarketplaceAssetAccess(asset, viewer, true);
  await db.collection('marketplaceentitlements').updateOne({ userId: buyer }, { $set: { allowDownload: false } });
  await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { allowDownload: true } });
  await assert.rejects(() => assertMarketplaceAssetAccess(asset, viewer, true), { statusCode: 403 });
  await db.collection('marketplaceentitlements').updateOne({ userId: buyer }, { $set: { purchaseVersionHash: '' } });
  await assert.rejects(() => assertMarketplaceAssetAccess(asset, viewer), { statusCode: 503 });
  await db.collection('marketplaceentitlements').updateOne({ userId: buyer }, { $set: { purchaseVersionId: null, purchaseVersionHash: null } });
  await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { 'restriction.state': 'suspended' } });
  await assertMarketplaceAssetAccess(asset, viewer, true);
  await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { 'restriction.state': 'taken_down' } });
  await assert.rejects(() => assertMarketplaceAssetAccess(asset, viewer), { statusCode: 403 });
  await assert.rejects(() => assertMarketplaceAssetAccess(asset, viewer, true, String(listingId)), { statusCode: 403 });
  await assertMarketplaceAssetAccess(asset, { id: owner.toString() }, true);
  await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { 'restriction.state': 'none' } });
  await assertMarketplaceAssetAccess(asset, viewer, true);
  await db.collection('marketplaceentitlements').updateOne({ userId: buyer },
    { $set: { validUntil: new Date(Date.now() - 1000) } });
  await assert.rejects(() => assertMarketplaceAssetAccess(asset, viewer), { statusCode: 403 });
  await db.collection('marketplaceentitlements').updateOne({ userId: buyer },
    { $set: { status: 'revoked', validUntil: null } });
  await assert.rejects(() => assertMarketplaceAssetAccess(asset, viewer), { statusCode: 403 });
  await db.collection('marketplacelistings').updateOne({ _id: listingId }, { $set: { status: 'draft' } });
  await assert.rejects(() => assertMarketplaceAssetAccess(asset, viewer), { statusCode: 403 });
  await assertMarketplaceAssetAccess(asset, { id: owner.toString() }, true);
});
