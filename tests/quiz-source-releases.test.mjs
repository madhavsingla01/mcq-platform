import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import http from 'node:http';

const require = createRequire(new URL('../services/quiz-service/package.json', import.meta.url));
const mongoose = require('mongoose'), express = require('express'), cookieParser = require('cookie-parser'), jwt = require('jsonwebtoken');
function portSetting(name, fallback) {
  const value = process.env[name] ?? String(fallback);
  assert.match(value, /^\d{1,5}$/);
  const port = Number(value); assert.equal(port >= 1 && port <= 65535, true);
  return port;
}
const replicaPort = portSetting('QUIZ_RELEASE_TEST_REPLICA_PORT', 27018);
const standalonePort = portSetting('QUIZ_RELEASE_TEST_STANDALONE_PORT', 27017);
assert.notEqual(replicaPort, standalonePort);
const database = `qf_source_release_${randomUUID().replaceAll('-', '')}`;
Object.assign(process.env, { NODE_ENV: 'test', PORT: '5002', CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: 'isolated-quiz-release-test-key-at-least-32-bytes',
  MONGO_URI: `mongodb://127.0.0.1:${replicaPort}/${database}?directConnection=true`,
  MAX_IMPORT_ROWS: '1000', CACHE_DEFAULT_TTL_MS: '1000', CACHE_SHORT_TTL_MS: '1000', CACHE_SEARCH_TTL_MS: '1000' });
const { default: Quiz } = await import('../services/quiz-service/dist/models/Quiz.model.js');
const { default: Question } = await import('../services/quiz-service/dist/models/Question.model.js');
const { default: Releases } = await import('../services/quiz-service/dist/models/QuizSourceRelease.model.js');
const { default: Bank } = await import('../services/quiz-service/dist/models/QuestionBank.model.js');
const { default: routes } = await import('../services/quiz-service/dist/routes/quiz.routes.js');
const { errorHandler } = await import('../services/quiz-service/dist/middleware/error.middleware.js');
const { csrfProtection } = await import('../services/quiz-service/dist/middleware/csrf.middleware.js');
const { captureQuizSourceRelease, readQuizSourceRelease } = await import('../services/quiz-service/dist/services/quiz/sourceRelease.service.js');
const { withQuizAuthoringBoundary } = await import('../services/quiz-service/dist/services/quiz/authoringBoundary.js');
const { UpdateQuizUseCase } = await import('../services/quiz-service/dist/application/use-cases/UpdateQuizUseCase.js');
const { DeleteQuizUseCase } = await import('../services/quiz-service/dist/application/use-cases/DeleteQuizUseCase.js');
const { MongooseQuizRepository } = await import('../services/quiz-service/dist/infrastructure/repositories/MongooseQuizRepository.js');
const { MongooseQuestionRepository } = await import('../services/quiz-service/dist/infrastructure/repositories/MongooseQuestionRepository.js');

function verifyDisposable() {
  assert.match(database, /^qf_source_release_[a-f\d]{32}$/);
  assert.equal(mongoose.connection.name, database);
  assert.equal(mongoose.connection.host, '127.0.0.1');
}
const questionData = (text, index) => ({ questionText: text, questionType: 'multiple_choice', orderIndex: index, questionNumber: index + 1,
  options: [{ label: 'A', text: 'Answer A', isCorrect: true }, { label: 'B', text: 'Answer B', isCorrect: false }], correctAnswer: 'A', marks: 1 });

