import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { publicMarketingImageAccess } from '../src/services/marketingImageAccess.service.js';
import { connectedDatabase, localTestMongoPort } from './fixtures.js';

test('marketing image access fails closed unless Marketplace confirms the exact ready image and owner', async t => {
  const name = `qf_store_image_${randomUUID().replaceAll('-', '')}`;
  await mongoose.connect(`mongodb://127.0.0.1:${localTestMongoPort()}/${name}`, { serverSelectionTimeoutMS: 3000 }); assert.equal(mongoose.connection.name, name);
  const db = connectedDatabase();
  t.after(async () => { await db.dropDatabase(); await mongoose.disconnect(); });
  const asset = { _id: randomUUID(), ownerId: String(new mongoose.Types.ObjectId()), status: 'ready', sanitized: true, deletedAt: null };
  const response = { success: true, data: { assetId: asset._id, ownerId: asset.ownerId, public: true } }; let called = 0;
  const fetcher: typeof fetch = async (url, options) => {
    called++;
    assert.ok(url instanceof URL);
    assert.equal(url.pathname, '/api/v1/marketplace/public-images/' + asset._id);
    assert.equal(options?.redirect, 'error');
    assert.ok(options.signal);
    return Response.json(response);
  };
  assert.equal(await publicMarketingImageAccess(db, asset, fetcher), false); assert.equal(called, 0);
  await db.collection('sellerstores').insertOne({ isPublished: true, logoAssetId: asset._id });
  assert.equal(await publicMarketingImageAccess(db, asset, fetcher), true); assert.equal(called, 1);
  for (const extra of [{ status: 'quarantined' }, { sanitized: false }, { deletedAt: new Date() }]) assert.equal(await publicMarketingImageAccess(db, { ...asset, ...extra }, fetcher), false);
  assert.equal(await publicMarketingImageAccess(db, asset, async () => Response.json({ ...response, data: { ...response.data, ownerId: String(new mongoose.Types.ObjectId()) } })), false);
  assert.equal(await publicMarketingImageAccess(db, asset, async () => Response.json({ ...response, data: { ...response.data, assetId: randomUUID() } })), false);
  assert.equal(await publicMarketingImageAccess(db, asset, async () => new Response('unavailable', { status: 503 })), false);
  assert.equal(await publicMarketingImageAccess(db, asset, async () => new Response('x'.repeat(3000))), false);
  assert.equal(await publicMarketingImageAccess(db, asset, async () => { throw new Error('Injected timeout'); }), false);
  await db.collection('sellerstores').deleteMany({});
  await db.collection('marketplacelistings').insertOne({ coverAssetId: asset._id, status: 'published', deletedAt: null });
  assert.equal(await publicMarketingImageAccess(db, asset, fetcher), true, 'Listing marketing images use the same authoritative proof');
  await db.collection('marketplacelistings').updateOne({ coverAssetId: asset._id }, { $set: { restriction: { state: 'suspended' } } });
  assert.equal(await publicMarketingImageAccess(db, asset, fetcher), false);
});
