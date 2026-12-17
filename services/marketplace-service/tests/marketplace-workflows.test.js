import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { approvedSellerFixture } from '../../../tests/fixtures/approved-marketplace-seller.mjs';

const suffix = randomUUID().replaceAll('-', '');
process.env.NODE_ENV = 'test';
process.env.PORT = '5013';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.JWT_SECRET = 'quizfocus-marketplace-workflow-test-secret-minimum-32-bytes';
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/mcq_marketplace_workflow_${suffix}`;
process.env.MEDIA_DB_NAME = `mcq_media_workflow_${suffix}`;

const { app } = await import('../dist/server.js');
const { default: Listings } = await import('../dist/models/MarketplaceListing.model.js');
const { default: Revisions } = await import('../dist/models/MarketplaceListingRevision.model.js');

test('creator ownership, review, discovery, previews and checkout boundary', async t => {
  try { await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 2500 }); }
  catch { t.skip('MongoDB is unavailable'); return; }
  const db = mongoose.connection.db;
  const mediaDb = mongoose.connection.getClient().db(process.env.MEDIA_DB_NAME);
  const permissions = new Map();
  const permissionServer = http.createServer((req, res) => {
    const actor = jwt.verify((req.headers.authorization || '').replace(/^Bearer /, ''), process.env.JWT_SECRET);
    const allowed = permissions.get(actor.id);
    res.writeHead(allowed ? 200 : 403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(allowed ? { success: true, data: { actorId: actor.id, permissions: allowed } }
      : { success: false, message: 'No admin membership' }));
  });
  await new Promise(resolve => permissionServer.listen(0, '127.0.0.1', resolve));
  process.env.ADMIN_SERVICE_URL = `http://127.0.0.1:${permissionServer.address().port}`;
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1/marketplace`;
  t.after(async () => {
    await new Promise(resolve => permissionServer.close(resolve));
    await new Promise(resolve => server.close(resolve));
    await db.dropDatabase();
    await mediaDb.dropDatabase();
    await mongoose.disconnect();
  });
  const creator = new mongoose.Types.ObjectId();
  const stranger = new mongoose.Types.ObjectId();
  const claimer = new mongoose.Types.ObjectId();
  const admin = new mongoose.Types.ObjectId();
  const quizId = new mongoose.Types.ObjectId();
  const assetId = randomUUID();
  await db.collection('users').insertMany([
    { _id: creator, username: 'testcreator', isActive: true, tokenVersion: 0 },
    { _id: stranger, username: 'stranger', isActive: true, tokenVersion: 0 },
    { _id: claimer, username: 'claimer', isActive: true, tokenVersion: 0 },
    { _id: admin, username: 'reviewer', role: 'admin', isActive: true, tokenVersion: 0 },
  ]);
  await approvedSellerFixture(db, creator, admin);
  await approvedSellerFixture(db, stranger, admin);
  await db.collection('quizzes').insertOne({ _id: quizId, uploader: creator, questionCount: 4, title: 'Calculus quiz' });
  await db.collection('questions').insertOne({ quizId, questionText: 'Two plus two?', options: [
    { text: 'Four', isCorrect: true }, { text: 'Five', isCorrect: false } ], correctAnswer: 0, explanation: 'Private explanation' });
  await mediaDb.collection('mediaassets').insertOne({ _id: assetId, ownerId: creator.toString(), purpose: 'educational-resource',
    status: 'ready', originalName: 'notes.pdf', deletedAt: null, metadata: { detectedType: 'pdf', pageCount: 2 },
    previewRef: { artifact: { previewData: { pdf: { pages: [{ pageNumber: 1, textSnippet: 'Sample', watermark: 'PREVIEW' }] } } } } });
  await Listings.init();

  const token = (user, role = 'user') => jwt.sign({ id: user.toString(), role, tokenVersion: 0 }, process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '1h' });
  const request = async (path, method = 'GET', body, user, role) => {
    const response = await fetch(`${base}${path}`, { method, headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(user ? { authorization: `Bearer ${token(user, role)}` } : {}),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, cacheControl: response.headers.get('cache-control'), body: await response.json() };
  };
  const payload = { title: 'Calculus practice pack', description: 'Study questions and notes', category: 'Math',
    subject: 'Calculus', difficulty: 'Intermediate', tags: ['calculus'], price: 0, currency: 'USD',
    previewPages: [{ assetId, pageNumber: 1, textSnippet: 'A creator-approved sample of the notes' }],
    contents: [{ contentType: 'quiz', contentId: quizId.toString() }, { contentType: 'educational_resource', contentId: assetId }] };

  assert.equal((await request('/listings', 'POST', payload)).status, 401);
  assert.equal((await request('/listings', 'POST', payload, stranger)).status, 403);
  for (const price of [null, true, false, [], ['0'], {}]) {
    assert.equal((await request('/listings', 'POST', { ...payload, price }, creator)).status, 400,
      'A malformed price cannot silently become a free or paid listing');
  }
  assert.equal((await request('/listings', 'POST', { ...payload, contents: [] }, creator)).status, 400);
  assert.equal((await request('/listings', 'POST', { ...payload,
    previewPages: [{ assetId: randomUUID(), pageNumber: 1, textSnippet: 'Wrong file' }] }, creator)).status, 400);
  assert.equal((await request('/listings', 'POST', { ...payload,
    previewPages: [{ assetId, pageNumber: 3, textSnippet: 'Too many' },
      { assetId, pageNumber: 3, textSnippet: 'Duplicate' }] }, creator)).status, 400);
  assert.equal((await request('/listings', 'POST', { ...payload,
    previewPages: [{ assetId, pageNumber: 3, textSnippet: 'Unavailable page' }] }, creator)).status, 400);
  const created = await request('/listings', 'POST', payload, creator);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const listingId = created.body.data.listing.listingId;
  assert.equal(created.body.data.listing.contentType, 'bundle');
  assert.equal((await request('/catalog')).body.data.pagination.total, 0);
  assert.equal((await request(`/listings/${listingId}`)).status, 404);
  assert.equal((await request(`/listings/${listingId}`, 'PATCH', { title: 'Theft' }, stranger)).status, 404);
  assert.equal((await request(`/listings/${listingId}/transition`, 'POST', { status: 'published' }, creator)).status, 403);
  assert.equal((await request(`/listings/${listingId}/transition`, 'POST', { status: 'pending_review' }, creator)).status, 200);
  assert.equal((await request('/review/queue', 'GET', undefined, creator)).status, 403);
  permissions.set(stranger.toString(), ['manage_content']);
  assert.equal((await request('/review/queue', 'GET', undefined, stranger)).status, 200);
  assert.equal((await request('/review/sellers', 'GET', undefined, stranger)).status, 403);
  permissions.set(stranger.toString(), ['manage_reports']);
  assert.equal((await request('/review/queue', 'GET', undefined, stranger)).status, 403);
  permissions.delete(stranger.toString());
  assert.equal((await request('/review/queue', 'GET', undefined, admin, 'admin')).body.data.items.length, 1);
  const reviewDetail = await request(`/review/${listingId}`, 'GET', undefined, admin, 'admin');
  assert.equal(reviewDetail.status, 200);
  assert.equal(reviewDetail.body.data.listing.previews[1].preview.pdf.pages[0].textSnippet,
    'A creator-approved sample of the notes');
  assert.equal((await request(`/review/${listingId}`, 'POST', { decision: 'approve' }, stranger)).status, 403);
  await db.collection('users').updateOne({ _id: creator }, { $set: { isSuspended: true } });
  assert.equal((await request(`/review/${listingId}`, 'POST', { decision: 'approve' }, admin, 'admin')).status, 403);
  await db.collection('users').updateOne({ _id: creator }, { $set: { isSuspended: false } });
  const review = await request(`/review/${listingId}`, 'POST', { decision: 'approve' }, admin, 'admin');
  assert.equal(review.status, 200, JSON.stringify(review.body));
  const catalog = await request('/catalog?q=Calculus&contentType=bundle&priceType=free&difficulty=Intermediate');
  assert.equal(catalog.body.data.pagination.total, 1, JSON.stringify(catalog.body));
  assert.equal(catalog.cacheControl, 'no-store');
  assert.equal(catalog.body.data.items[0].authorName, 'testcreator');
  assert.equal((await request('/catalog?contentType=pdf')).body.data.pagination.total, 0);
  const details = await request(`/listings/${listingId}`);
  assert.equal(details.status, 200);
  assert.equal(details.cacheControl, 'no-store');
  assert.equal(details.body.data.listing.previews.length, 2);
  assert.equal(details.body.data.listing.previews[1].preview.pdf.pages[0].textSnippet,
    'A creator-approved sample of the notes');
  assert.equal(JSON.stringify(details.body).includes('correctAnswer'), false);
  assert.equal(JSON.stringify(details.body).includes('Private explanation'), false);
  assert.equal(JSON.stringify(details.body).includes('sourcePath'), false);
  assert.equal(JSON.stringify(details.body).includes(quizId.toString()), false);
  assert.equal((await request(`/listings/${listingId}/preview`, 'GET', undefined, claimer)).status, 403);
  const claim = await request(`/listings/${listingId}/claim`, 'POST', {}, claimer);
  assert.equal(claim.status, 200, JSON.stringify(claim.body));
  assert.equal(claim.body.data.access.canView, true);
  assert.equal((await request(`/listings/${listingId}/claim`, 'POST', {}, claimer)).status, 200);
  assert.equal(await db.collection('marketplaceentitlements').countDocuments({ userId: claimer }), 1);
  const personalized = await request(`/listings/${listingId}/preview`, 'GET', undefined, claimer);
  assert.equal(personalized.status, 200);
  assert.equal(personalized.body.data.previews[1].preview.pdf.pages[0].watermark, 'Licensed to claimer');
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, claimer)).body.data.contents.length, 2);
  await db.collection('users').updateOne({ _id: creator }, { $set: { isSuspended: true } });
  assert.equal((await request('/catalog?q=Calculus')).body.data.pagination.total, 0);
  assert.equal((await request(`/listings/${listingId}`)).status, 404);
  assert.equal((await request(`/listings/${listingId}/related`)).status, 404);
  assert.equal((await request(`/listings/${listingId}/claim`, 'POST', {}, stranger)).status, 404);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, stranger)).status, 404);
  assert.equal((await request(`/listings/${listingId}/preview`, 'GET', undefined, stranger)).status, 404);
  assert.equal((await request(`/listings/${listingId}`, 'GET', undefined, claimer)).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, claimer)).body.data.access.canView, true);
  assert.equal((await request(`/listings/${listingId}/preview`, 'GET', undefined, claimer)).status, 200);
  await db.collection('users').updateOne({ _id: creator }, { $set: { isSuspended: false, isPrivate: true } });
  assert.equal((await request('/catalog?q=Calculus')).body.data.pagination.total, 0);
  assert.equal((await request(`/listings/${listingId}`)).status, 404);
  await db.collection('users').updateOne({ _id: creator }, { $set: { isPrivate: false, 'preferences.searchDiscovery': false } });
  assert.equal((await request('/catalog?q=Calculus')).body.data.pagination.total, 0);
  await db.collection('users').updateOne({ _id: creator }, { $set: { 'preferences.searchDiscovery': true } });
  assert.equal((await request('/catalog?q=Calculus')).body.data.pagination.total, 1);
  const hiddenRelatedId = new mongoose.Types.ObjectId();
  await db.collection('marketplacelistings').insertOne({ _id: hiddenRelatedId, sellerId: stranger,
    title: 'Hidden calculus notes', description: 'Private creator', slug: `hidden-related-${suffix}`,
    status: 'published', price: 0, currency: 'USD', contentType: 'quiz', category: 'Math',
    tags: ['calculus'], publishedAt: new Date() });
  await db.collection('users').updateOne({ _id: stranger }, { $set: { isPrivate: true } });
  const related = await request(`/listings/${listingId}/related`);
  assert.equal(related.status, 200);
  assert.equal(related.cacheControl, 'no-store');
  assert.equal(related.body.data.items.some(item => item.listingId === hiddenRelatedId.toString()), false);
  await db.collection('marketplaceentitlements').updateOne({ userId: claimer }, { $set: { validUntil: new Date(Date.now() - 1000) } });
  assert.equal((await request('/entitlements?status=active', 'GET', undefined, claimer)).body.data.pagination.total, 0);
  const expiredLibrary = (await request('/entitlements?status=expired', 'GET', undefined, claimer)).body.data;
  assert.equal(expiredLibrary.pagination.total, 1);
  assert.equal(expiredLibrary.entitlements[0].status, 'expired');
  assert.equal((await request('/entitlements?status=expired', 'GET', undefined, stranger)).body.data.pagination.total, 0);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, claimer)).body.data.access.state, 'expired');
  assert.equal((await request(`/listings/${listingId}/preview`, 'GET', undefined, claimer)).status, 403);
  await db.collection('marketplaceentitlements').updateOne({ userId: claimer }, { $set: { status: 'revoked', validUntil: null } });
  assert.equal((await request('/entitlements?status=expired', 'GET', undefined, claimer)).body.data.pagination.total, 0);
  assert.equal((await request('/entitlements?status=revoked', 'GET', undefined, claimer)).body.data.pagination.total, 1);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, claimer)).body.data.access.state, 'revoked');
  assert.equal((await request(`/listings/${listingId}/claim`, 'POST', {}, claimer)).status, 403);
  assert.equal((await request('/checkout', 'POST', { listingId }, creator)).status, 503);
  assert.equal((await request(`/listings/${listingId}/transition`, 'POST', { status: 'archived' }, creator)).status, 200);
  assert.equal((await request('/catalog')).body.data.pagination.total, 0);
  assert.equal((await request(`/listings/${listingId}/transition`, 'POST', { status: 'draft' }, creator)).status, 200);
  assert.ok((await db.collection('marketplacelistings').findOne({ _id: new mongoose.Types.ObjectId(listingId) })).publishedAt instanceof Date);
  await db.collection('marketplaceentitlements').insertOne({ listingId: new mongoose.Types.ObjectId(listingId), userId: stranger,
    contentRef: { contentType: 'quiz', contentId: quizId.toString() }, status: 'active' });
  assert.equal((await request(`/listings/${listingId}`, 'PATCH', { price: 9.99 }, creator)).status, 409);
  assert.equal((await request(`/listings/${listingId}`, 'PATCH', { description: 'Updated description' }, creator)).status, 200);
  await db.collection('users').updateOne({ _id: creator }, { $set: { tokenVersion: 1 } });
  assert.equal((await request('/creator/listings', 'GET', undefined, creator)).status, 401);
  assert.equal((await request(`/listings/${listingId}`, 'GET', undefined, creator)).status, 401);
  await db.collection('users').updateOne({ _id: creator }, { $set: { tokenVersion: 0 } });

  await db.collection('marketplacelistings').insertMany(Array.from({ length: 1000 }, (_, index) => ({
    sellerId: creator, title: `Batch listing ${index}`, description: 'Practice', slug: `batch-listing-${index}-${suffix}`,
    price: 0, currency: 'USD', isFree: true, status: 'published', contentType: 'quiz',
    category: 'Math', difficulty: 'Beginner', tags: ['batch'], publishedAt: new Date(Date.now() - index * 1000),
  })));
  const secondPage = await request('/catalog?tags=batch&limit=5&page=2&sortBy=latest');
  assert.equal(secondPage.status, 200, secondPage.body.message);
  assert.equal(secondPage.body.data.items.length, 5);
  assert.equal(secondPage.body.data.pagination.total, 1000);
  assert.equal(secondPage.body.data.pagination.hasNext, true);
  assert.equal((await request('/catalog?tags=batch&limit=500')).body.data.pagination.limit, 48);
  const audit = await db.collection('marketplaceauditlogs').find({ listingId: new mongoose.Types.ObjectId(listingId) }).toArray();
  assert.deepEqual(audit.map(event => event.action),
    ['created', 'transitioned', 'approved', 'free_claimed', 'transitioned', 'transitioned', 'edited']);

  // Flow 3: ownership-scoped filters, explicit edit versions and lifecycle preservation.
  const management = (await request('/creator/listings?status=published&page=2&limit=5', 'GET', undefined, creator)).body.data;
  assert.equal(management.items.length, 5);
  assert.equal(management.pagination.total, 1000);
  assert.equal(management.pagination.hasNext, true);
  assert.ok(management.items.every(item => item.status === 'published'));
  assert.deepEqual((await request('/creator/listings?status=published', 'GET', undefined, stranger)).body.data.items.map(item => item.listingId),
    [hiddenRelatedId.toString()]);
  assert.equal((await request('/creator/listings?status=bogus', 'GET', undefined, creator)).status, 400);
  const ownedDrafts = (await request('/creator/listings?status=draft', 'GET', undefined, creator)).body.data.items;
  assert.equal(ownedDrafts.find(item => item.listingId === listingId).termsLocked, true);

  const editable = (await request('/listings', 'POST', payload, creator)).body.data.listing;
  const editPath = `/listings/${editable.listingId}`;
  for (const price of [null, true, false, [], ['0'], {}]) {
    assert.equal((await request(editPath, 'PATCH', { price, expectedVersion: editable.version }, creator)).status, 400);
  }
  const unchangedAfterInvalid = (await request(`/creator/listings/${editable.listingId}`, 'GET', undefined, creator)).body.data.listing;
  assert.equal(unchangedAfterInvalid.price, editable.price);
  assert.equal(unchangedAfterInvalid.version, editable.version);
  const parallelEdits = await Promise.all(['One', 'Two'].map(value => request(editPath, 'PATCH', {
    description: `Concurrent edit ${value}`, expectedVersion: editable.version,
  }, creator)));
  assert.deepEqual(parallelEdits.map(result => result.status).sort(), [200, 409]);
  let current = parallelEdits.find(result => result.status === 200).body.data.listing;
  assert.equal((await request(editPath, 'PATCH', { description: 'Stale overwrite', expectedVersion: editable.version }, creator)).status, 409);
  assert.equal((await request(editPath, 'PATCH', { expectedVersion: 'invalid' }, creator)).status, 400);
  current = (await request(editPath, 'PATCH', { price: 12.5, previewPages: [], expectedVersion: current.version }, creator)).body.data.listing;
  assert.equal(current.price, 12.5);
  assert.deepEqual(current.previewPages, []);
  const race = await Promise.all([
    request(editPath + '/transition', 'POST', { status: 'pending_review', expectedVersion: current.version }, creator),
    request(editPath, 'PATCH', { description: 'Review race', expectedVersion: current.version }, creator),
  ]);
  assert.deepEqual(race.map(result => result.status).sort(), [200, 409]);
  current = race.find(result => result.status === 200).body.data.listing;
  if (current.status === 'draft') current = (await request(editPath + '/transition', 'POST', {
    status: 'pending_review', expectedVersion: current.version,
  }, creator)).body.data.listing;
  const revision = await db.collection('marketplacelistingrevisions').findOne({
    listingId: new mongoose.Types.ObjectId(editable.listingId), revisionNumber: current.currentRevision,
  });
  assert.equal(revision.snapshot.contents.length, 2);
  assert.equal(revision.snapshot.price, 12.5);
  assert.equal(revision.snapshot.licenseType, 'single_user');
  assert.equal(await db.collection('marketplacelistingrevisions').countDocuments({ listingId: new mongoose.Types.ObjectId(editable.listingId) }), 1);
  assert.equal((await request(editPath, 'PATCH', { description: 'Unreviewed', expectedVersion: current.version }, creator)).status, 409);
  assert.equal((await request(editPath, 'DELETE', { expectedVersion: current.version }, creator)).status, 409);
  assert.equal((await request(`/review/${editable.listingId}`, 'POST', { decision: 'approve', expectedVersion: editable.version }, admin)).status, 409);
  current = (await request(editPath + '/transition', 'POST', { status: 'draft', expectedVersion: current.version }, creator)).body.data.listing;

  assert.equal((await request(editPath, 'DELETE', { expectedVersion: current.version }, stranger)).status, 404);
  assert.equal((await request(editPath, 'DELETE', { expectedVersion: editable.version }, creator)).status, 409);
  assert.equal((await request(editPath, 'DELETE', { expectedVersion: current.version }, creator)).status, 200);
  assert.equal((await request(editPath, 'GET', undefined, creator)).status, 404);
  assert.equal((await request(editPath + '/access', 'GET', undefined, creator)).status, 404);
  assert.equal((await request(editPath, 'PATCH', { title: 'Resurrection' }, creator)).status, 404);
  assert.ok((await db.collection('marketplacelistings').findOne({ _id: new mongoose.Types.ObjectId(editable.listingId) })).deletedAt instanceof Date);
  assert.ok(await db.collection('quizzes').findOne({ _id: quizId }));
  assert.ok(await mediaDb.collection('mediaassets').findOne({ _id: assetId }));
  assert.ok(await db.collection('marketplaceauditlogs').findOne({ listingId: new mongoose.Types.ObjectId(editable.listingId), action: 'draft_deleted' }));
  assert.equal((await request('/creator/listings?status=draft', 'GET', undefined, creator)).body.data.items.some(item => item.listingId === editable.listingId), false);

  // Buyer access follows existing licenses, even while the owner archives/restores/revises.
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, stranger)).body.data.access.canView, true);
  assert.equal((await request(`/listings/${listingId}`, 'DELETE', {}, creator)).status, 409);
  await request(`/listings/${listingId}/transition`, 'POST', { status: 'pending_review' }, creator);
  assert.equal((await request(`/review/${listingId}`, 'POST', { decision: 'approve' }, admin)).status, 200);
  assert.equal((await request(`/listings/${listingId}/transition`, 'POST', { status: 'archived' }, creator)).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, stranger)).body.data.access.canView, true);
  assert.equal((await request(`/listings/${listingId}/transition`, 'POST', { status: 'published' }, creator)).status, 403);
  assert.equal((await request(`/listings/${listingId}/transition`, 'POST', { status: 'draft' }, creator)).status, 200);
  assert.equal((await request(`/listings/${listingId}/access`, 'GET', undefined, stranger)).body.data.access.canView, true);
  assert.equal((await request(`/listings/${listingId}`, 'DELETE', {}, creator)).status, 409);

  const orderedDraft = (await request('/listings', 'POST', payload, creator)).body.data.listing;
  await db.collection('marketplaceorders').insertOne({ listingId: new mongoose.Types.ObjectId(orderedDraft.listingId), status: 'cancelled' });
  assert.equal((await request(`/listings/${orderedDraft.listingId}`, 'DELETE', {}, creator)).status, 409);

  const raceDraft = (await request('/listings', 'POST', payload, creator)).body.data.listing;
  const acquisitionPath = `/listings/${raceDraft.listingId}`;
  await request(acquisitionPath + '/transition', 'POST', { status: 'pending_review' }, creator);
  const offered = (await request(`/review/${raceDraft.listingId}`, 'POST', { decision: 'approve' }, admin)).body.data.listing;
  const acquisitionRace = await Promise.all([
    request(acquisitionPath + '/transition', 'POST', { status: 'archived', expectedVersion: offered.version }, creator),
    request(acquisitionPath + '/claim', 'POST', {}, stranger),
  ]);
  assert.equal(acquisitionRace.filter(result => result.status === 200).length, 1);
  assert.ok(acquisitionRace.every(result => [200, 404, 409].includes(result.status)));
  if (acquisitionRace[1].status === 200) {
    const frozen = await db.collection('marketplacelistings').findOne({ _id: new mongoose.Types.ObjectId(raceDraft.listingId) });
    assert.ok(frozen.termsLockedAt instanceof Date);
    await request(acquisitionPath + '/transition', 'POST', { status: 'archived' }, creator);
    await request(acquisitionPath + '/transition', 'POST', { status: 'draft' }, creator);
    assert.equal((await request(acquisitionPath, 'PATCH', { licenseType: 'team' }, creator)).status, 409);
    assert.equal((await request(acquisitionPath + '/access', 'GET', undefined, stranger)).body.data.access.canView, true);
  } else {
    assert.equal(await db.collection('marketplaceentitlements').countDocuments({ listingId: new mongoose.Types.ObjectId(raceDraft.listingId) }), 0);
  }

  // A lost revision write must be recoverable without duplicate revisions or audits.
  const interrupted = (await request('/listings', 'POST', payload, creator)).body.data.listing;
  const submissionPath = `/listings/${interrupted.listingId}/transition`;
  const writeRevision = Revisions.updateOne;
  Revisions.updateOne = () => { throw new Error('Injected revision storage outage'); };
  try {
    assert.equal((await request(submissionPath, 'POST', { status: 'pending_review' }, creator)).status, 500);
  } finally { Revisions.updateOne = writeRevision; }
  assert.equal((await request(submissionPath, 'POST', { status: 'pending_review' }, creator)).status, 200);
  assert.equal((await request(submissionPath, 'POST', { status: 'pending_review' }, creator)).status, 200);
  const interruptedId = new mongoose.Types.ObjectId(interrupted.listingId);
  assert.equal(await db.collection('marketplacelistingrevisions').countDocuments({ listingId: interruptedId }), 1);
  assert.equal(await db.collection('marketplaceauditlogs').countDocuments({ listingId: interruptedId, action: 'transitioned' }), 1);

  // Organizations reuse the authenticated seller and must be verified before review.
  const profilePath = '/seller/profile';
  assert.equal((await request(profilePath, 'GET', undefined, creator)).body.data.profile.accountType, 'creator');
  assert.equal((await request(profilePath, 'PUT',
    { accountType: 'organization', organizationName: 'Learning Academy', status: 'verified' }, creator)).status, 400);
  const organization = { accountType: 'organization', organizationName: 'Learning Academy' };
  const registered = await request(profilePath, 'PUT', organization, creator);
  assert.equal(registered.status, 200, JSON.stringify(registered.body));
  assert.equal(registered.body.data.profile.status, 'pending');
  assert.equal(JSON.stringify(registered.body).includes('payoutSettings'), false);
  const orgDraft = await request('/listings', 'POST', payload, creator);
  assert.equal(orgDraft.status, 201);
  assert.equal(orgDraft.body.data.listing.status, 'draft');
  const orgId = orgDraft.body.data.listing.listingId;
  const submitOrg = () => request(`/listings/${orgId}/transition`, 'POST', { status: 'pending_review' }, creator);
  assert.equal((await submitOrg()).status, 403);
  assert.equal((await request('/review/sellers', 'GET', undefined, creator)).status, 403);
  assert.equal((await request('/review/sellers', 'GET', undefined, admin, 'admin')).body.data.profiles.length, 1);
  assert.equal((await request('/review/sellers/' + creator, 'POST', { decision: 'verify' }, creator)).status, 403);
  const verificationVersion = (await db.collection('sellerprofiles').findOne({ userId: creator })).__v ?? 0;
  await request(profilePath, 'PUT', { ...organization, organizationName: 'Changed during review' }, creator);
  assert.equal((await request('/review/sellers/' + creator, 'POST', { decision: 'verify', expectedVersion: verificationVersion }, admin, 'admin')).status, 409);
  await request(profilePath, 'PUT', organization, creator);
  assert.equal((await request('/review/sellers/' + creator, 'POST', { decision: 'verify' }, admin, 'admin')).status, 200);
  assert.equal((await request('/review/sellers/' + creator, 'POST', { decision: 'verify' }, admin, 'admin')).status, 409);
  assert.equal((await request(profilePath, 'PUT', organization, creator)).body.data.profile.status, 'verified');
  assert.equal((await submitOrg()).status, 200);
  await request(profilePath, 'PUT', { ...organization, organizationName: 'Changed Organization' }, creator);
  assert.equal((await request(`/review/${orgId}`, 'POST', { decision: 'approve' }, admin, 'admin')).status, 403);
  assert.equal((await request('/review/sellers/' + creator, 'POST', { decision: 'verify' }, admin, 'admin')).status, 200);
  assert.equal((await request(`/review/${orgId}`, 'POST', { decision: 'approve' }, admin, 'admin')).status, 200);
  const shop = await request('/catalog?sellerId=' + creator.toString());
  assert.ok(shop.body.data.pagination.total > 0);
  assert.equal((await request('/catalog?sellerId=invalid')).status, 400);
  assert.equal((await request('/catalog?sellerId=' + stranger.toString())).body.data.pagination.total, 0);
  assert.equal((await request('/listings', 'POST', { ...payload, contents: [payload.contents[0], payload.contents[0]] }, creator)).status, 400);
  await db.collection('quizzes').updateOne({ _id: quizId }, { $set: { isChallenge: true } });
  assert.equal((await request('/listings', 'POST', payload, creator)).status, 400);
  await db.collection('quizzes').updateOne({ _id: quizId }, { $set: { isChallenge: false } });
  await db.collection('sellerprofiles').updateOne({ userId: creator }, { $set: { status: 'suspended' } });
  assert.equal((await request('/listings', 'POST', payload, creator)).status, 403);
  assert.equal((await request(profilePath, 'PUT', { accountType: 'creator' }, creator)).status, 403);
});