test('Quiz Core source releases: real transactional capture, isolation, rollback, retention and HTTP security', { timeout: 45000 }, async t => {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 3000 }); verifyDisposable();
  let server;
  t.after(async () => {
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    verifyDisposable(); await mongoose.connection.db.dropDatabase(); await mongoose.disconnect();
  });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  assert.equal(hello.setName, 'quizfocusAnalytics'); assert.equal(hello.isWritablePrimary, true);
  const db = mongoose.connection.db;
  const app = express(); app.use(express.json()); app.use(cookieParser()); app.use(csrfProtection); app.use('/api/v1/quiz', routes); app.use(errorHandler);
  server = http.createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  await Promise.all([Quiz.init(), Question.init(), Releases.init(), Bank.init()]);
  const owner = new mongoose.Types.ObjectId(), other = new mongoose.Types.ObjectId(), suspended = new mongoose.Types.ObjectId();
  await db.collection('users').insertMany([owner, other, suspended].map(_id => ({ _id, name: 'Isolated source owner', email: `${_id}@example.invalid`, username: `source_${_id}`, isActive: true,
    userCode: `USR-${String(_id).slice(-8)}`, tokenVersion: 0, isSuspended: String(_id) === String(suspended), role: 'user' })));
  const quiz = await Quiz.create({ title: 'Release original quiz', questionCount: 2, totalMarks: 2, uploader: owner, visibility: 'private', metadata: { savedAsDraft: false } });
  await Question.insertMany([questionData('Original first', 0), questionData('Original second', 1)].map(q => ({ ...q, quizId: quiz._id })));
  const input = { schemaVersion: 1, expectedUpdatedAt: quiz.updatedAt.toISOString() }, path = `/${quiz._id}/source-releases`;
  const base = `http://127.0.0.1:${server.address().port}/api/v1/quiz`;
  const token = actor => jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const request = async (url, { method = 'POST', body = input, actor = owner, headers = {} } = {}) => {
    const response = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(actor ? { authorization: `Bearer ${token(actor)}` } : {}), ...headers },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json(), cache: response.headers.get('cache-control') };
  };
  let release;
  await t.test('authentication, current sessions, ownership, CSRF, strict request validation and stale source checks', async () => {
    assert.equal((await request(path, { actor: null })).status, 401);
    assert.equal((await request(path, { actor: other })).status, 404);
    assert.equal((await request(path, { actor: suspended })).status, 403);
    assert.equal((await request(path, { body: { ...input, ownerId: String(owner) } })).status, 400);
    assert.equal((await request(path, { body: { ...input, expectedUpdatedAt: '2020-01-01T00:00:00.000Z' } })).status, 409);
    assert.equal((await request(path, { headers: { cookie: `accessToken=${token(owner)}` } })).status, 403);
    assert.equal((await request(path, { headers: { 'x-internal-quizfocus-delegation': 'draft-scope-does-not-authorize-releases' } })).status, 401);
    assert.equal((await request(path, { headers: { authorization: `Bearer ${jwt.sign({ id: String(owner), tokenVersion: 5 }, process.env.JWT_SECRET, { expiresIn: '1h' })}` } })).status, 401);
    assert.equal(await Releases.countDocuments(), 0);
  });
  await t.test('concurrent capture reuses one release and reveals no questions/answers through manifests', async () => {
    const captures = await Promise.all(Array.from({ length: 4 }, () => request(path)));
    assert.deepEqual(captures.map(row => row.status), [201, 201, 201, 201]);
    assert.equal(new Set(captures.map(row => row.body.data.id)).size, 1); release = captures[0].body.data;
    assert.equal(release.mediaBinding, 'live_media_references'); assert.equal(captures[0].cache, 'private, no-store');
    assert.equal(JSON.stringify(captures[0].body).includes('Answer A'), false);
    assert.equal(await Releases.countDocuments(), 1); assert.equal((await Releases.findById(release.id).lean()).payload, undefined);
    const stored = await Releases.findById(release.id).select('+payload').lean();
    assert.deepEqual(stored.payload.questions.map(q => q.questionText), ['Original first', 'Original second']);
    assert.equal(stored.payload.settings.allowReview, true); assert.equal(stored.payload.questions[0].correctAnswer, 'A');
    assert.equal((await Quiz.findById(quiz._id)).updatedAt.toISOString(), input.expectedUpdatedAt);
    assert.equal((await request(`${path}/${release.id}`, { method: 'GET', actor: other })).status, 404);
    assert.equal((await request(path, { headers: { cookie: `accessToken=${token(owner)}; csrfToken=isolated-source-csrf`, 'x-csrf-token': 'isolated-source-csrf' } })).status, 201);
  });
  await t.test('supported non-MCQ answers, empty settings, grids and media-only prompts/options survive a release', async () => {
    const rich = await Quiz.create({ uploader: owner, title: 'Supported source shapes', questionCount: 3, totalMarks: 3,
      visibility: 'private', settings: { timerMode: 'strict', timeLimit: 12, shuffleOptions: true, allowReview: false } });
    const imageId = randomUUID();
    await Question.insertMany([
      { quizId: rich._id, questionNumber: 1, orderIndex: 0, questionText: 'Grid', questionType: 'multiple_choice_grid',
        grid: { rows: [{ id: 'r1', text: 'Row' }], columns: [{ id: 'c1', text: 'Column' }] }, correctAnswer: { r1: 'c1' }, marks: 2,
        settings: { nested: { empty: {}, keep: true } } },
      { quizId: rich._id, questionNumber: 2, orderIndex: 1, questionText: 'Text response', questionType: 'short_answer', correctAnswer: ['one', 'ONE'], marks: 0, negativeMarks: 0.25 },
      { ...questionData('', 2), quizId: rich._id, accessibilityMedia: [{ kind: 'image', assetId: imageId, label: 'Question image' }],
        options: [{ label: 'A', text: '', isCorrect: true, accessibilityMedia: [{ kind: 'image', assetId: imageId }] }, { label: 'B', text: 'Text', isCorrect: false }] },
    ]);
    const made = await captureQuizSourceRelease(String(rich._id), String(owner), { schemaVersion: 1, expectedUpdatedAt: rich.updatedAt.toISOString() });
    const saved = await Releases.findById(made.id).select('+payload');
    assert.equal(saved.payload.settings.timerMode, 'strict'); assert.equal(saved.payload.settings.allowReview, false);
    assert.deepEqual(saved.payload.questions[0].correctAnswer, { r1: 'c1' });
    assert.equal(saved.payload.questions[0].grid.rows[0].id, 'r1');
    assert.deepEqual(saved.payload.questions[1].settings, {}); assert.equal(saved.payload.questions[1].marks, 0);
    assert.deepEqual(saved.payload.questions[1].correctAnswer, ['one', 'ONE']);
    assert.equal(saved.payload.questions[2].questionText, ''); assert.equal(saved.payload.questions[2].options[0].text, '');
    assert.equal(saved.payload.questions[2].options[0].accessibilityMedia[0].assetId, imageId);
  });
  const quizRepository = new MongooseQuizRepository(), questionRepository = new MongooseQuestionRepository();
  const attemptRepository = { countAttempts: async () => 0, deleteMany: async () => {} };
  const updater = new UpdateQuizUseCase({ quizRepository, questionRepository, attemptRepository, authoringBoundary: withQuizAuthoringBoundary });
  await t.test('invalid replacement is rejected before saved questions or metadata change', async () => {
    await assert.rejects(updater.execute({ quizId: quiz._id, userId: owner, updatePayload: { title: 'Must roll back',
      questions: [{ questionText: 'Invalid options', questionType: 'multiple_choice', options: [] }] } }));
    assert.equal((await Quiz.findById(quiz._id)).title, quiz.title);
    assert.deepEqual((await Question.find({ quizId: quiz._id }).sort({ orderIndex: 1 })).map(q => q.questionText), ['Original first', 'Original second']);
  });
  await t.test('storage failure after deletion rolls back the complete replacement on transactional storage', async () => {
    const before = await Question.find({ quizId: quiz._id }).sort({ orderIndex: 1 });
    const failingQuestions = { validateMany: rows => questionRepository.validateMany(rows),
      deleteByQuizId: id => questionRepository.deleteByQuizId(id),
      saveMany: async () => { throw new Error('Injected storage failure after deletion'); } };
    const failing = new UpdateQuizUseCase({ quizRepository, attemptRepository, questionRepository: failingQuestions, authoringBoundary: withQuizAuthoringBoundary });
    await assert.rejects(failing.execute({ quizId: quiz._id, userId: owner, updatePayload: { title: 'Must not commit',
      questions: [questionData('Uncommitted replacement', 0)] } }), /Injected storage failure/);
    const after = await Question.find({ quizId: quiz._id }).sort({ orderIndex: 1 });
    assert.deepEqual(after.map(row => String(row._id)), before.map(row => String(row._id)));
    assert.deepEqual(after.map(row => row.questionText), before.map(row => row.questionText));
    assert.equal((await Quiz.findById(quiz._id)).title, quiz.title);
  });
  await t.test('capture overlapping replacement returns a complete edition or an explicit stale-source conflict', async () => {
    let entered, unblock, paused = false;
    const reached = new Promise(resolve => { entered = resolve; }), wait = new Promise(resolve => { unblock = resolve; });
    const pausedQuestions = { validateMany: rows => questionRepository.validateMany(rows),
      deleteByQuizId: async id => { await questionRepository.deleteByQuizId(id); if (!paused) { paused = true; entered(); await wait; } },
      saveMany: rows => questionRepository.saveMany(rows) };
    const updating = new UpdateQuizUseCase({ quizRepository, attemptRepository, questionRepository: pausedQuestions, authoringBoundary: withQuizAuthoringBoundary });
    const pending = updating.execute({ quizId: quiz._id, userId: owner, updatePayload: { title: 'Replacement edition', questions: [questionData('Replacement only', 0)] } });
    let during;
    try {
      await reached;
      during = captureQuizSourceRelease(String(quiz._id), String(owner), input)
        .then(value => ({ value }), error => ({ error }));
    } finally { unblock(); }
    await pending;
    const outcome = await during;
    if (outcome.error) assert.equal(outcome.error.statusCode, 409);
    else { assert.equal(outcome.value.id, release.id); assert.equal(outcome.value.questionCount, 2); }
    const current = await Quiz.findById(quiz._id); assert.equal(current.questionCount, 1);
    const next = await captureQuizSourceRelease(String(quiz._id), String(owner), { schemaVersion: 1, expectedUpdatedAt: current.updatedAt.toISOString() });
    assert.notEqual(next.id, release.id); assert.equal(next.questionCount, 1);
    const original = await Releases.findById(release.id).select('+payload');
    assert.equal(original.payload.title, quiz.title); assert.equal(original.payload.questions.length, 2);
  });
  await t.test('parallel bank copies atomically update question ordering and count', async () => {
    const bank = await Bank.create({ userId: owner, fingerprint: randomUUID(), ...questionData('Bank copy', 0) });
    const copies = await Promise.all([request(`/bank/use/${bank._id}`, { body: { targetQuizId: String(quiz._id) } }),
      request(`/bank/use/${bank._id}`, { body: { targetQuizId: String(quiz._id) } })]);
    assert.deepEqual(copies.map(row => row.status), [201, 201]);
    const current = await Quiz.findById(quiz._id); assert.equal(current.questionCount, 3);
    assert.deepEqual((await Question.find({ quizId: quiz._id }).sort({ orderIndex: 1 })).map(q => q.questionNumber), [1, 2, 3]);
    assert.equal((await captureQuizSourceRelease(String(quiz._id), String(owner), { schemaVersion: 1, expectedUpdatedAt: current.updatedAt.toISOString() })).questionCount, 3);
  });
  await t.test('drafts, competitions, in-flight draft edits, invalid counts, excessive release creation and deep data fail closed', async () => {
    for (const values of [{ metadata: { savedAsDraft: true } }, { isChallenge: true }, { draftWriteToken: randomUUID(), draftWriteExpiresAt: new Date(Date.now() + 60000) },
      { questionCount: 500 }]) {
      await Quiz.collection.updateOne({ _id: quiz._id }, { $set: values });
      const current = await Quiz.findById(quiz._id);
      await assert.rejects(captureQuizSourceRelease(String(quiz._id), String(owner), { schemaVersion: 1, expectedUpdatedAt: current.updatedAt.toISOString() }), error => error.statusCode === 409);
      await Quiz.collection.updateOne({ _id: quiz._id }, { $set: { metadata: {}, isChallenge: false, questionCount: 3 }, $unset: { draftWriteToken: '', draftWriteExpiresAt: '' } });
    }
    await Quiz.updateOne({ _id: quiz._id }, { $set: { title: 'Limited edition', sourceReleaseWindow: new Date(), sourceReleaseCount: 20 } });
    let current = await Quiz.findById(quiz._id);
    await assert.rejects(captureQuizSourceRelease(String(quiz._id), String(owner), { schemaVersion: 1, expectedUpdatedAt: current.updatedAt.toISOString() }), error => error.statusCode === 429);
    let nested = { value: 'limit' }; for (let i = 0; i < 25; i++) nested = { nested };
    await Question.updateOne({ quizId: quiz._id }, { $set: { settings: nested } }); current = await Quiz.findById(quiz._id);
    await assert.rejects(captureQuizSourceRelease(String(quiz._id), String(owner), { schemaVersion: 1, expectedUpdatedAt: current.updatedAt.toISOString() }), error => error.statusCode === 413);
  });
  await t.test('immutable records reject mutation; integrity corruption denies reads; retained release survives live deletion', async () => {
    await assert.rejects(Releases.updateOne({ _id: release.id }, { $set: { hash: 'b'.repeat(64) } }), /immutable/);
    await assert.rejects(Releases.deleteMany({ quizId: quiz._id }), /immutable/);
    const document = await Releases.findById(release.id).select('+payload');
    await assert.rejects(document.deleteOne(), /immutable/);
    await assert.rejects(Releases.bulkWrite([{ updateOne: { filter: { _id: document._id }, update: { $set: { hash: 'b'.repeat(64) } } } }]), /immutable/);
    const stored = await Releases.findById(release.id).select('+payload').lean();
    await Releases.collection.updateOne({ _id: stored._id }, { $set: { 'payload.title': 'Corrupt' } });
    await assert.rejects(readQuizSourceRelease(String(quiz._id), release.id, String(owner)), error => error.statusCode === 503);
    await Releases.collection.updateOne({ _id: stored._id }, { $set: { payload: stored.payload } });
    const remover = new DeleteQuizUseCase({ quizRepository, questionRepository, attemptRepository, authoringBoundary: withQuizAuthoringBoundary });
    await remover.execute({ quizId: quiz._id, userId: owner });
    assert.equal(await Quiz.findById(quiz._id), null);
    assert.equal((await readQuizSourceRelease(String(quiz._id), release.id, String(owner))).hash, release.hash);
  });
});

test('standalone storage keeps ordinary authoring but refuses to manufacture fixed releases', { timeout: 10000 }, async t => {
  await mongoose.connect(`mongodb://127.0.0.1:${standalonePort}/${database}`, { serverSelectionTimeoutMS: 3000 }); verifyDisposable();
  t.after(async () => { verifyDisposable(); await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 }); assert.equal(hello.setName, undefined);
  let ran = false; await withQuizAuthoringBoundary(async () => { ran = true; }); assert.equal(ran, true);
  await assert.rejects(captureQuizSourceRelease('a'.repeat(24), 'b'.repeat(24), { schemaVersion: 1, expectedUpdatedAt: new Date().toISOString() }), error => error.statusCode === 503);
  assert.equal(await Releases.countDocuments(), 0);
});
