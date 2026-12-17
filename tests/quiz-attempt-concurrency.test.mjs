import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import http from 'node:http';

const quizRequire = createRequire(new URL('../services/quiz-service/package.json', import.meta.url));
const attemptRequire = createRequire(new URL('../services/attempt-service/package.json', import.meta.url));
const challengeRequire = createRequire(new URL('../services/challenge-service/package.json', import.meta.url));
const quizMongo = quizRequire('mongoose'), attemptMongo = attemptRequire('mongoose');
const challengeMongo = challengeRequire('mongoose');
assert.notEqual(quizMongo, attemptMongo, 'Exercise independent service connection pools');
assert.notEqual(challengeMongo, attemptMongo); assert.notEqual(challengeMongo, quizMongo);
const port = process.env.QUIZ_RELEASE_TEST_REPLICA_PORT;
assert.match(port || '', /^\d{1,5}$/); assert.ok(Number(port) > 0 && Number(port) <= 65535);
const database = `qf_authoring_concurrency_${randomUUID().replaceAll('-', '')}`;
const uri = `mongodb://127.0.0.1:${port}/${database}?directConnection=true`;
Object.assign(process.env, { NODE_ENV: 'test', PORT: '5004', MONGO_URI: uri, JWT_SECRET: 'isolated-authoring-concurrency-key-at-least-32-bytes' });
delete process.env.ANALYTICS_INGEST_KEY;
const { default: Quiz } = await import('../services/quiz-service/dist/models/Quiz.model.js');
const { default: Question } = await import('../services/quiz-service/dist/models/Question.model.js');
const { default: Bank } = await import('../services/quiz-service/dist/models/QuestionBank.model.js');
const { default: quizRoutes } = await import('../services/quiz-service/dist/routes/quiz.routes.js');
const { default: Attempt } = await import('../services/attempt-service/dist/models/Attempt.model.js');
const { default: AttemptQuiz } = await import('../services/attempt-service/dist/models/Quiz.model.js');
const { default: attemptRoutes } = await import('../services/attempt-service/dist/routes/attempts.routes.js');
const { default: challengeRoutes } = await import('../services/challenge-service/dist/routes/challenge.routes.js');
const { errorHandler: challengeErrorHandler } = await import('../services/challenge-service/dist/middleware/error.middleware.js');
const { default: Challenge } = await import('../services/challenge-service/dist/models/Challenge.model.js');
const { default: ChallengeQuestion } = await import('../services/challenge-service/dist/models/Question.model.js');
const { OutboxEvent: ChallengeEvent, stopOutboxWorker: stopChallengeWorker } = await import('../services/challenge-service/dist/services/outbox/outbox.service.js');
const { errorHandler } = await import('../services/attempt-service/dist/middleware/error.middleware.js');
const { OutboxEvent, stopOutboxWorker } = await import('../services/attempt-service/dist/services/outbox/outbox.service.js');
const { MongooseQuizRepository } = await import('../services/quiz-service/dist/infrastructure/repositories/MongooseQuizRepository.js');
const { MongooseQuestionRepository } = await import('../services/quiz-service/dist/infrastructure/repositories/MongooseQuestionRepository.js');
const { MongooseAttemptRepository } = await import('../services/quiz-service/dist/infrastructure/repositories/MongooseAttemptRepository.js');
const { UpdateQuizUseCase } = await import('../services/quiz-service/dist/application/use-cases/UpdateQuizUseCase.js');
const { DeleteQuizUseCase } = await import('../services/quiz-service/dist/application/use-cases/DeleteQuizUseCase.js');
const { withQuizAuthoringBoundary } = await import('../services/quiz-service/dist/services/quiz/authoringBoundary.js');
const express = attemptRequire('express'), jwt = attemptRequire('jsonwebtoken');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const question = (text, index) => ({ questionText: text, questionType: 'short_answer', correctAnswer: 'Answer',
  questionNumber: index + 1, orderIndex: index, marks: 1 });
function disposable(connection) {
  assert.match(database, /^qf_authoring_concurrency_[a-f\d]{32}$/);
  assert.equal(connection.name, database); assert.equal(connection.host, '127.0.0.1');
}

