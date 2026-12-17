/** Additive, local-development fixture importer. Does not change existing content. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile, realpath } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildSamples, SAMPLE_BATCH } from './content.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const ownerName = args[args.indexOf('--owner') + 1];
const apply = args.includes('--apply');
const countBy = (items, key) => items.reduce((result, item) => { const value = key(item); result[value] = (result[value] || 0) + 1; return result; }, {});
if (!apply) {
  const samples = buildSamples();
  console.log(JSON.stringify({ apply: false, total: samples.length, byStatus: countBy(samples, item => item.status),
    byFormat: countBy(samples, item => item.format), byCategory: countBy(samples, item => item.topic.category) }, null, 2));
  console.log('Generate files first, then use --owner <local username> --apply to add the batch.');
  process.exit(0);
}
if (!args.includes('--owner') || !/^[\w.]+$/.test(ownerName || '')) throw new Error('An explicit local owner username is required.');
if (process.env.NODE_ENV === 'production') throw new Error('Sample imports are disabled in production.');
const authRequire = createRequire(new URL('../../services/auth-service/package.json', import.meta.url));
const dotenv = authRequire('dotenv');
const config = async name => dotenv.parse(await readFile(path.join(root, 'services', name, '.env')));
const [authEnv, mediaEnv, parserEnv] = await Promise.all(['auth-service', 'media-service', 'parser-service'].map(config));
for (const uri of [authEnv.MONGO_URI, mediaEnv.MONGO_URI]) {
  const target = new URL(uri);
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(target.hostname), 'Sample imports require loopback databases.');
}
assert.equal(new URL(authEnv.MONGO_URI).pathname, '/mcq-platform', 'Use the local development application database.');
const output = path.join(root, '.runtime', SAMPLE_BATCH);
const plan = JSON.parse(await readFile(path.join(output, 'plan.json'), 'utf8'));
assert.equal(plan.batch, SAMPLE_BATCH);
assert.deepEqual(plan.samples.map(item => item.key), buildSamples().map(item => item.key));
const mediaRequire = createRequire(new URL('../../services/media-service/package.json', import.meta.url));
const marketplaceRequire = createRequire(new URL('../../services/marketplace-service/package.json', import.meta.url));
const quizRequire = createRequire(new URL('../../services/quiz-service/package.json', import.meta.url));
const mediaMongoose = mediaRequire('mongoose'), marketplaceMongoose = marketplaceRequire('mongoose'), quizMongoose = quizRequire('mongoose');
const connected = [mediaMongoose, marketplaceMongoose, quizMongoose];
let heartbeat;
let batch;
const leaseToken = randomUUID();
const progress = { readyFiles: 0, listings: 0, quizzes: 0, reusedListings: 0 };
const batchId = `${SAMPLE_BATCH}:${ownerName}`;
try {
  Object.assign(process.env, mediaEnv, { NODE_ENV: 'development', MEDIA_CONTENT_MONGO_URI: authEnv.MONGO_URI,
    MEDIA_STORAGE_PATH: path.resolve(root, 'services/media-service', mediaEnv.MEDIA_STORAGE_PATH) });
  const { default: MediaAsset } = await import('../../services/media-service/dist/models/MediaAsset.model.js');
  const media = await import('../../services/media-service/dist/services/educationalAsset.service.js');
  await mediaMongoose.connect(mediaEnv.MONGO_URI, { maxPoolSize: 3, serverSelectionTimeoutMS: 5000 });

  Object.assign(process.env, parserEnv, {
    MEDIA_EDUCATIONAL_STORAGE_PATH: path.resolve(root, 'services/media-service', mediaEnv.MEDIA_STORAGE_PATH),
    CLAMSCAN_PATH: process.env.SAMPLE_CLAMSCAN_PATH || path.join(root, '.runtime/media-tools/clamav/clamav-1.4.6/clamav-1.4.6.win.x64/clamscan.exe'),
    CLAMSCAN_DATABASE_PATH: process.env.SAMPLE_CLAMSCAN_DATABASE_PATH || path.join(root, '.runtime/media-tools/clamav/database'),
  });
  const { inspectEducationalAsset } = await import('../../services/parser-service/src/controllers/job.controller.js');

  Object.assign(process.env, authEnv, { NODE_ENV: 'development', PORT: '5013', MEDIA_DB_NAME: new URL(mediaEnv.MONGO_URI).pathname.slice(1) });
  const { default: Listing } = await import('../../services/marketplace-service/dist/models/MarketplaceListing.model.js');
  const { default: Revision } = await import('../../services/marketplace-service/dist/models/MarketplaceListingRevision.model.js');
  const { transitionListing } = await import('../../services/marketplace-service/dist/services/state-machine.service.js');
  const { verifyQuizOwnershipWithDb, verifyEducationalAssetOwnershipWithDb } = await import('../../services/marketplace-service/dist/services/ownership.service.js');
  await marketplaceMongoose.connect(authEnv.MONGO_URI, { maxPoolSize: 3, serverSelectionTimeoutMS: 5000 });
  const db = marketplaceMongoose.connection.db;
  const owner = await db.collection('users').findOne({ username: ownerName, isActive: { $ne: false }, isDeleted: { $ne: true }, isSuspended: { $ne: true } });
  assert.ok(owner, 'The active local owner account must already exist.');
  assert.equal(owner.role, 'admin', 'Published sample fixtures require an existing local administrator owner.');
  const ownerId = String(owner._id);
  batch = db.collection('marketplacesamplebatches');
  await batch.updateOne({ _id: batchId }, { $setOnInsert: { ownerId, batch: SAMPLE_BATCH, createdAt: new Date(), sources: {}, quizzes: {}, listings: {} } }, { upsert: true });
  const locked = await batch.findOneAndUpdate({ _id: batchId, ownerId, $or: [{ leaseUntil: { $lt: new Date() } }, { leaseUntil: { $exists: false } }] },
    { $set: { leaseToken, leaseUntil: new Date(Date.now() + 120000) } }, { returnDocument: 'after' });
  assert.ok(locked, 'Another import owns this sample batch. Wait for it to finish.');
  const saved = locked;
  const remember = async (section, key, value) => {
    saved[section][key] = value;
    await batch.updateOne({ _id: batchId, leaseToken }, { $set: { [`${section}.${key}`]: value, updatedAt: new Date() } });
  };
  heartbeat = setInterval(() => {
    console.log(JSON.stringify({ event: 'sample-progress', ...progress }));
    void batch.updateOne({ _id: batchId, leaseToken }, { $set: { leaseUntil: new Date(Date.now() + 120000) } });
  }, 20000);
  const { default: Quiz } = await import('../../services/quiz-service/dist/models/Quiz.model.js');
  const { default: Question } = await import('../../services/quiz-service/dist/models/Question.model.js');
  await quizMongoose.connect(authEnv.MONGO_URI, { maxPoolSize: 3, serverSelectionTimeoutMS: 5000 });
  await Promise.all([Listing.init(), Revision.init(), MediaAsset.init(), Quiz.init(), Question.init()]);
  const windows = [];
  let reservation = Promise.resolve();
  const uploadSlot = () => {
    const slot = reservation.then(async () => {
      while (windows.length && Date.now() - windows[0] > 60050) windows.shift();
      if (windows.length >= 10) await delay(Math.max(1, 60050 - (Date.now() - windows.shift())));
      windows.push(Date.now());
    });
    reservation = slot.catch(() => {});
    return slot;
  };
  async function resource(file) {
    const key = createHash('sha256').update(file.name).digest('hex');
    let asset = saved.sources[key] ? await MediaAsset.findById(saved.sources[key]).select('+content.filePath +sourcePath') : null;
    if (asset?.status === 'ready' && asset.metadata?.sampleSecurityVerifiedAt) {
      assert.equal(asset.ownerId, ownerId); assert.equal(asset.sanitized, true);
      assert.ok(await realpath(asset.content?.filePath || asset.sourcePath));
      progress.readyFiles++; return asset;
    }
    const bytes = await readFile(path.join(output, file.name));
    if (!asset) {
      await uploadSlot();
      const grant = await media.initiateEducationalAsset({ filename: file.name, mimeType: file.mime, fileSize: bytes.length,
        checksumSha256: createHash('sha256').update(bytes).digest('hex') }, { id: ownerId, role: owner.role });
      await remember('sources', key, grant.assetId);
      const uploaded = await media.saveEducationalAssetUpload(grant.assetId, grant.uploadToken, bytes, file.name);
      if (uploaded.duplicate) await remember('sources', key, uploaded.assetId);
      asset = await MediaAsset.findById(uploaded.assetId).select('+content.filePath +sourcePath');
    }
    assert.ok(asset);
    const recheck = asset.status === 'ready';
    assert.ok(['uploaded', 'failed', 'ready'].includes(asset.status), `Asset ${asset._id} needs an explicit processing retry (${asset.status}).`);
    if (!recheck) await media.updateEducationalAssetStatus(asset._id, { status: 'scanning' });
    let inspection;
    for (let attempt = 0; attempt < 3; attempt++) {
      inspection = await inspectEducationalAsset({ assetId: asset._id, filename: file.name, mimeType: file.mime });
      if (inspection.success || inspection.failureCode !== 'MALWARE_SCAN_UNAVAILABLE') break;
      if (attempt < 2) {
        console.log(JSON.stringify({ event: 'scanner-retry', file: file.name, attempt: attempt + 1 }));
        await delay(2000 * (attempt + 1));
      }
    }
    if (!inspection.success) {
      if (!recheck) await media.updateEducationalAssetStatus(asset._id, { status: inspection.status, failureCode: inspection.failureCode });
      throw new Error(`Sample security check failed: ${file.name} (${inspection.failureCode})`);
    }
    const metadata = { ...inspection.metadata, sampleBatch: SAMPLE_BATCH, sampleSecurityVerifiedAt: new Date().toISOString() };
    const previewRef = { artifact: { previewData: inspection.preview } };
    if (recheck) await MediaAsset.updateOne({ _id: asset._id, ownerId, status: 'ready' }, { $set: { metadata, previewRef } });
    else {
      await media.updateEducationalAssetStatus(asset._id, { status: 'processing' });
      await media.updateEducationalAssetStatus(asset._id, { status: 'ready', metadata, previewRef });
    }
    progress.readyFiles++;
    return MediaAsset.findById(asset._id);
  }
  async function quiz(sample) {
    let record = saved.quizzes[sample.number] ? await Quiz.findById(saved.quizzes[sample.number]) : null;
    if (!record) {
      record = await Quiz.create({ title: `[Sample ${sample.number}] ${sample.topic.title} Practice`, category: sample.topic.category,
        difficulty: sample.difficulty, description: 'Original QuizFocus sample questions for local testing.', uploader: owner._id,
        visibility: 'private', questionCount: sample.topic.questions.length, totalMarks: sample.topic.questions.length,
        tags: ['sample-data', SAMPLE_BATCH, sample.topic.slug], metadata: { sampleBatch: SAMPLE_BATCH, sampleKey: sample.key, savedAsDraft: false } });
      await remember('quizzes', sample.number, String(record._id));
    }
    const existing = await Question.find({ quizId: record._id }).select('questionNumber').lean();
    for (const [index, question] of sample.topic.questions.entries()) {
      if (existing.some(item => item.questionNumber === index + 1)) continue;
      await Question.create({ quizId: record._id, questionNumber: index + 1, orderIndex: index, questionText: question.prompt,
        questionType: 'multiple_choice', options: question.options.map((text, option) => ({ label: String.fromCharCode(65 + option), text, isCorrect: option === question.correctAnswer })),
        correctAnswer: String.fromCharCode(65 + question.correctAnswer), explanation: question.explanation, marks: 1,
        difficulty: sample.difficulty, category: sample.topic.category, metadata: { sampleBatch: SAMPLE_BATCH } });
    }
    progress.quizzes++;
    return record;
  }
  for (const sample of plan.samples) {
    const slug = `${sample.key}-${ownerId.slice(-6)}`;
    const existing = await Listing.findOne({ slug, sellerId: owner._id });
    if (existing) {
      await Promise.all(sample.files.map(resource));
      progress.listings++; progress.reusedListings++; continue;
    }
    const contents = [];
    if (sample.format === 'quiz' || sample.format === 'bundle') contents.push({ contentType: 'quiz', contentId: String((await quiz(sample))._id) });
    const assets = await Promise.all(sample.files.map(resource));
    for (const asset of assets) contents.push({ contentType: 'educational_resource', contentId: asset._id });
    for (const ref of contents) {
      if (ref.contentType === 'quiz') await verifyQuizOwnershipWithDb(ref.contentId, ownerId, marketplaceMongoose.connection);
      else await verifyEducationalAssetOwnershipWithDb(ref.contentId, ownerId, mediaMongoose.connection);
    }
    const listing = await Listing.create({ title: sample.title, slug, sellerId: owner._id,
      description: `Original local sample for testing Marketplace workflows. ${sample.topic.notes.join(' ')} Includes ${sample.format === 'bundle' ? 'a private three-question quiz and a PDF study guide' : sample.format === 'quiz' ? 'three scored questions with explanations' : 'a usable ' + sample.extension.toUpperCase() + ' resource'}.`,
      summary: 'Clearly labelled sample content. No orders, ratings or engagement are fabricated.', category: sample.topic.category,
      subject: sample.topic.title, difficulty: sample.difficulty, tags: ['sample-data', SAMPLE_BATCH, sample.topic.slug],
      price: sample.price, currency: sample.currency, licenseType: 'single_user', allowDownload: true, allowReuse: true,
      contents, contentRef: contents[0], contentType: sample.format === 'bundle' ? 'bundle' : sample.format === 'quiz' ? 'quiz' : 'educational_resource',
      assetKind: sample.format === 'bundle' ? 'mixed' : sample.format === 'quiz' ? 'quiz' : sample.extension,
      previewPages: assets.filter(asset => asset.originalName.endsWith('.pdf')).map(asset => ({ assetId: asset._id, pageNumber: 1, textSnippet: sample.topic.notes[0] })) });
    await remember('listings', sample.number, String(listing._id));
    if (sample.status !== 'draft') {
      transitionListing(listing, 'pending_review'); listing.currentRevision = 1; await listing.save();
      await Revision.create({ listingId: listing._id, revisionNumber: 1, snapshot: { title: listing.title, description: listing.description,
        summary: listing.summary, price: listing.price, currency: listing.currency, isFree: listing.isFree, tags: listing.tags,
        category: listing.category, subject: listing.subject, difficulty: listing.difficulty, licenseType: listing.licenseType,
        allowDownload: true, allowReuse: true, contents, previewPages: listing.previewPages },
        changeLog: `Local sample fixture ${SAMPLE_BATCH}; no customer publication or review is represented.`,
        reviewStatus: sample.status === 'pending_review' ? 'pending' : 'approved',
        reviewedBy: sample.status === 'pending_review' ? null : owner._id, reviewedAt: sample.status === 'pending_review' ? null : new Date(),
        reviewNotes: 'Original sample content for local functional testing.' });
      if (sample.status !== 'pending_review') {
        transitionListing(listing, 'published'); await listing.save();
        if (sample.status === 'archived') { transitionListing(listing, 'archived'); await listing.save(); }
      }
    }
    await db.collection('marketplaceauditlogs').insertOne({ listingId: listing._id, actorId: owner._id, action: 'sample_seeded',
      fromStatus: null, toStatus: listing.status, revisionNumber: listing.currentRevision, occurredAt: new Date(), sampleBatch: SAMPLE_BATCH });
    progress.listings++;
    console.log(JSON.stringify({ event: 'sample-added', number: sample.number, status: listing.status, format: sample.format }));
  }
  const records = await Listing.find({ sellerId: owner._id, tags: SAMPLE_BATCH, deletedAt: null }).lean();
  assert.equal(records.length, 100);
  const report = { batch: SAMPLE_BATCH, owner: ownerName, total: records.length, byStatus: countBy(records, item => item.status),
    byFormat: countBy(plan.samples, item => item.format), byCategory: countBy(records, item => item.category), sourceQuizzes: Object.keys(saved.quizzes).length,
    sourceFiles: Object.keys(saved.sources).length, reusedListings: progress.reusedListings, completedAt: new Date().toISOString() };
  await batch.updateOne({ _id: batchId, leaseToken }, { $set: { report, completedAt: new Date() } });
  await writeFile(path.join(output, 'seed-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ event: 'sample-complete', ...report }, null, 2));
} finally {
  clearInterval(heartbeat);
  if (batch) await batch.updateOne({ _id: batchId, leaseToken }, { $unset: { leaseToken: '', leaseUntil: '' } }).catch(() => {});
  await Promise.all(connected.map(connection => connection.disconnect()));
}
