/** Read-only verification of the real local sample inventory and source files. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildSamples, SAMPLE_BATCH, statuses } from './content.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../services/auth-service/package.json', import.meta.url));
const dotenv = require('dotenv');
const { MongoClient, ObjectId } = require('mongoose').mongo;
const auth = dotenv.parse(await readFile(path.join(root, 'services/auth-service/.env')));
const media = dotenv.parse(await readFile(path.join(root, 'services/media-service/.env')));
const ownerName = process.argv[process.argv.indexOf('--owner') + 1];
assert.ok(process.argv.includes('--owner') && ownerName, 'Specify --owner <local username>.');
for (const uri of [auth.MONGO_URI, media.MONGO_URI]) assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(uri).hostname));
const main = new MongoClient(auth.MONGO_URI), files = new MongoClient(media.MONGO_URI);
try {
  await Promise.all([main.connect(), files.connect()]);
  const db = main.db(), mediaDb = files.db();
  const owner = await db.collection('users').findOne({ username: ownerName });
  assert.ok(owner);
  const batch = await db.collection('marketplacesamplebatches').findOne({ _id: `${SAMPLE_BATCH}:${ownerName}`, ownerId: String(owner._id) });
  assert.ok(batch);
  const listings = await db.collection('marketplacelistings').find({ sellerId: owner._id, tags: SAMPLE_BATCH, deletedAt: null }).toArray();
  assert.equal(listings.length, 100);
  const byStatus = {}, byFormat = {}, byCategory = {}, statusChanges = [];
  const specs = buildSamples();
  for (const listing of listings) {
    const spec = specs.find(item => listing.slug === `${item.key}-${String(owner._id).slice(-6)}`);
    assert.ok(spec);
    const seeded = await db.collection('marketplaceauditlogs').findOne({ listingId: listing._id, action: 'sample_seeded', toStatus: spec.status });
    assert.ok(seeded, 'Original fixture status must match the sample plan.');
    if (listing.status !== spec.status) {
      const transition = await db.collection('marketplaceauditlogs').findOne({ listingId: listing._id, action: 'transitioned', toStatus: listing.status });
      assert.ok(transition, 'A changed fixture status must have a real application transition audit.');
      statusChanges.push({ title: listing.title, seededStatus: spec.status, currentStatus: listing.status });
    }
    assert.match(listing.title, /^\[Sample \d{3}\]/);
    byStatus[listing.status] = (byStatus[listing.status] || 0) + 1;
    byFormat[spec.format] = (byFormat[spec.format] || 0) + 1;
    byCategory[listing.category] = (byCategory[listing.category] || 0) + 1;
    assert.ok(listing.contents.length === (spec.format === 'bundle' ? 2 : 1));
    assert.equal(listing.questions, undefined);
    assert.equal(listing.documentData, undefined);
    if (listing.status !== 'draft') {
      const revision = await db.collection('marketplacelistingrevisions').findOne({ listingId: listing._id, revisionNumber: listing.currentRevision });
      assert.ok(revision);
      assert.equal(revision.reviewStatus, listing.status === 'pending_review' ? 'pending' : 'approved');
      assert.equal(revision.snapshot.contents.length, listing.contents.length);
    }
    if (['published', 'archived'].includes(listing.status)) assert.ok(listing.publishedAt instanceof Date);
    if (listing.status === 'archived') assert.ok(listing.archivedAt instanceof Date);
  }
  for (const status of statuses) assert.ok(byStatus[status] > 0);
  for (const format of ['quiz', 'pdf', 'spreadsheet', 'json', 'bundle']) assert.equal(byFormat[format], 20);
  const quizIds = Object.values(batch.quizzes).map(id => new ObjectId(id));
  const quizzes = await db.collection('quizzes').find({ _id: { $in: quizIds }, uploader: owner._id }).toArray();
  assert.equal(quizzes.length, 40);
  let questionCount = 0;
  for (const quiz of quizzes) {
    assert.equal(quiz.visibility, 'private');
    assert.equal(quiz.metadata.sampleBatch, SAMPLE_BATCH);
    const questions = await db.collection('questions').find({ quizId: quiz._id }).toArray();
    assert.equal(questions.length, quiz.questionCount);
    for (const question of questions) {
      assert.equal(question.options.length, 4);
      assert.equal(question.options.filter(option => option.isCorrect).length, 1);
      assert.ok(question.explanation);
      questionCount++;
    }
  }
  const assetIds = Object.values(batch.sources);
  assert.equal(assetIds.length, 80);
  const assets = await mediaDb.collection('mediaassets').find({ _id: { $in: assetIds } }).toArray();
  assert.equal(assets.length, 80);
  const storage = (await realpath(path.resolve(root, 'services/media-service', media.MEDIA_STORAGE_PATH))).toLowerCase() + path.sep;
  const fileTypes = {};
  for (const asset of assets) {
    assert.equal(asset.ownerId, String(owner._id));
    assert.equal(asset.status, 'ready');
    assert.equal(asset.sanitized, true);
    assert.ok(asset.metadata.sampleSecurityVerifiedAt);
    const target = await realpath(asset.content?.filePath || asset.sourcePath);
    assert.ok(target.toLowerCase().startsWith(storage));
    const bytes = await readFile(target);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.fileHash);
    assert.equal(bytes.length, asset.sourceSize);
    const extension = path.extname(asset.originalName).slice(1);
    fileTypes[extension] = (fileTypes[extension] || 0) + 1;
    const preview = asset.previewRef?.artifact?.previewData;
    assert.ok(preview);
    if (extension === 'json') for (const item of preview.mcq.sampleQuestions) {
      assert.equal(item.answerRedacted, true);
      assert.equal(item.correctAnswer, undefined);
      assert.equal(item.explanation, undefined);
    }
  }
  assert.deepEqual(fileTypes, { pdf: 40, xlsx: 10, json: 20, csv: 10 });
  const report = { batch: SAMPLE_BATCH, owner: ownerName, listings: listings.length, byStatus, byFormat, byCategory,
    sourceQuizzes: quizzes.length, sourceQuestions: questionCount, verifiedFiles: assets.length, fileTypes, statusChanges,
    publishedListings: listings.filter(item => item.status === 'published').map(item => ({ listingId: String(item._id), title: item.title, assetKind: item.assetKind, contentType: item.contentType })),
    privateListings: statuses.filter(status => status !== 'published').map(status => ({ listingId: String(listings.find(item => item.status === status)._id), status })),
    verifiedAt: new Date().toISOString() };
  await writeFile(path.join(root, '.runtime', SAMPLE_BATCH, 'verification-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally { await Promise.all([main.close(), files.close()]); }
