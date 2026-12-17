import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { ApiClient } from '../e2e/helpers/api-client.js';
import { approvedSellerFixture } from '../fixtures/approved-marketplace-seller.mjs';
import { MarketplaceCatalogResponse, MarketplaceDetailsResponse, MarketplaceEntitlementsResponse } from '../../contracts/dist/v1/marketplace.js';

const require = createRequire(new URL('../../services/parser-service/package.json', import.meta.url));
const XLSX = require('xlsx');
const { MongoClient, ObjectId } = require('mongoose').mongo;

function samplePdf() {
  const text = 'BT /F1 12 Tf 50 700 Td (Public algebra practice preview) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length ' + text.length + ' >>\nstream\n' + text + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let source = '%PDF-1.4\n';
  const positions = [0];
  for (let i = 0; i < objects.length; i++) {
    positions.push(Buffer.byteLength(source));
    source += (i + 1) + ' 0 obj\n' + objects[i] + '\nendobj\n';
  }
  const xref = Buffer.byteLength(source);
  source += 'xref\n0 6\n0000000000 65535 f \n';
  for (const position of positions.slice(1)) source += String(position).padStart(10, '0') + ' 00000 n \n';
  return Buffer.from(source + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
}

test('real scanner, parser, media, quiz and marketplace preserve the creation and review workflow', { timeout: 240000 }, async t => {
  assert.ok(process.env.CLAMSCAN_PATH && process.env.CLAMSCAN_DATABASE_PATH,
    'Configure a real ClamAV scanner and official signatures before running this suite.');
  const uri = process.env.MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());
  const creator = new ApiClient(), stranger = new ApiClient(), admin = new ApiClient();
  const [owner, outsider, reviewer] = await Promise.all([
    creator.registerTestUser('marketplace_creator'), stranger.registerTestUser('marketplace_stranger'),
    admin.registerTestUser('marketplace_reviewer'),
  ]);
  await mongo.db().collection('users').updateOne({ _id: new ObjectId(reviewer.userId) }, { $set: { role: 'admin' } });
  await approvedSellerFixture(mongo.db(), new ObjectId(owner.userId), new ObjectId(reviewer.userId));

  const upload = async (filename, mimeType, bytes, terminal = 'ready') => {
    const start = await creator.post('/api/v1/media/assets/initiate', {
      filename, mimeType, fileSize: bytes.length, checksumSha256: createHash('sha256').update(bytes).digest('hex'),
    }, { expectedStatus: 201 });
    const grant = start.data.data;
    const response = await fetch(creator.baseUrl + grant.uploadUrl, {
      method: 'POST', headers: { Authorization: 'Bearer ' + creator.token, 'x-upload-token': grant.uploadToken,
        'Content-Type': 'application/octet-stream', 'x-filename': filename }, body: bytes,
    });
    const uploaded = await response.json();
    assert.equal(response.status, 200, JSON.stringify(uploaded));
    if (uploaded.data.duplicate) return uploaded.data;
    for (let i = 0; i < 120; i++) {
      const status = (await creator.get('/api/v1/media/assets/' + grant.assetId + '/status',
        { expectedStatus: 200 })).data.data.asset;
      if (['ready', 'failed', 'quarantined', 'rejected'].includes(status.status)) {
        assert.ok((Array.isArray(terminal) ? terminal : [terminal]).includes(status.status), JSON.stringify(status));
        return { assetId: grant.assetId, ...status };
      }
      await delay(500);
    }
    assert.fail('Resource processing never reached its expected terminal state.');
  };
  const csvBytes = Buffer.from('question,answer,explanation\nTwo plus two?,Four,private answer key\n');
  const csv = await upload('algebra.csv', 'text/csv', csvBytes);
  const duplicate = await upload('algebra-copy.csv', 'text/csv', csvBytes);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.assetId, csv.assetId);
  const pdf = await upload('algebra.pdf', 'application/pdf', samplePdf());
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Question', 'Answer'], ['Two plus two?', 'Four']]), 'Practice');
  const sheet = await upload('algebra.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  const bank = await upload('algebra.json', 'application/json', Buffer.from(JSON.stringify({ questions: [
    { prompt: 'Two plus two?', options: ['Four', 'Five'], correctAnswer: 0, explanation: 'private answer key' },
  ] })));
  await upload('malformed.pdf', 'application/pdf', Buffer.from('This file has no PDF header.'), 'rejected');
  const eicar = 'X5O!P%@AP[4' + String.fromCharCode(92) + 'PZX54(P^)7CC)7}' +
    '$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
  const malware = await upload('antivirus-test.csv', 'text/csv', Buffer.from(eicar), ['quarantined', 'failed']);
  if (malware.status === 'failed') {
    assert.equal(malware.failureCode, 'MALWARE_SCAN_UNAVAILABLE');
    // Host antivirus can block ClamAV from reading an infected file.
    assert.equal(malware.preview, null);
    assert.deepEqual(malware.metadata, {});
  }
  await stranger.get('/api/v1/media/assets/' + csv.assetId + '/status', { expectedStatus: 404 });
  const quiz = await creator.post('/api/v1/quiz/manual', { title: 'Creator marketplace MCQ', questions: [{
    questionType: 'multiple_choice', questionText: 'Two plus two?', correctAnswer: 'A',
    options: [{ label: 'A', text: 'Four', isCorrect: true }, { label: 'B', text: 'Five' }],
  }] }, { expectedStatus: 201 });
  const quizId = quiz.data.data.quizId;
  const contents = [{ contentType: 'quiz', contentId: quizId },
    ...[csv, pdf, sheet, bank].map(asset => ({ contentType: 'educational_resource', contentId: asset.assetId }))];
  const body = { title: 'Creator algebra bundle', description: 'Practice questions and study resources',
    price: 0, currency: 'USD', licenseType: 'single_user', contents };
  await creator.post('/api/v1/marketplace/listings', { ...body,
    contents: [{ contentType: 'educational_resource', contentId: malware.assetId }] }, { expectedStatus: 403 });
  await stranger.post('/api/v1/marketplace/listings', body, { expectedStatus: 403 });
  const draft = (await creator.post('/api/v1/marketplace/listings', body, { expectedStatus: 201 })).data.data.listing;
  assert.equal(draft.status, 'draft');
  assert.equal(draft.contentType, 'bundle');
  await stranger.get('/api/v1/marketplace/listings/' + draft.listingId, { expectedStatus: 404 });
  await creator.post('/api/v1/marketplace/listings/' + draft.listingId + '/transition', { status: 'published' }, { expectedStatus: 403 });
  await creator.post('/api/v1/marketplace/listings/' + draft.listingId + '/transition', { status: 'pending_review' }, { expectedStatus: 200 });
  await creator.post('/api/v1/marketplace/review/' + draft.listingId, { decision: 'approve' }, { expectedStatus: 403 });
  await admin.post('/api/v1/marketplace/review/' + draft.listingId, { decision: 'approve' }, { expectedStatus: 200 });
  const details = await stranger.get('/api/v1/marketplace/listings/' + draft.listingId, { expectedStatus: 200 });
  const publicJson = JSON.stringify(details.data);
  MarketplaceDetailsResponse.parse(details.data);
  assert.doesNotMatch(publicJson, /private answer key|correctAnswer|sourcePath|uploadToken/);
  const catalog = await stranger.get('/api/v1/marketplace/catalog?sellerId=' + owner.userId, { expectedStatus: 200 });
  MarketplaceCatalogResponse.parse(catalog.data);
  assert.equal(catalog.data.data.items.length, 1);
  // Management uses the same gateway, licenses and source records after publication.
  const listingPath = '/api/v1/marketplace/listings/' + draft.listingId;
  const sheetPath = `/api/v1/media/assets/${sheet.assetId}/spreadsheet?listingId=${draft.listingId}`;
  await stranger.get(sheetPath, { expectedStatus: 403 });
  await stranger.get('/api/v1/quiz/' + quizId, { expectedStatus: 403 });
  await stranger.post(listingPath + '/claim', {}, { expectedStatus: 200 });
  await stranger.post(listingPath + '/claim', {}, { expectedStatus: 200 });
  assert.equal(await mongo.db().collection('marketplaceentitlements').countDocuments({
    userId: new ObjectId(outsider.userId), listingId: new ObjectId(draft.listingId),
  }), 1);
  const libraryResponse = await stranger.get('/api/v1/marketplace/entitlements?status=active', { expectedStatus: 200 });
  MarketplaceEntitlementsResponse.parse(libraryResponse.data);
  const library = libraryResponse.data.data;
  assert.equal(library.entitlements[0].listingId, draft.listingId);
  assert.equal(library.entitlements[0].status, 'active');
  const workbookView = await stranger.get(sheetPath, { expectedStatus: 200 });
  assert.equal(workbookView.data.data.rows[0][1], 'Four');
  const csvView = await stranger.get(`/api/v1/media/assets/${csv.assetId}/spreadsheet?listingId=${draft.listingId}`, { expectedStatus: 200 });
  assert.equal(csvView.data.data.rows[0][2], 'private answer key');
  assert.doesNotMatch(JSON.stringify(csvView.data), /sourcePath|x-parser-job-token/);
  await stranger.get('/api/v1/quiz/' + quizId, { expectedStatus: 200 });
  await stranger.post('/api/v1/attempts/start', { quizId }, { expectedStatus: 201 });
  const pdfAccess = (await stranger.get(`/api/v1/media/assets/${pdf.assetId}/access?listingId=${draft.listingId}`, { expectedStatus: 200 })).data.data;
  const pdfContent = await stranger.get(pdfAccess.accessUrl, { expectedStatus: 200 });
  assert.match(String(pdfContent.data), /^%PDF-/);
  await stranger.get(`/api/v1/media/assets/${pdf.assetId}/access?listingId=${draft.listingId}&download=1`, { expectedStatus: 403 });
  // Administrative restrictions must reach the actual Quiz/Attempt and Media/Parser boundaries.
  const restrictionsPath = '/api/v1/marketplace/moderation/listings/' + draft.listingId;
  let ownedForModeration = (await creator.get('/api/v1/marketplace/creator/listings/' + draft.listingId, { expectedStatus: 200 })).data.data.listing;
  const suspended = (await admin.post(restrictionsPath, { action: 'suspend', reason: 'Investigating listing rights', category: 'copyright',
    expectedVersion: ownedForModeration.version }, { expectedStatus: 200 })).data.data.listing;
  await stranger.get(sheetPath, { expectedStatus: 200 });
  await stranger.get('/api/v1/quiz/' + quizId, { expectedStatus: 200 });
  const takenDown = (await admin.post(restrictionsPath, { action: 'takedown', reason: 'Rights investigation requires access hold', category: 'copyright',
    expectedVersion: suspended.version }, { expectedStatus: 200 })).data.data.listing;
  await stranger.get(sheetPath, { expectedStatus: 403 });
  await stranger.get(pdfAccess.accessUrl, { expectedStatus: 403 });
  await stranger.get('/api/v1/quiz/' + quizId, { expectedStatus: 403 });
  await stranger.post('/api/v1/attempts/start', { quizId }, { expectedStatus: 403 });
  const heldLibrary = (await stranger.get('/api/v1/marketplace/entitlements', { expectedStatus: 200 })).data.data.entitlements;
  assert.equal(heldLibrary.find(item => item.listingId === draft.listingId).availability, 'taken_down');
  await admin.post(restrictionsPath, { action: 'reinstate', reason: 'Rights verified', category: 'copyright',
    expectedVersion: takenDown.version }, { expectedStatus: 200 });
  await stranger.get(sheetPath, { expectedStatus: 200 });
  await stranger.get('/api/v1/quiz/' + quizId, { expectedStatus: 200 });
  let managed = (await creator.get('/api/v1/marketplace/creator/listings?status=published&limit=5', { expectedStatus: 200 })).data.data;
  assert.equal(managed.items[0].termsLocked, true);
  let listing = (await creator.post(listingPath + '/transition', {
    status: 'archived', expectedVersion: managed.items[0].version,
  }, { expectedStatus: 200 })).data.data.listing;
  assert.equal((await stranger.get(listingPath + '/access', { expectedStatus: 200 })).data.data.access.canView, true);
  assert.equal((await stranger.get(sheetPath, { expectedStatus: 200 })).data.data.assetId, sheet.assetId);
  const libraryEntry = `/api/v1/media/educational-assets/${sheet.assetId}/library-entry`;
  await stranger.delete(libraryEntry, { expectedStatus: 404 });
  for (let repeat = 0; repeat < 2; repeat++) {
    const removed = await creator.delete(libraryEntry, { expectedStatus: 200 });
    assert.deepEqual(removed.data.data, { assetId: sheet.assetId, hidden: true, sourcePreserved: true });
  }
  assert.ok(!(await creator.get('/api/v1/media/educational-assets', { expectedStatus: 200 })).data.data.items.some(item => item.assetId === sheet.assetId));
  assert.equal((await stranger.get(sheetPath, { expectedStatus: 200 })).data.data.assetId, sheet.assetId);
  assert.equal((await stranger.get(listingPath + '/access', { expectedStatus: 200 })).data.data.access.canView, true);
  await creator.post(libraryEntry + '/restore', {}, { expectedStatus: 200 });
  assert.ok((await creator.get('/api/v1/media/educational-assets', { expectedStatus: 200 })).data.data.items.some(item => item.assetId === sheet.assetId));
  listing = (await creator.post(listingPath + '/transition', { status: 'draft', expectedVersion: listing.version },
    { expectedStatus: 200 })).data.data.listing;
  await creator.patch(listingPath, { price: 9, expectedVersion: listing.version }, { expectedStatus: 409 });
  listing = (await creator.patch(listingPath, { description: 'Updated public presentation', expectedVersion: listing.version },
    { expectedStatus: 200 })).data.data.listing;
  await creator.delete(listingPath, { body: { expectedVersion: listing.version }, expectedStatus: 409 });
  assert.equal((await stranger.get(listingPath + '/access', { expectedStatus: 200 })).data.data.access.canView, true);
  const removable = (await creator.post('/api/v1/marketplace/listings', { ...body, title: 'Unpublished removable draft' },
    { expectedStatus: 201 })).data.data.listing;
  const removablePath = '/api/v1/marketplace/listings/' + removable.listingId;
  await stranger.delete(removablePath, { body: { expectedVersion: removable.version }, expectedStatus: 404 });
  await creator.delete(removablePath, { body: { expectedVersion: removable.version }, expectedStatus: 200 });
  await creator.get(removablePath, { expectedStatus: 404 });
  assert.ok(await mongo.db().collection('quizzes').findOne({ _id: new ObjectId(quizId) }));
  assert.ok(await mongo.db().collection('mediaassets').findOne({ _id: csv.assetId, status: 'ready' }));
  assert.equal(await mongo.db().collection('mediaassets').countDocuments({
    ownerId: owner.userId, status: 'ready', fileHash: createHash('sha256').update(csvBytes).digest('hex'),
  }), 1);
  assert.notEqual(owner.userId, outsider.userId);
  const entitlement = { userId: new ObjectId(outsider.userId), listingId: new ObjectId(draft.listingId) };
  await mongo.db().collection('marketplaceentitlements').updateOne(entitlement, { $set: { validUntil: new Date(Date.now() - 1000) } });
  await stranger.get(sheetPath, { expectedStatus: 403 });
  await stranger.get('/api/v1/quiz/' + quizId, { expectedStatus: 403 });
  await stranger.get(pdfAccess.accessUrl, { expectedStatus: 403 });
  assert.equal((await stranger.get('/api/v1/marketplace/entitlements?status=expired', { expectedStatus: 200 })).data.data.pagination.total, 1);
  await mongo.db().collection('marketplaceentitlements').updateOne(entitlement, { $set: { status: 'revoked', validUntil: null } });
  await stranger.get(sheetPath, { expectedStatus: 403 });
  assert.equal((await stranger.get('/api/v1/marketplace/entitlements?status=revoked', { expectedStatus: 200 })).data.data.pagination.total, 1);
});