test('independent Quiz, Challenge and Attempt services coordinate authoring and starts', { timeout: 60000 }, async t => {
  await quizMongo.connect(uri); await attemptMongo.connect(uri); await challengeMongo.connect(uri);
  disposable(quizMongo.connection); disposable(attemptMongo.connection);
  assert.equal((await quizMongo.connection.db.admin().command({ hello: 1 })).setName, 'quizfocusAnalytics');
  let server;
  t.after(async () => {
    stopOutboxWorker(); stopChallengeWorker();
    if (server?.listening) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    disposable(attemptMongo.connection); await attemptMongo.disconnect();
    disposable(challengeMongo.connection); await challengeMongo.disconnect();
    disposable(quizMongo.connection); await quizMongo.connection.db.dropDatabase(); await quizMongo.disconnect();
  });
  await Promise.all([Quiz.init(), Question.init(), Bank.init(), Attempt.init(), OutboxEvent.init(), Challenge.init(), ChallengeEvent.init(), ChallengeQuestion.init()]);
  const owner = new quizMongo.Types.ObjectId(), learner = new quizMongo.Types.ObjectId();
  await quizMongo.connection.db.collection('users').insertMany([owner, learner].map(_id => ({ _id, name: 'Isolated concurrency fixture',
    email: `${_id}@example.invalid`, username: `race_${_id}`, role: 'user', tokenVersion: 0, isActive: true })));
  const app = express(); app.use(express.json()); app.use('/api/v1/attempts', attemptRoutes); app.use('/api/v1/quiz', quizRoutes); app.use('/api/v1/challenges', challengeRoutes, challengeErrorHandler); app.use(errorHandler);
  server = http.createServer(app); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const authorization = 'Bearer ' + jwt.sign({ id: String(learner), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const start = async (quizId, actor = learner, body = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/attempts/start`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(actor ? { authorization: actor === learner ? authorization : 'Bearer ' + jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' }) } : {}) }, body: JSON.stringify({ ...body, quizId: String(quizId) }), signal: AbortSignal.timeout(15000),
    }); return { status: response.status, body: await response.json() };
  };
  const copy = async (bankId, quizId) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/quiz/bank/use/${bankId}`, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + jwt.sign({ id: String(owner), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' }) },
      body: JSON.stringify({ targetQuizId: String(quizId) }), signal: AbortSignal.timeout(15000),
    }); return { status: response.status, body: await response.json() };
  };
  const challengeRequest = async (path = '', { method = 'POST', body, actor = owner } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/challenges${path}`, { method,
      headers: { 'content-type': 'application/json', ...(actor ? { authorization: 'Bearer ' + jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' }) } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000),
    }); return { status: response.status, body: await response.json() };
  };
  const challengeBody = () => ({ title: 'Challenge authoring fixture', durationMinutes: 15, deadlineAt: new Date(Date.now() + 3600000).toISOString(),
    questions: [question('Challenge first', 0), question('Challenge second', 1)] });
  const attemptRequest = async (path, { method = 'POST', body = {}, actor = learner, sessionId } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/attempts${path}`, { method,
      headers: { 'content-type': 'application/json', ...(actor ? { authorization: 'Bearer ' + jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' }) } : {}), ...(sessionId ? { 'x-quiz-session-id': sessionId } : {}) },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000),
    }); return { status: response.status, body: await response.json() };
  };
  const published = async () => { const reply = await challengeRequest('', { body: challengeBody() }); assert.equal(reply.status, 201, JSON.stringify(reply.body)); return reply.body.data.challenge; };
  const quizRepository = new MongooseQuizRepository(), questionRepository = new MongooseQuestionRepository(), attemptRepository = new MongooseAttemptRepository();
  async function fixture() {
    const quiz = await Quiz.create({ title: 'Concurrent authoring fixture', uploader: owner, visibility: 'public', questionCount: 2, totalMarks: 2 });
    await Question.insertMany([question('Old first', 0), question('Old second', 1)].map(row => ({ ...row, quizId: quiz._id })));
    return quiz;
  }
  function observeStartRead(quizId) {
    const reached = deferred(), original = AttemptQuiz.collection.findOne;
    AttemptQuiz.collection.findOne = async function (...args) {
      const row = await original.apply(this, args);
      if (String(args[0]?._id) === String(quizId)) { AttemptQuiz.collection.findOne = original; reached.resolve(); }
      return row;
    };
    return { reached: reached.promise, restore: () => { AttemptQuiz.collection.findOne = original; } };
  }
  function pausedQuestions() {
    const reached = deferred(), release = deferred(); let paused = false;
    return { reached: reached.promise, release: release.resolve, repository: {
      validateMany: rows => questionRepository.validateMany(rows), saveMany: rows => questionRepository.saveMany(rows),
      deleteByQuizId: async id => { await questionRepository.deleteByQuizId(id); if (!paused) { paused = true; reached.resolve(); await release.promise; } },
    } };
  }
  function pausedAttemptRead(id) {
    const reached = deferred(), release = deferred(), original = Attempt.collection.findOne;
    let paused = false;
    Attempt.collection.findOne = async function (...args) {
      const row = await original.apply(this, args);
      if (!paused && String(args[0]?._id) === String(id)) { paused = true; reached.resolve(); await release.promise; }
      return row;
    };
    return { reached: reached.promise, release: release.resolve, restore: () => { release.resolve(); Attempt.collection.findOne = original; } };
  }
  await t.test('replacement wins: the attempt snapshots the complete committed replacement and matching totals', async () => {
    const quiz = await fixture(), pause = pausedQuestions();
    const updating = new UpdateQuizUseCase({ quizRepository, questionRepository: pause.repository, attemptRepository, authoringBoundary: withQuizAuthoringBoundary });
    const edit = updating.execute({ quizId: quiz._id, userId: owner, updatePayload: { questions: [question('New only', 0)], totalMarks: 1 } });
    await pause.reached;
    const read = observeStartRead(quiz._id); const beginning = start(quiz._id);
    let response;
    try { await read.reached; pause.release(); await edit; response = await beginning; }
    finally { pause.release(); read.restore(); await Promise.allSettled([edit, beginning]); }
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const saved = await Attempt.findOne({ quizId: quiz._id }).select('+questionSnapshot');
    assert.equal(saved.totalQuestions, 1); assert.equal(saved.totalMarks, 1);
    assert.deepEqual(saved.questionSnapshot.map(row => row.questionText), ['New only']);
    assert.equal(response.body.data.attempt.totalQuestions, 1);
  });
  await t.test('deletion wins: no successful start or orphaned attempt can escape the deleted quiz', async () => {
    const quiz = await fixture(), pause = pausedQuestions();
    const deleting = new DeleteQuizUseCase({ quizRepository, questionRepository: pause.repository, attemptRepository, authoringBoundary: withQuizAuthoringBoundary });
    const removal = deleting.execute({ quizId: quiz._id, userId: owner }); await pause.reached;
    const read = observeStartRead(quiz._id); const beginning = start(quiz._id);
    let response;
    try { await read.reached; pause.release(); await removal; response = await beginning; }
    finally { pause.release(); read.restore(); await Promise.allSettled([removal, beginning]); }
    assert.equal(response.status, 404, JSON.stringify(response.body));
    assert.equal(await Attempt.countDocuments({ quizId: quiz._id }), 0);
    assert.equal(await Quiz.findById(quiz._id), null);
  });
  await t.test('start wins: an overlapping replacement and deletion cannot remove a participant snapshot', async () => {
    for (const remove of [false, true]) {
      const quiz = await fixture(), entered = deferred(), release = deferred(), writerRead = deferred();
      const originalInsert = Attempt.collection.insertOne;
      let intercepted = false;
      Attempt.collection.insertOne = async function (...args) {
        if (!intercepted && String(args[0]?.quizId) === String(quiz._id)) { intercepted = true; entered.resolve(); await release.promise; }
        return originalInsert.apply(this, args);
      };
      const beginning = start(quiz._id);
      let outcome;
      try {
        await entered.promise;
        const repository = { fenceForAuthoring: id => quizRepository.fenceForAuthoring(id),
          findById: async id => { const row = await quizRepository.findById(id); writerRead.resolve(); return row; },
          validateUpdate: (row, changes) => quizRepository.validateUpdate(row, changes),
          update: (id, changes) => quizRepository.update(id, changes), delete: id => quizRepository.delete(id) };
        const operation = remove ? new DeleteQuizUseCase({ quizRepository: repository, questionRepository, attemptRepository, authoringBoundary: withQuizAuthoringBoundary })
          : new UpdateQuizUseCase({ quizRepository: repository, questionRepository, attemptRepository, authoringBoundary: withQuizAuthoringBoundary });
        const mutation = operation.execute({ quizId: quiz._id, userId: owner,
          ...(remove ? {} : { updatePayload: { questions: [question('Must not replace the started quiz', 0)], totalMarks: 1 } }) })
          .then(value => ({ value }), error => ({ error }));
        await writerRead.promise; release.resolve();
        assert.equal((await beginning).status, 201);
        outcome = await mutation;
      } finally { release.resolve(); Attempt.collection.insertOne = originalInsert; await Promise.allSettled([beginning]); }
      assert.match(outcome.error?.message || '', remove ? /Cannot delete/ : /Questions cannot be replaced/);
      assert.ok(await Quiz.findById(quiz._id)); assert.equal(await Question.countDocuments({ quizId: quiz._id }), 2);
      const saved = await Attempt.findOne({ quizId: quiz._id }).select('+questionSnapshot');
      assert.deepEqual(saved.questionSnapshot.map(row => row.questionText), ['Old first', 'Old second']);
    }
  });
  await t.test('concurrent ordinary starts recover one attempt and one durable started event', async () => {
    const quiz = await fixture(), before = quiz.updatedAt.toISOString();
    const replies = await Promise.all(Array.from({ length: 3 }, () => start(quiz._id)));
    assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 200, 201]);
    assert.equal(new Set(replies.map(reply => reply.body.data.attempt._id)).size, 1);
    assert.equal(await Attempt.countDocuments({ quizId: quiz._id }), 1);
    assert.equal(await OutboxEvent.countDocuments({ eventType: 'quiz.started.v1', 'data.quizId': String(quiz._id) }), 1);
    assert.equal((await Quiz.findById(quiz._id)).updatedAt.toISOString(), before, 'Attempt starts must not look like content edits');
  });
  await t.test('event persistence failure rolls back attempt, parent fence and event, then permits a safe retry', async () => {
    const quiz = await fixture(), original = OutboxEvent.collection.insertOne;
    OutboxEvent.collection.insertOne = async () => { throw new Error('Injected attempt event storage failure'); };
    try { assert.equal((await start(quiz._id)).status, 500); }
    finally { OutboxEvent.collection.insertOne = original; }
    assert.equal(await Attempt.countDocuments({ quizId: quiz._id }), 0);
    assert.equal(await OutboxEvent.countDocuments({ 'data.quizId': String(quiz._id) }), 0);
    const unchanged = await Quiz.findById(quiz._id).select('+sourceReleaseFence'); assert.equal(unchanged.sourceReleaseFence, undefined);
    assert.equal((await start(quiz._id)).status, 201);
    assert.equal(await Attempt.countDocuments({ quizId: quiz._id }), 1);
    assert.equal(await OutboxEvent.countDocuments({ eventType: 'quiz.started.v1', 'data.quizId': String(quiz._id) }), 1);
  });
  await t.test('active draft writes prevent starts, expired writes recover and private access remains denied', async () => {
    const quiz = await fixture();
    await Quiz.updateOne({ _id: quiz._id }, { $set: { draftWriteToken: randomUUID(), draftWriteExpiresAt: new Date(Date.now() + 60000) } });
    assert.equal((await start(quiz._id)).status, 409); assert.equal(await Attempt.countDocuments({ quizId: quiz._id }), 0);
    await Quiz.updateOne({ _id: quiz._id }, { $set: { draftWriteExpiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await start(quiz._id)).status, 201);
    const privateQuiz = await fixture(); await Quiz.updateOne({ _id: privateQuiz._id }, { $set: { visibility: 'private', isPublic: false } });
    assert.equal((await start(privateQuiz._id)).status, 403);
    assert.equal(await Attempt.countDocuments({ quizId: privateQuiz._id }), 0);
    assert.equal((await Quiz.findById(privateQuiz._id).select('+sourceReleaseFence')).sourceReleaseFence, undefined);
  });
  await t.test('an overlapping bank copy and attempt preserve the committed question order, snapshot and totals', async () => {
    const quiz = await fixture(), entered = deferred(), release = deferred();
    const bank = await Bank.create({ userId: owner, fingerprint: randomUUID(), ...question('Copied bank question', 0) });
    const originalInsert = Question.collection.insertOne; let intercepted = false;
    Question.collection.insertOne = async function (...args) {
      if (!intercepted && String(args[0]?.quizId) === String(quiz._id)) { intercepted = true; entered.resolve(); await release.promise; }
      return originalInsert.apply(this, args);
    };
    const copying = copy(bank._id, quiz._id); let beginning, read;
    try {
      await Promise.race([
        entered.promise,
        copying.then(response => assert.fail(`Bank copy returned before inserting its question: ${response.status} ${JSON.stringify(response.body)}`)),
      ]);
      read = observeStartRead(quiz._id); beginning = start(quiz._id);
      await read.reached; release.resolve();
      const copied = await copying, started = await beginning;
      assert.equal(copied.status, 201, JSON.stringify(copied.body)); assert.equal(started.status, 201, JSON.stringify(started.body));
      const saved = await Attempt.findOne({ quizId: quiz._id }).select('+questionSnapshot');
      assert.equal(saved.totalQuestions, 3); assert.equal(saved.totalMarks, 3);
      assert.deepEqual(saved.questionSnapshot.map(row => row.questionText), ['Old first', 'Old second', 'Copied bank question']);
      assert.deepEqual(saved.questionSnapshot.map(row => row.questionNumber), [1, 2, 3]);
    } finally { release.resolve(); Question.collection.insertOne = originalInsert; read?.restore(); await Promise.allSettled([copying, beginning]); }
  });
  await t.test('parallel challenge copies and a participant start preserve the ten-question and immutability rules', async () => {
    const quiz = await Quiz.create({ title: 'Concurrent ranked fixture', uploader: owner, visibility: 'public', questionCount: 9, totalMarks: 9,
      isChallenge: true, challengeStatus: 'active', deadlineAt: new Date(Date.now() + 3600000), durationMinutes: 15 });
    await Question.insertMany(Array.from({ length: 9 }, (_, index) => ({ ...question(`Ranked ${index + 1}`, index), quizId: quiz._id })));
    const bank = await Bank.create({ userId: owner, fingerprint: randomUUID(), ...question('Final ranked question', 0) });
    const [left, right, started] = await Promise.all([copy(bank._id, quiz._id), copy(bank._id, quiz._id), start(quiz._id)]);
    assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.ok([201, 409].includes(left.status), JSON.stringify(left.body)); assert.ok([201, 409].includes(right.status), JSON.stringify(right.body));
    assert.ok([left, right].filter(result => result.status === 201).length <= 1);
    const current = await Quiz.findById(quiz._id), saved = await Attempt.findOne({ quizId: quiz._id }).select('+questionSnapshot');
    assert.ok(current.questionCount === 9 || current.questionCount === 10);
    assert.equal(await Question.countDocuments({ quizId: quiz._id }), current.questionCount);
    assert.equal(saved.totalQuestions, current.questionCount); assert.equal(saved.questionSnapshot.length, current.questionCount);
    assert.equal((await copy(bank._id, quiz._id)).status, 409);
  });
  await t.test('Challenge-service deletion winning a participant start cannot leave a successful orphaned attempt', async () => {
    const challenge = await published(), entered = deferred(), release = deferred();
    const original = Challenge.collection.deleteOne; let paused = false;
    Challenge.collection.deleteOne = async function (...args) {
      if (!paused && String(args[0]?._id) === challenge._id) { paused = true; entered.resolve(); await release.promise; }
      return original.apply(this, args);
    };
    const removal = challengeRequest('/' + challenge._id, { method: 'DELETE' }); let beginning, read;
    try {
      await entered.promise; read = observeStartRead(challenge._id); beginning = start(challenge._id);
      await read.reached; release.resolve();
      assert.equal((await removal).status, 200); const started = await beginning;
      assert.equal(started.status, 404, JSON.stringify(started.body));
      assert.equal(await Attempt.countDocuments({ quizId: challenge._id }), 0);
    } finally { release.resolve(); Challenge.collection.deleteOne = original; read?.restore(); await Promise.allSettled([removal, beginning]); }
  });
  await t.test('Challenge metadata and public question reads retain bank-copy counts and conceal answers', async () => {
    const challenge = await published(), bank = await Bank.create({ userId: owner, fingerprint: randomUUID(), ...question('Additional challenge question', 0) });
    assert.equal((await copy(bank._id, challenge._id)).status, 201);
    assert.equal((await challengeRequest('/' + challenge._id, { method: 'PUT', body: { title: 'Metadata update preserves questions' } })).status, 200);
    const stored = await Challenge.findById(challenge._id); assert.equal(stored.questionCount, 3);
    const read = await challengeRequest('/' + challenge._id, { method: 'GET', actor: learner }); assert.equal(read.status, 200);
    assert.equal(read.body.data.challenge.questions.length, 3);
    assert.ok(read.body.data.challenge.questions.every(row => row.correctAnswer === undefined && row.correctOption === undefined));
    assert.equal(read.body.data.challenge.questionCount, 3);
  });
  await t.test('failed Challenge publication retains the private draft and legacy questions before a safe retry', async () => {
    const body = { ...challengeBody(), isDraft: true, visibility: 'private' }, draft = await challengeRequest('', { body });
    assert.equal(draft.status, 201); const id = draft.body.data.challengeId;
    await ChallengeQuestion.insertMany(body.questions.map(row => ({ ...row, quizId: id })));
    const before = await ChallengeQuestion.find({ quizId: id }).sort({ orderIndex: 1 });
    const original = ChallengeEvent.collection.insertOne;
    ChallengeEvent.collection.insertOne = async () => { throw new Error('Injected Challenge publication event failure'); };
    try { const response = await challengeRequest('', { body: { draftId: id } }); assert.equal(response.status, 500, JSON.stringify(response.body)); }
    finally { ChallengeEvent.collection.insertOne = original; }
    const current = await Challenge.findById(id).select('+draftData');
    assert.equal(current.challengeStatus, 'draft'); assert.equal(current.isPublic, false); assert.equal(current.draftData.questions.length, 2);
    assert.deepEqual((await ChallengeQuestion.find({ quizId: id }).sort({ orderIndex: 1 })).map(row => String(row._id)), before.map(row => String(row._id)));
    const retry = await challengeRequest('', { body: { draftId: id } }); assert.equal(retry.status, 201, JSON.stringify(retry.body));
    assert.equal((await challengeRequest('', { body: { draftId: id } })).status, 200);
    assert.equal(await ChallengeQuestion.countDocuments({ quizId: id }), 2);
    assert.equal(await ChallengeEvent.countDocuments({ eventType: 'challenge.created.v1', 'data.challengeId': id }), 1);
  });
  await t.test('a participant start winning Challenge deletion keeps its snapshot and blocks deletion after retry', async () => {
    const challenge = await published(), entered = deferred(), release = deferred(), read = deferred();
    const originalInsert = Attempt.collection.insertOne, originalRead = Challenge.collection.findOne;
    let paused = false;
    Attempt.collection.insertOne = async function (...args) {
      if (!paused && String(args[0]?.quizId) === challenge._id) { paused = true; entered.resolve(); await release.promise; }
      return originalInsert.apply(this, args);
    };
    Challenge.collection.findOne = async function (...args) {
      const row = await originalRead.apply(this, args);
      if (String(args[0]?._id) === challenge._id) read.resolve();
      return row;
    };
    const beginning = start(challenge._id); let removal;
    try {
      await entered.promise; removal = challengeRequest('/' + challenge._id, { method: 'DELETE' });
      await read.promise; release.resolve();
      assert.equal((await beginning).status, 201); assert.equal((await removal).status, 409);
      assert.ok(await Challenge.findById(challenge._id)); assert.equal(await ChallengeQuestion.countDocuments({ quizId: challenge._id }), 2);
      const saved = await Attempt.findOne({ quizId: challenge._id }).select('+questionSnapshot');
      assert.deepEqual(saved.questionSnapshot.map(row => row.questionText), ['Challenge first', 'Challenge second']);
    } finally { release.resolve(); Attempt.collection.insertOne = originalInsert; Challenge.collection.findOne = originalRead; await Promise.allSettled([beginning, removal]); }
  });
  await t.test('failed Challenge parent deletion restores its question rows and permits a clean retry', async () => {
    const challenge = await published(), before = await ChallengeQuestion.find({ quizId: challenge._id }), original = Challenge.collection.deleteOne;
    Challenge.collection.deleteOne = async () => { throw new Error('Injected Challenge parent deletion failure'); };
    try { assert.equal((await challengeRequest('/' + challenge._id, { method: 'DELETE' })).status, 500); }
    finally { Challenge.collection.deleteOne = original; }
    assert.ok(await Challenge.findById(challenge._id));
    assert.deepEqual((await ChallengeQuestion.find({ quizId: challenge._id })).map(row => String(row._id)), before.map(row => String(row._id)));
    assert.equal((await challengeRequest('/' + challenge._id, { method: 'DELETE' })).status, 200);
    assert.equal(await ChallengeQuestion.countDocuments({ quizId: challenge._id }), 0);
  });
  await t.test('concurrent publication recovers the same Challenge and exactly one created event', async () => {
    const draft = await challengeRequest('', { body: { ...challengeBody(), isDraft: true } }), id = draft.body.data.challengeId;
    const replies = await Promise.all([challengeRequest('', { body: { draftId: id } }), challengeRequest('', { body: { draftId: id } })]);
    assert.deepEqual(replies.map(row => row.status).sort(), [200, 201], JSON.stringify(replies));
    assert.equal(new Set(replies.map(row => row.body.data.challenge.challengeCode)).size, 1);
    assert.equal(await ChallengeQuestion.countDocuments({ quizId: id }), 2);
    assert.equal(await ChallengeEvent.countDocuments({ eventType: 'challenge.created.v1', 'data.challengeId': id }), 1);
  });
  await t.test('invalid publication leaves a private draft unchanged and private/foreign access stays denied', async () => {
    const draft = await challengeRequest('', { body: { ...challengeBody(), isDraft: true } }), id = draft.body.data.challengeId;
    const before = await Challenge.findById(id).select('+draftData +sourceReleaseFence');
    const invalid = await challengeRequest('', { body: { draftId: id, title: 'x' } }); assert.equal(invalid.status, 400, JSON.stringify(invalid.body));
    const current = await Challenge.findById(id).select('+draftData +sourceReleaseFence');
    assert.equal(current.updatedAt.toISOString(), before.updatedAt.toISOString()); assert.equal(current.sourceReleaseFence, before.sourceReleaseFence);
    assert.equal(current.challengeStatus, 'draft'); assert.equal(current.isPublic, false); assert.deepEqual(current.draftData, before.draftData);
    assert.equal((await challengeRequest('/' + id, { method: 'GET', actor: learner })).status, 404);
    assert.equal((await challengeRequest('/' + id, { method: 'PUT', actor: learner, body: { title: 'Foreign mutation' } })).status, 403);
    assert.equal((await challengeRequest('/' + id, { method: 'DELETE', actor: learner })).status, 403);
    assert.equal((await challengeRequest('/' + id, { method: 'DELETE', actor: null })).status, 401);
    assert.ok([400, 403, 404].includes((await start(id)).status)); assert.equal(await Attempt.countDocuments({ quizId: id }), 0);
  });
  await t.test('creator practice permits deletion while retaining the immutable practice snapshot', async () => {
    const challenge = await published(), started = await start(challenge._id, owner); assert.equal(started.status, 201, JSON.stringify(started.body));
    const saved = await Attempt.findById(started.body.data.attempt._id).select('+questionSnapshot'); assert.equal(saved.isPractice, true);
    assert.equal((await challengeRequest('/' + challenge._id, { method: 'DELETE' })).status, 200);
    const retained = await Attempt.findById(saved._id).select('+questionSnapshot');
    assert.deepEqual(retained.questionSnapshot.map(row => row.questionText), ['Challenge first', 'Challenge second']);
  });
  await t.test('public concealment, owner review and embedded-only legacy challenges remain compatible', async () => {
    const challenge = await published();
    const ownerRead = await challengeRequest('/' + challenge._id, { method: 'GET' });
    assert.ok(ownerRead.body.data.challenge.questions.every(row => row.correctAnswer === 'Answer'));
    await ChallengeQuestion.deleteMany({ quizId: challenge._id });
    const legacy = await challengeRequest('/' + challenge._id, { method: 'GET', actor: learner });
    assert.equal(legacy.status, 200); assert.equal(legacy.body.data.challenge.questions.length, 2);
    assert.ok(legacy.body.data.challenge.questions.every(row => row.correctAnswer === undefined && row.explanation === undefined));
    await Challenge.updateOne({ _id: challenge._id }, { $set: { deadlineAt: new Date(Date.now() - 1000) } });
    const ended = await challengeRequest('/' + challenge._id, { method: 'GET', actor: learner });
    assert.ok(ended.body.data.challenge.questions.every(row => row.correctAnswer === 'Answer'));
  });
  await t.test('ownerless public quiz starts and restarts preserve participant history without fabricated creator events', async () => {
    const quiz = await fixture(); await Quiz.updateOne({ _id: quiz._id }, { $set: { uploader: null } });
    const started = await start(quiz._id); assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.equal((await start(quiz._id)).status, 200);
    const restarted = await start(quiz._id, learner, { forceNew: true }); assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
    assert.notEqual(restarted.body.data.attempt._id, started.body.data.attempt._id);
    assert.equal((await Attempt.findById(started.body.data.attempt._id)).status, 'abandoned');
    assert.equal(await OutboxEvent.countDocuments({ producer: 'attempt-service', 'data.quizId': String(quiz._id) }), 0);
    await Quiz.updateOne({ _id: quiz._id }, { $set: { visibility: 'private', isPublic: false } });
    assert.equal((await start(quiz._id)).status, 403); assert.equal((await start(quiz._id, null)).status, 401);
    assert.equal(await Attempt.countDocuments({ quizId: quiz._id }), 2);
  });
  await t.test('both submission aliases finish ownerless attempts from their snapshots without emitting invalid creator events', async () => {
    for (const legacy of [false, true]) {
      const quiz = await fixture(), started = await start(quiz._id), id = started.body.data.attempt._id;
      await Quiz.updateOne({ _id: quiz._id }, { $set: { uploader: null } });
      const snapshot = await Attempt.findById(id).select('+questionSnapshot');
      const path = legacy ? '/' + quiz._id + '/attempt/' + id : '/' + id + '/submit';
      const response = await attemptRequest(path, { method: legacy ? 'PUT' : 'POST', body: {
        questionStates: snapshot.questionSnapshot.map(row => ({ questionId: String(row._id), selectedAnswer: 'Answer' })),
      } });
      assert.equal(response.status, 200, JSON.stringify(response.body)); assert.equal(response.body.data.score, 2);
      assert.equal(response.body.data.attempt.status, 'completed');
      assert.equal((await attemptRequest(path, { method: legacy ? 'PUT' : 'POST' })).status, 200);
      assert.equal(await OutboxEvent.countDocuments({ eventType: 'quiz.completed.v1', 'data.attemptId': id }), 0);
    }
  });
  await t.test('guest ownerless attempts remain bound to their generated session for submission and results', async () => {
    const quiz = await fixture(); await Quiz.updateOne({ _id: quiz._id }, { $set: { uploader: null } });
    const started = await start(quiz._id, null); assert.equal(started.status, 201, JSON.stringify(started.body));
    const id = started.body.data.attempt._id, sessionId = started.body.data.sessionId;
    assert.ok(sessionId); assert.equal(started.body.data.attempt.userId, null);
    assert.equal((await attemptRequest('/' + id + '/submit', { actor: null, sessionId: randomUUID() })).status, 403);
    const submitted = await attemptRequest('/' + id + '/submit', { actor: null, sessionId });
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
    assert.equal((await attemptRequest('/' + id + '/result', { method: 'GET', actor: null, sessionId })).status, 200);
    assert.equal((await attemptRequest('/' + id + '/result', { method: 'GET', actor: null, sessionId: randomUUID() })).status, 403);
    assert.equal(await OutboxEvent.countDocuments({ producer: 'attempt-service', 'data.quizId': String(quiz._id) }), 0);
  });
  await t.test('retained attempts can finish after source removal through either submission alias', async () => {
    for (const legacy of [false, true]) {
      const quiz = await fixture(), started = await start(quiz._id), id = started.body.data.attempt._id;
      await Quiz.deleteOne({ _id: quiz._id }); await Question.deleteMany({ quizId: quiz._id });
      const response = await attemptRequest(legacy ? '/' + quiz._id + '/attempt/' + id : '/' + id + '/submit', { method: legacy ? 'PUT' : 'POST' });
      assert.equal(response.status, 200, JSON.stringify(response.body)); assert.equal(response.body.data.attempt.status, 'completed');
    }
  });
  await t.test('owned completion events keep the canonical creator and replay creates no second event through either alias', async () => {
    const { QuizCompletedPayloadSchema } = await import('../contracts/dist/v1/analytics.js');
    for (const legacy of [false, true]) {
      const quiz = await fixture(), started = await start(quiz._id), id = started.body.data.attempt._id;
      const path = legacy ? '/' + quiz._id + '/attempt/' + id : '/' + id + '/submit', method = legacy ? 'PUT' : 'POST';
      assert.equal((await attemptRequest(path, { method })).status, 200);
      let event;
      for (let count = 0; count < 100; count++) {
        event = await OutboxEvent.findOne({ eventType: 'quiz.completed.v1', 'data.attemptId': id });
        if (event) break;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      assert.ok(event, 'Completion must retain creator-scoped analytics for owned sources');
      assert.equal(event.data.creatorId, String(owner)); assert.ok(QuizCompletedPayloadSchema.safeParse(event.data).success);
      assert.equal((await attemptRequest(path, { method })).status, 200);
      assert.equal(await OutboxEvent.countDocuments({ eventType: 'quiz.completed.v1', 'data.attemptId': id }), 1);
    }
  });
  await t.test('overlapping submission aliases recover the winning completion without changing its answers or duplicating events', async () => {
    for (const legacyFirst of [false, true]) {
      const quiz = await fixture(), started = await start(quiz._id), id = started.body.data.attempt._id;
      const snapshot = await Attempt.findById(id).select('+questionSnapshot');
      const answers = selectedAnswer => ({ questionStates: snapshot.questionSnapshot.map(row => ({ questionId: String(row._id), selectedAnswer })) });
      const pause = pausedAttemptRead(id), firstPath = legacyFirst ? '/' + quiz._id + '/attempt/' + id : '/' + id + '/submit';
      const first = attemptRequest(firstPath, { method: legacyFirst ? 'PUT' : 'POST', body: answers('Wrong') }); let second;
      try {
        await pause.reached;
        second = await attemptRequest(legacyFirst ? '/' + id + '/submit' : '/' + quiz._id + '/attempt/' + id, { method: legacyFirst ? 'POST' : 'PUT', body: answers('Answer') });
        assert.equal(second.status, 200, JSON.stringify(second.body)); pause.release();
        const recovered = await first; assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
        assert.equal(recovered.body.data.score, 2); assert.equal(second.body.data.score, 2);
        const saved = await Attempt.findById(id); assert.equal(saved.score, 2); assert.equal(saved.status, 'completed');
        assert.ok(saved.answers.every(row => row.selectedAnswer === 'Answer'));
        assert.equal(await OutboxEvent.countDocuments({ eventType: 'quiz.completed.v1', 'data.attemptId': id }), 1);
        assert.equal(await attemptMongo.connection.db.collection('activities').countDocuments({ quiz: quiz._id, verb: 'quiz_attempted' }), 1);
      } finally { pause.restore(); await Promise.allSettled([first]); }
    }
  });
  await t.test('answer and time/progress saves that lose to finalization cannot modify completed answers', async () => {
    for (const operation of ['answer', 'sync-time', 'sync-progress']) {
      const quiz = await fixture(), started = await start(quiz._id), id = started.body.data.attempt._id;
      const snapshot = await Attempt.findById(id).select('+questionSnapshot'), states = selectedAnswer => snapshot.questionSnapshot.map(row => ({ questionId: String(row._id), selectedAnswer }));
      const pause = pausedAttemptRead(id), path = operation === 'sync-progress' ? '/' + quiz._id + '/attempt/' + id + '/sync-progress' : '/' + id + '/' + operation;
      const saving = attemptRequest(path, { method: operation === 'sync-progress' ? 'PUT' : 'POST', body: {
        questionId: String(snapshot.questionSnapshot[0]._id), selectedAnswer: 'Wrong', questionStates: states('Wrong'),
      } });
      try {
        await pause.reached;
        const completed = await attemptRequest('/' + id + '/submit', { body: { questionStates: states('Answer') } });
        assert.equal(completed.status, 200, JSON.stringify(completed.body)); pause.release();
        const response = await saving; assert.ok([400, 409].includes(response.status), JSON.stringify(response));
        const saved = await Attempt.findById(id); assert.equal(saved.status, 'completed'); assert.equal(saved.score, 2);
        assert.ok(saved.answers.every(row => row.selectedAnswer === 'Answer' && row.isLocked));
      } finally { pause.restore(); await Promise.allSettled([saving]); }
    }
  });
  await t.test('completion event failure rolls back answers, aggregates and activity before retry through either alias', async () => {
    for (const legacy of [false, true]) {
      const quiz = await fixture(), started = await start(quiz._id), id = started.body.data.attempt._id;
      const before = await Attempt.findById(id), original = OutboxEvent.collection.insertOne;
      const path = legacy ? '/' + quiz._id + '/attempt/' + id : '/' + id + '/submit', method = legacy ? 'PUT' : 'POST';
      OutboxEvent.collection.insertOne = async function (...args) {
        if (args[0]?.eventType === 'quiz.completed.v1') throw new Error('Injected completion event storage failure');
        return original.apply(this, args);
      };
      try { const response = await attemptRequest(path, { method }); assert.equal(response.status, 500, JSON.stringify(response.body)); }
      finally { OutboxEvent.collection.insertOne = original; }
      const unchanged = await Attempt.findById(id); assert.equal(unchanged.status, 'in_progress');
      assert.equal(unchanged.completedAt, null); assert.equal(unchanged.updatedAt.toISOString(), before.updatedAt.toISOString());
      assert.equal((await Quiz.findById(quiz._id)).totalAttempts, 0);
      assert.equal(await attemptMongo.connection.db.collection('activities').countDocuments({ quiz: quiz._id }), 0);
      assert.equal(await OutboxEvent.countDocuments({ eventType: 'quiz.completed.v1', 'data.attemptId': id }), 0);
      assert.equal((await attemptRequest(path, { method })).status, 200);
      assert.equal((await Quiz.findById(quiz._id)).totalAttempts, 1);
      assert.equal(await OutboxEvent.countDocuments({ eventType: 'quiz.completed.v1', 'data.attemptId': id }), 1);
    }
  });
  await t.test('a winning explicit restart leaves the old attempt abandoned when an older submission resumes', async () => {
    const quiz = await fixture(), started = await start(quiz._id), id = started.body.data.attempt._id, pause = pausedAttemptRead(id);
    const submitting = attemptRequest('/' + id + '/submit');
    try {
      await pause.reached; const restarted = await start(quiz._id, learner, { forceNew: true }); assert.equal(restarted.status, 201);
      pause.release(); const response = await submitting; assert.equal(response.status, 400, JSON.stringify(response.body));
      assert.equal((await Attempt.findById(id)).status, 'abandoned');
      assert.equal((await Attempt.findById(restarted.body.data.attempt._id)).status, 'in_progress');
      assert.equal(await OutboxEvent.countDocuments({ eventType: 'quiz.completed.v1', 'data.attemptId': id }), 0);
    } finally { pause.restore(); await Promise.allSettled([submitting]); }
  });
  await t.test('ranked completion and both required events roll back together while retries keep the result sealed', async () => {
    const challenge = await published(), started = await start(challenge._id), id = started.body.data.attempt._id;
    const original = OutboxEvent.collection.insertOne;
    OutboxEvent.collection.insertOne = async function (...args) {
      if (args[0]?.eventType === 'challenge.submitted.v1') throw new Error('Injected ranked submission event failure');
      return original.apply(this, args);
    };
    try { assert.equal((await attemptRequest('/' + id + '/submit')).status, 500); }
    finally { OutboxEvent.collection.insertOne = original; }
    assert.equal((await Attempt.findById(id)).status, 'in_progress');
    assert.equal(await OutboxEvent.countDocuments({ eventType: { $in: ['quiz.completed.v1', 'challenge.submitted.v1'] }, 'data.attemptId': id }), 0);
    const submitted = await attemptRequest('/' + id + '/submit'); assert.equal(submitted.status, 200);
    assert.equal(submitted.body.data.score, null); assert.equal(submitted.body.data.percentage, null);
    assert.equal(submitted.body.data.attempt.score, null); assert.equal(submitted.body.data.attempt.analytics, null);
    assert.equal(await OutboxEvent.countDocuments({ eventType: 'quiz.completed.v1', 'data.attemptId': id }), 1);
    assert.equal(await OutboxEvent.countDocuments({ eventType: 'challenge.submitted.v1', 'data.attemptId': id }), 1);
    assert.equal(await attemptMongo.connection.db.collection('activities').countDocuments({ quiz: new quizMongo.Types.ObjectId(challenge._id) }), 0);
  });
  await t.test('overlapping completions of different attempts cannot leave a stale shared quiz total', async () => {
    const peer = new quizMongo.Types.ObjectId();
    await quizMongo.connection.db.collection('users').insertOne({ _id: peer, name: 'Isolated second participant',
      email: `${peer}@example.invalid`, username: `race_${peer}`, role: 'user', tokenVersion: 0, isActive: true });
    const quiz = await fixture(), left = await start(quiz._id), right = await start(quiz._id, peer);
    const entered = deferred(), release = deferred(), original = AttemptQuiz.collection.findOneAndUpdate; let paused = false;
    AttemptQuiz.collection.findOneAndUpdate = async function (...args) {
      if (!paused && String(args[0]?._id) === String(quiz._id)) { paused = true; entered.resolve(); await release.promise; }
      return original.apply(this, args);
    };
    const first = attemptRequest('/' + left.body.data.attempt._id + '/submit');
    try {
      await entered.promise;
      const second = await attemptRequest('/' + right.body.data.attempt._id + '/submit', { actor: peer }); assert.equal(second.status, 200);
      release.resolve(); assert.equal((await first).status, 200);
      assert.equal((await Quiz.findById(quiz._id)).totalAttempts, 2);
      assert.equal(await Attempt.countDocuments({ quizId: quiz._id, status: 'completed' }), 2);
    } finally { release.resolve(); AttemptQuiz.collection.findOneAndUpdate = original; await Promise.allSettled([first]); }
  });
  await t.test('a nontransactional stale document save cannot overwrite an already finalized attempt', async () => {
    const quiz = await fixture(), started = await start(quiz._id), id = started.body.data.attempt._id;
    const stale = await Attempt.findById(id);
    assert.equal((await attemptRequest('/' + id + '/submit')).status, 200);
    stale.status = 'in_progress'; stale.score = 123;
    await assert.rejects(stale.save(), error => error.name === 'VersionError');
    const saved = await Attempt.findById(id); assert.equal(saved.status, 'completed'); assert.equal(saved.score, 0);
  });
});
