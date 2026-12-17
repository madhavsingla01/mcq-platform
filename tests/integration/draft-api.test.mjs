import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { ApiClient } from '../e2e/helpers/api-client.js';
import { clip, readyFixture, uploadFixture } from '../fixtures/media/samples.mjs';
import { Webhooks } from '../../services/ai-integration-service/dist/infrastructure/storage/webhooks.js';
import { createApp } from '../../services/ai-integration-service/dist/app.js';
import { connectDraftReplay } from '../../services/ai-integration-service/dist/infrastructure/storage/draft-replay.js';
import { connectDraftBudget } from '../../services/ai-integration-service/dist/infrastructure/storage/draft-budget.js';
import { ManageDrafts } from '../../services/ai-integration-service/dist/application/use-cases/manage-drafts.js';
import { DraftCoreClient } from '../../services/ai-integration-service/dist/infrastructure/http/draft-core-client.js';
import { InternalApiClient } from '../../services/ai-integration-service/dist/infrastructure/http/internal-api-client.js';
import { exportPdfImport, parsePdfQuestions } from '../../apps/desktop-web/src/pages/Create/pdfQuestions.js';

const sdk = createRequire(new URL('../../services/ai-integration-service/package.json', import.meta.url));
const { Client } = sdk('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = sdk('@modelcontextprotocol/sdk/client/streamableHttp.js');

async function listen(t, handler) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

const url = process.env.GATEWAY_URL;
const base = '/api/v1/ai/drafts';
const question = {
  questionText: 'Which is a primary color?', questionType: 'multiple_choice',
  options: [{ text: 'Red', optionId: 'red-option', isCorrect: true }, { text: 'Green', optionId: 'green-option' }],
  correctAnswer: 'A',
};

async function call(token, method, path, body, key) {
  const response = await fetch(url + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      'X-Request-ID': 'draft-test-' + randomUUID(),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json(), headers: response.headers };
}

function status(result, expected, code) {
  assert.equal(result.status, expected, JSON.stringify(result.body));
  if (code) assert.equal(result.body.error?.code, code);
  return result.body.data;
}

test('versioned integration draft API through Gateway, Auth, Quiz, Challenge and MongoDB', async t => {
  assert.match(process.env.MONGO_URI || '', /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const creator = new ApiClient(url);
  const other = new ApiClient(url);
  await Promise.all([creator.registerTestUser('integration_creator'), other.registerTestUser('integration_other')]);
  const token = creator.token;
  const input = { kind: 'quiz', title: 'Integration quiz fixture', questions: [question] };
  let quiz;
  let challenge;

  await t.test('authenticates, validates input and rejects publication fields', async () => {
    status(await call(null, 'GET', base), 401, 'UNAUTHENTICATED');
    status(await call(token, 'POST', base, input), 400, 'VALIDATION_ERROR');
    status(await call(token, 'POST', base, { ...input, visibility: 'public' }, randomUUID()), 400, 'VALIDATION_ERROR');
    status(await call(token, 'POST', base, { ...input, uploader: 'someone-else' }, randomUUID()), 400, 'VALIDATION_ERROR');
    status(await call(token, 'GET', base + '?page=0'), 400, 'VALIDATION_ERROR');
    status(await call(token, 'GET', base + '/bad-id'), 400, 'VALIDATION_ERROR');
  });

  await t.test('legacy Quiz challenge aliases call the manual publisher and keep answers sealed', async () => {
    const publisher = new ApiClient(url);
    await publisher.registerTestUser('legacy_challenge_publisher');
    const audio = await readyFixture(publisher, 'spoken-question.wav', 'audio');
    const explanation = 'Red is a primary color.';
    const challengeQuestion = { ...question, explanation, explanationMedia: [
      clip('audio', audio._id, 'Answer explanation', explanation, { purpose: 'speech' }),
    ] };
    for (const path of ['/api/v1/quiz/challenge', '/api/v1/quizzes/challenge']) {
      const created = status(await call(publisher.token, 'POST', path, {
        ...input, isDraft: true, durationMinutes: 15,
        deadlineAt: new Date(Date.now() + 3600000).toISOString(), questions: [challengeQuestion],
      }), 201);
      assert.equal(created.quiz.isChallenge, true);
      assert.equal(created.quiz.challengeStatus, 'active');
      assert.equal(created.quiz.metadata.savedAsDraft, false);
      const view = status(await call(publisher.token, 'GET', '/api/v1/quiz/' + created.quizId + '/questions'), 200);
      assert.equal(view.questions.length, 1);
      assert.equal(view.questions[0].correctAnswer, undefined);
      assert.equal(view.questions[0].explanation, undefined);
      assert.equal(view.questions[0].explanationMedia, undefined);
      assert.equal(view.questions[0].options[0].isCorrect, undefined);
    }
  });

  await t.test('published Quiz CRUD preserves identifiers, access, question views and versions across aliases', async () => {
    const author = new ApiClient(url);
    await author.registerTestUser('published_quiz_author');
    const { quiz: created } = status(await call(author.token, 'POST', '/api/v1/quizzes', {
      ...input, visibility: 'private',
    }), 201);
    const idPath = '/api/v1/quiz/' + created._id;
    const plainCode = created.quizCode.slice(1);
    status(await call(null, 'GET', '/api/v1/quiz/code/' + plainCode), 401);
    status(await call(other.token, 'GET', '/api/v1/quizzes/' + plainCode), 403);
    status(await call(other.token, 'DELETE', idPath), 403);
    const ownerList = status(await call(author.token, 'GET', '/api/v1/quiz/my?visibility=private'), 200);
    assert.ok(ownerList.quizzes.some(quiz => quiz._id === created._id));
    status(await call(other.token, 'GET', '/api/v1/quiz/my/' + created._id), 404);
    const ownerView = status(await call(author.token, 'GET', idPath + '/questions'), 200);
    assert.equal(ownerView.questions[0].correctAnswer, 'A');
    assert.equal(ownerView.questions[0].options[0].optionId, 'red-option');
    const { quiz: revised } = status(await call(author.token, 'PUT', '/api/v1/quizzes/' + plainCode + '/settings', {
      visibility: 'public', title: 'Revised published fixture', expectedVersion: created.version,
    }), 200);
    assert.ok(revised.version > created.version);
    status(await call(author.token, 'PUT', idPath, { title: 'Stale write', expectedVersion: created.version }), 409);
    const guestView = status(await call(null, 'GET', '/api/v1/quizzes/' + plainCode + '/questions'), 200);
    assert.equal(guestView.questions[0].correctAnswer, undefined);
    assert.equal(guestView.questions[0].options[0].isCorrect, undefined);
    const { quiz: covered } = status(await call(author.token, 'POST', idPath + '/cover', {
      imageUrl: '/media/assets/' + randomUUID(),
    }), 200);
    assert.match(covered.thumbnail, /^\/media\/assets\//);
    assert.equal(status(await call(author.token, 'DELETE', idPath + '/cover'), 200).thumbnail, '');
    const { quiz: lookedUp } = status(await call(null, 'GET', '/api/v1/quiz/code/' + plainCode), 200);
    assert.equal(lookedUp._id, created._id);
    assert.equal(lookedUp.title, 'Revised published fixture');
    assert.equal(lookedUp.attemptCount, undefined);
    const catalog = status(await call(null, 'GET', '/api/v1/quizzes?sort=top&search=Revised%20published%20fixture'), 200);
    assert.ok(catalog.quizzes.some(quiz => quiz._id === created._id));
    const revisions = '/api/v1/quiz/' + plainCode + '/revisions';
    status(await call(other.token, 'GET', revisions), 403);
    const history = status(await call(author.token, 'GET', revisions), 200);
    const edit = history.revisions.find(revision => revision.source === 'edit');
    assert.ok(edit);
    const saved = status(await call(author.token, 'GET', revisions + '/' + edit._id), 200);
    assert.equal(saved.revision.snapshot.title, revised.title);
    status(await call(author.token, 'PUT', idPath, { title: 'After the saved revision' }), 200);
    status(await call(author.token, 'POST', revisions + '/' + edit._id + '/restore', {}), 200);
    assert.equal(status(await call(author.token, 'GET', idPath), 200).quiz.title, revised.title);
    status(await call(author.token, 'DELETE', '/api/v1/quizzes/' + plainCode), 200);
    status(await call(null, 'GET', idPath), 404);
  });

  await t.test('Quiz reporting routes quarantine live challenges and keep legacy attempts readable after the deadline', async () => {
    const created = status(await call(token, 'POST', '/api/v1/quiz/challenge', {
      ...input, title: 'Quiz reporting fixture', durationMinutes: 15,
      deadlineAt: new Date(Date.now() + 3600000).toISOString(),
    }), 201);
    const { questions } = status(await call(token, 'GET', '/api/v1/quiz/' + created.quizId + '/questions'), 200);
    const learnerId = status(await call(other.token, 'GET', '/api/v1/auth/me'), 200).user._id;
    const quizPackage = createRequire(new URL('../../services/quiz-service/package.json', import.meta.url));
    const { MongoClient, ObjectId } = quizPackage('mongoose').mongo;
    const mongo = new MongoClient(process.env.MONGO_URI);
    try {
      await mongo.connect();
      const quizId = new ObjectId(created.quizId);
      const questionId = new ObjectId(questions[0]._id);
      const completedAt = new Date();
      const attempt = {
        quizId, userId: new ObjectId(learnerId), status: 'completed', score: 1, percentage: 100,
        totalQuestions: 1, totalMarks: 1, totalTime: 5, completedAt, createdAt: completedAt,
        analytics: { responseSpeed: {} },
        sessionId: 'disposable-report-fixture',
        questionSnapshot: [{ correctAnswer: 'A' }],
        answers: [{ questionId, selectedAnswer: 'A', isCorrect: true, timeTaken: 5 }],
      };
      await mongo.db().collection('attempts').insertMany([
        attempt, { ...attempt, userId: new ObjectId(created.quiz.uploader), isPractice: true },
      ]);
      const quiz = '/api/v1/quiz/' + created.quizId;
      const quizzes = '/api/v1/quizzes/' + created.quizId;
      for (const alias of [quiz, quizzes]) {
        status(await call(token, 'GET', alias + '/analytics'), 403);
        const active = status(await call(other.token, 'GET', alias + '/attempts'), 200);
        assert.deepEqual(active.attempts, []);
        assert.equal(active.quarantined, true);
      }
      const sealed = status(await call(null, 'GET', quiz + '/leaderboard'), 200);
      assert.equal(sealed.participantCount, 1);
      assert.deepEqual(sealed.leaderboard, []);
      await mongo.db().collection('quizzes').updateOne({ _id: quizId }, { $set: { deadlineAt: new Date(Date.now() - 1000) } });
      const report = status(await call(token, 'GET', quizzes + '/analytics'), 200).analytics;
      assert.equal(report.totalAttempts, 2);
      assert.equal(report.averageCompletionTimeMs, 5000);
      assert.equal(report.questionWiseAccuracy[0].correctCount, 2);
      const personal = status(await call(other.token, 'GET', quiz + '/attempts?sortBy=highest'), 200).attempts;
      assert.equal(personal.length, 1);
      assert.equal(personal[0].userId, learnerId);
      assert.equal(personal[0].sessionId, undefined);
      assert.equal(personal[0].questionSnapshot, undefined);
      const leaderboard = status(await call(null, 'GET', quiz + '/leaderboard'), 200).leaderboard;
      assert.equal(leaderboard.length, 1);
      assert.equal(leaderboard[0].user._id, learnerId);
      assert.equal(leaderboard[0].rank, 1);
    } finally {
      await mongo.close();
    }
  });

  await t.test('Quiz Core import commits replay and append through the private draft lifecycle', async () => {
    const importer = new ApiClient(url);
    await importer.registerTestUser('direct_import_owner');
    const route = '/api/v1/quiz/imports/commit';
    const commit = { idempotencyKey: randomUUID(), title: 'Direct import fixture', questions: [question],
      sections: [{ id: 'part-one', title: 'Part one' }] };
    const created = status(await call(importer.token, 'POST', route, commit), 201);
    assert.equal(created.draftId, created.quizId);
    assert.equal(created.quiz.visibility, 'private');
    assert.equal(created.insertedCount, 1);
    const replay = status(await call(importer.token, 'POST', route, commit), 200);
    assert.equal(replay.draftId, created.draftId);
    assert.equal(replay.idempotentReplay, true);

    const append = { idempotencyKey: randomUUID(), targetDraftId: created.draftId, expectedDraftVersion: created.version,
      questions: [{ ...question, questionText: 'Which of these colors is used in the fixture?' }] };
    status(await call(other.token, 'POST', route, append), 404);
    const updated = status(await call(importer.token, 'POST', route, append), 200);
    assert.equal(updated.quiz.questionCount, 2);
    assert.ok(updated.version > created.version);
    status(await call(importer.token, 'POST', route, { ...append, idempotencyKey: randomUUID() }), 409);

    const draftPath = '/api/v1/quiz/drafts/' + created.draftId;
    const { draft } = status(await call(importer.token, 'GET', draftPath), 200);
    assert.deepEqual(draft.questions.map(item => item.questionNumber), [1, 2]);
    assert.equal(draft.sections[0].id, 'part-one');
    const { draft: copy } = status(await call(importer.token, 'POST', draftPath + '/duplicate', {}), 201);
    assert.notEqual(copy._id, created.draftId);
    assert.notEqual(copy.quizCode, draft.quizCode);
    assert.equal(copy.visibility, 'private');
    const copyPath = '/api/v1/quiz/drafts/' + copy._id;
    status(await call(importer.token, 'DELETE', copyPath), 200);
    status(await call(importer.token, 'GET', copyPath), 404);
    assert.equal(status(await call(importer.token, 'GET', draftPath), 200).draft.questionCount, 2);
  });

  await t.test('creates one private quiz, replays retries and scopes keys by user', async () => {
    const key = randomUUID();
    const replies = await Promise.all([call(token, 'POST', base, input, key), call(token, 'POST', base, input, key)]);
    assert.ok(replies.every(reply => [201, 409].includes(reply.status)));
    const created = replies.find(reply => reply.status === 201);
    assert.ok(created);
    quiz = created.body.data;
    assert.equal(quiz.visibility, 'private');
    assert.equal(quiz.status, 'draft');
    assert.equal(quiz.questionCount, 1);
    assert.match(created.headers.get('cache-control'), /no-store/);
    assert.equal(created.body.requestId, created.headers.get('x-request-id'));
    const replay = status(await call(token, 'POST', base, { questions: input.questions, title: input.title, kind: 'quiz' }, key), 201);
    assert.deepEqual(replay, quiz);
    status(await call(token, 'POST', base, { ...input, title: 'Changed body' }, key), 409, 'IDEMPOTENCY_KEY_REUSED');
    const createdForOther = status(await call(other.token, 'POST', base, input, key), 201);
    assert.notEqual(createdForOther.id, quiz.id);
    const list = status(await call(token, 'GET', base + '?limit=1&kind=quiz'), 200);
    assert.deepEqual(list.drafts.map(row => row.id), [quiz.id]);
    assert.equal(list.pagination.total, 1);
    status(await call(other.token, 'GET', base + '/' + quiz.id), 404, 'DRAFT_NOT_FOUND');
    status(await call(other.token, 'PATCH', base + '/' + quiz.id, { title: 'Unauthorized title' }, randomUUID()), 404, 'DRAFT_NOT_FOUND');
  });

  await t.test('edits draft questions, preserves option IDs, and excludes a published quiz', async () => {
    const path = base + '/' + quiz.id;
    const key = randomUUID();
    const patch = { title: 'Revised integration quiz', questions: [{ ...question, questionText: 'Pick a primary color.' }] };
    const updated = status(await call(token, 'PATCH', path, patch, key), 200);
    assert.equal(updated.title, patch.title);
    const detail = status(await call(token, 'GET', path), 200);
    assert.equal(detail.questions[0].questionText, patch.questions[0].questionText);
    assert.equal(detail.questions[0].options[0].optionId, 'red-option');
    assert.equal(detail.questions[0].correctAnswer, 'A');
    assert.equal(detail.uploader, undefined);
    assert.deepEqual(status(await call(token, 'PATCH', path, patch, key), 200), updated);
    status(await call(token, 'PATCH', path, { durationMinutes: 5 }, randomUUID()), 400, 'DRAFT_INVALID');

    const published = await creator.post('/api/v1/quiz/drafts/' + quiz.id + '/publish', { visibility: 'public' });
    assert.equal(published.status, 200, JSON.stringify(published.data));
    status(await call(token, 'GET', path), 404, 'DRAFT_NOT_FOUND');
    status(await call(token, 'PATCH', path, { title: 'Edit after publishing' }, randomUUID()), 404, 'DRAFT_NOT_FOUND');
    const list = status(await call(token, 'GET', base + '?kind=quiz'), 200);
    assert.equal(list.pagination.total, 0);
  });

  await t.test('creates and updates challenge drafts through native contest authoring', async () => {
    const deadlineAt = new Date(Date.now() + 3600000).toISOString();
    const payload = { kind: 'challenge', title: 'Integration challenge fixture', questions: [question], durationMinutes: 20, deadlineAt };
    challenge = status(await call(token, 'POST', base, payload, randomUUID()), 201);
    assert.equal(challenge.visibility, 'private');
    assert.equal(challenge.kind, 'challenge');
    const path = base + '/' + challenge.id;
    const patch = { title: 'Revised integration challenge', durationMinutes: 8 };
    const updated = status(await call(token, 'PATCH', path, patch, randomUUID()), 200);
    assert.equal(updated.durationMinutes, 8);
    const detail = status(await call(token, 'GET', path), 200);
    assert.equal(detail.title, patch.title);
    assert.equal(detail.deadlineAt, deadlineAt);
    assert.equal(detail.questions[0].options[0].optionId, 'red-option');
    const list = status(await call(token, 'GET', base + '?kind=challenge&search=Revised'), 200);
    assert.deepEqual(list.drafts.map(row => row.id), [challenge.id]);
    status(await call(other.token, 'GET', path), 404, 'DRAFT_NOT_FOUND');
    status(await call(token, 'PATCH', path, { questions: Array(11).fill(question) }, randomUUID()), 400, 'DRAFT_INVALID');
    const published = await creator.post('/api/v1/challenges', { draftId: challenge.id });
    assert.equal(published.status, 201, JSON.stringify(published.data));
    status(await call(token, 'PATCH', path, patch, randomUUID()), 404, 'DRAFT_NOT_FOUND');
  });

  await t.test('a concurrent publish cannot leave a published quiz with an overwritten draft', async () => {
    const created = status(await call(token, 'POST', base, {
      ...input, title: 'Publish race fixture',
    }, randomUUID()), 201);
    const patch = { title: 'Race edit title', questions: [] };
    const path = base + '/' + created.id;
    const publish = () => creator.post('/api/v1/quiz/drafts/' + created.id + '/publish', { visibility: 'public' });
    const [updated, published] = await Promise.all([call(token, 'PATCH', path, patch, randomUUID()), publish()]);
    if (published.status === 200) {
      assert.ok([404, 409].includes(updated.status), JSON.stringify(updated.body));
      assert.equal(published.data.data.quiz.title, 'Publish race fixture');
      status(await call(token, 'GET', path), 404, 'DRAFT_NOT_FOUND');
    } else {
      assert.ok([400, 409].includes(published.status), JSON.stringify(published.data));
      assert.ok([200, 409].includes(updated.status), JSON.stringify(updated.body));
      if (updated.status === 200) {
        const detail = status(await call(token, 'GET', path), 200);
        assert.equal(detail.title, patch.title);
        assert.deepEqual(detail.questions, []);
        assert.equal((await publish()).status, 400);
      } else {
        assert.equal((await publish()).status, 200);
      }
    }
  });

  await t.test('saves an empty private draft', async () => {
    const result = status(await call(token, 'POST', base, { kind: 'quiz', title: 'Empty draft' }, randomUUID()), 201);
    assert.equal(result.questionCount, 0);
    assert.deepEqual(status(await call(token, 'GET', base + '/' + result.id), 200).questions, []);
  });

  await t.test('imports canonical JSON, PDF question text export, mapped CSV and mapped Excel as private drafts', async () => {
    const key = randomUUID();
    const path = '/api/v1/ai/imports';
    const payload = { format: 'quizfocus.quiz.v1', draft: { kind: 'quiz', title: 'Canonical JSON fixture', questions: [question] } };
    const draft = status(await call(token, 'POST', path, payload, key), 201);
    assert.equal(draft.visibility, 'private');
    assert.deepEqual(status(await call(token, 'POST', path, payload, key), 201), draft);
    status(await call(token, 'POST', path, { ...payload, draft: { ...payload.draft, questions: [question, question] } }, randomUUID()), 422);
    const pdfQuestions = parsePdfQuestions('1. What is ten minus one?\nA. Nine\nB. Eleven\nAnswer: A');
    const fromPdf = status(await call(token, 'POST', path, JSON.parse(exportPdfImport('Text PDF fixture', pdfQuestions)), randomUUID()), 201);
    assert.equal(fromPdf.visibility, 'private');
    assert.equal(fromPdf.questionCount, 1);
    const parser = createRequire(new URL('../../services/parser-service/package.json', import.meta.url));
    const excel = parser('xlsx');
    const headers = ['Question', 'Option A', 'Option B', 'Correct Answer'];
    const row = ['Which size is bigger?', 'Large', 'Small', 'A'];
    const workbook = excel.utils.book_new();
    excel.utils.book_append_sheet(workbook, excel.utils.aoa_to_sheet([headers, row]), 'Questions');
    for (const [format, bytes] of [
      ['csv', Buffer.from(headers.join(',') + '\n' + row.join(',') + '\n')],
      ['xlsx', excel.write(workbook, { type: 'buffer', bookType: 'xlsx' })],
    ]) {
      const uploaded = await uploadFixture(creator, 'integration-import.' + format, { endpoint: '/api/v1/upload', bytes });
      assert.equal(uploaded.status, 201, JSON.stringify(uploaded.data));
      const uploadId = uploaded.data.data.upload.id;
      const parsed = await creator.post('/api/v1/parser/parse/' + uploadId, {});
      assert.equal(parsed.status, 200, JSON.stringify(parsed.data));
      const mapped = await creator.post('/api/v1/parser/map/' + uploadId, {
        question: 'Question', options: ['Option A', 'Option B'], answer: 'Correct Answer',
      });
      assert.equal(mapped.status, 200, JSON.stringify(mapped.data));
      const result = status(await call(token, 'POST', path, {
        format: 'mapped-upload', uploadId, title: 'Mapped ' + format + ' fixture',
      }, randomUUID()), 201);
      assert.equal(result.visibility, 'private');
      assert.equal(result.questionCount, 1);
      assert.equal(status(await call(token, 'GET', base + '/' + result.id), 200).questions[0].correctAnswer, 'A');

      const generate = '/api/v1/quiz/generate';
      status(await call(other.token, 'POST', generate, { uploadId }), 403);
      const generated = status(await call(token, 'POST', generate, {
        uploadId, title: 'Generated ' + format + ' fixture', forceGenerate: true,
      }), 201);
      assert.equal(generated.questionCount, 1);
      assert.equal(generated.skipped, 0);
      assert.equal(generated.quiz.sourceFile.type, format);
      assert.equal(generated.quiz.visibility, 'private');
      const quizPath = '/api/v1/quiz/' + generated.quiz._id;
      assert.equal(status(await call(token, 'GET', quizPath + '/questions'), 200).questions[0].correctAnswer, 'A');
      status(await call(other.token, 'GET', quizPath), 403);
    }
  });

  await t.test('Core accepts only signed internal delegation for the bound private authoring request', async () => {
    const existing = status(await call(token, 'POST', base, { kind: 'quiz', title: 'Delegated fixture' }, randomUUID()), 201);
    const actor = (await creator.get('/api/v1/auth/me')).data.data.user._id;
    const path = '/api/v1/quiz/drafts/' + existing.id + '?scope=integration';
    const signature = (target, method) => {
      const payload = Buffer.from(JSON.stringify({
        userId: actor, method, target, expires: Math.floor(Date.now() / 1000) + 20,
      })).toString('base64url');
      return payload + '.' + createHmac('sha256', process.env.INTEGRATION_DELEGATION_SECRET).update(payload).digest('base64url');
    };
    const delegate = signature(path, 'GET');
    const header = { 'x-internal-quizfocus-delegation': delegate };
    const direct = await fetch(process.env.QUIZ_SERVICE_URL + path, { headers: header });
    assert.equal(direct.status, 200);
    assert.equal((await direct.json()).data.draft._id, existing.id);
    assert.equal((await fetch(url + path, { headers: header })).status, 401);
    const publish = '/api/v1/quiz/drafts/' + existing.id + '/publish';
    assert.equal((await fetch(process.env.QUIZ_SERVICE_URL + publish, { method: 'POST',
      headers: { 'x-internal-quizfocus-delegation': signature(publish, 'POST') },
    })).status, 401);
  });

  await t.test('OAuth MCP creates and validates media drafts through both Core services', async t => {
    const actor = (await creator.get('/api/v1/auth/me')).data.data.user._id;
    const stranger = (await other.get('/api/v1/auth/me')).data.data.user._id;
    const ownedAudio = await readyFixture(creator, 'spoken-question.wav', 'audio');
    const questionWithMedia = { ...question, accessibilityMedia: [
      clip('audio', ownedAudio._id, 'Prompt clip', 'Which is a primary color?', { purpose: 'speech' }),
    ] };
    const publicOrigin = 'https://quizfocus.example.test';
    const resource = publicOrigin + '/api/v1/ai/mcp';
    const issuer = 'https://identity.example.test';
    let authorizedAccount = actor;
    let active = true;
    const introspectionUrl = await listen(t, (req, res) => {
      req.resume();
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ active, iss: issuer, aud: resource, exp: Math.floor(Date.now() / 1000) + 30,
        scope: 'quizfocus:read quizfocus:write', quizfocus_user_id: authorizedAccount }));
    });
    const storage = await connectDraftReplay(process.env.MONGO_URI);
    t.after(() => storage.close());
    const httpCore = new DraftCoreClient(new InternalApiClient(15000), process.env.QUIZ_SERVICE_URL, process.env.CHALLENGE_SERVICE_URL);
    const service = await listen(t, createApp({ draftRate: { reads: 30, writes: 30 }, clientOrigins: [], oauth: {
      publicOrigin, issuer, introspectionUrl, clientId: 'test', clientSecret: 'local-only',
      delegationSecret: process.env.INTEGRATION_DELEGATION_SECRET,
    } }, { getCurrentUser() { throw new Error('OAuth must not use first-party auth'); } },
    { info() {}, warn() {}, error() {} }, new ManageDrafts(httpCore, storage.replay)));
    const client = new Client({ name: 'integration-media', version: '1.0.0' });
    t.after(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(new URL(service + '/api/v1/ai/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer local-oauth-test' } },
    }));
    for (const kind of ['quiz', 'challenge']) {
      const created = await client.callTool({ name: 'create_' + kind + '_draft', arguments: {
        title: 'Delegated ' + kind + ' with media', idempotencyKey: randomUUID(),
        ...(kind === 'challenge' ? { durationMinutes: 10, deadlineAt: new Date(Date.now() + 600000).toISOString() } : {}),
        questions: [questionWithMedia],
      } });
      const result = created.structuredContent.result;
      assert.equal(result.ok, true, JSON.stringify(created));
      assert.equal(result.data.visibility, 'private');
      const checked = await client.callTool({ name: 'validate_draft', arguments: { id: result.data.id } });
      assert.deepEqual(checked.structuredContent.result, { ok: true, data: { valid: true } });
    }
    authorizedAccount = stranger;
    const denied = await client.callTool({ name: 'create_quiz_draft', arguments: {
      title: 'Other account clip fixture', idempotencyKey: randomUUID(), questions: [questionWithMedia],
    } });
    assert.equal(denied.structuredContent.result.error.code, 'FORBIDDEN');
    active = false;
    await assert.rejects(client.listTools(), /Invalid or revoked OAuth access token/);
  });

  await t.test('a concurrent burst shares account limits across independent storage clients', async () => {
    const [left, right] = await Promise.all([connectDraftReplay(process.env.MONGO_URI), connectDraftReplay(process.env.MONGO_URI)]);
    try {
      const accounts = await Promise.all([left, right].map(({ db }) => connectDraftBudget(db, { reads: 15, writes: 3 })));
      const offset = Date.now() % 60_000;
      if (offset > 55_000) await delay(60_000 - offset + 20);
      const owner = randomUUID();
      const burst = await Promise.allSettled(Array.from({ length: 120 }, (_, index) => accounts[index % 2].read(owner)));
      assert.equal(burst.filter(result => result.status === 'fulfilled').length, 15);
      assert.equal(burst.filter(result => result.status === 'rejected' && result.reason.code === 'RATE_LIMITED').length, 105);
      await accounts[0].write(owner);
      await accounts[1].read(randomUUID());
    } finally {
      await Promise.all([left.close(), right.close()]);
    }
  });

  await t.test('webhook outbox retries once with the same delivery ID and keeps owner-scoped audit history', async () => {
    const require = createRequire(new URL('../../services/auth-service/package.json', import.meta.url));
    const { MongoClient } = require('mongoose').mongo;
    const connection = new MongoClient(process.env.MONGO_URI);
    await connection.connect();
    try {
      const db = connection.db();
      const requests = [];
      const webhooks = new Webhooks(db, db.collection('integration_draft_operations'),
        'fixture-secret', ['https://receiver.example.test'], async (_url, body, id) => {
          requests.push({ id, body });
          return requests.length === 1 ? 503 : 204;
        });
      await webhooks.initialize();
      const owner = (await creator.get('/api/v1/auth/me')).data.data.user._id;
      const created = await webhooks.create(owner, 'https://receiver.example.test/events?key=receiver-secret', ['draft.created']);
      assert.doesNotMatch(JSON.stringify(await db.collection('integration_webhook_subscriptions').findOne({ _id: created.id })), /receiver-secret/);
      await assert.rejects(webhooks.history('000000000000000000000001', created.id), { code: 'SUBSCRIPTION_NOT_FOUND' });
      const key = randomUUID();
      const input = { kind: 'quiz', title: 'Webhook draft fixture' };
      const draft = status(await call(token, 'POST', base, input, key), 201);
      status(await call(token, 'POST', base, input, key), 201);
      await webhooks.tick();
      assert.equal(requests.length, 1);
      const history = await webhooks.history(owner, created.id);
      assert.equal(history[0].status, 'pending');
      assert.equal(JSON.parse(requests[0].body).data.id, draft.id);
      await db.collection('integration_webhook_deliveries').updateOne({ _id: history[0].id },
        { $set: { nextAt: new Date(0), lease: 'interrupted-worker' } });
      await Promise.all([webhooks.tick(), webhooks.tick()]);
      assert.equal(requests.length, 2);
      assert.deepEqual(requests[1], requests[0]);
      const [outcome] = await webhooks.history(owner, created.id);
      assert.equal(outcome.status, 'sent');
      assert.deepEqual(outcome.audit.map(item => item.status), [503, 204]);

      const failures = await webhooks.create(owner, 'https://receiver.example.test/import-events', ['import.failed']);
      const duplicate = { format: 'quizfocus.quiz.v1', draft: { ...input, questions: [question, question] } };
      const failedKey = randomUUID();
      for (let retry = 0; retry < 2; retry++) {
        status(await call(token, 'POST', '/api/v1/ai/imports', duplicate, failedKey), 422, 'DUPLICATE_QUESTION');
      }
      await webhooks.tick();
      assert.equal(requests.length, 3);
      assert.deepEqual(JSON.parse(requests[2].body).data, { code: 'DUPLICATE_QUESTION' });
      assert.equal((await webhooks.history(owner, failures.id)).length, 1);

      const cappedOwner = randomUUID();
      const subscriptions = await Promise.allSettled(Array.from({ length: 25 }, (_, index) =>
        webhooks.create(cappedOwner, 'https://receiver.example.test/' + index, ['draft.created'])));
      assert.equal(subscriptions.filter(result => result.status === 'fulfilled').length, 20);
      assert.equal(subscriptions.filter(result => result.status === 'rejected' && result.reason.code === 'SUBSCRIPTION_LIMIT').length, 5);
    } finally {
      await connection.close();
    }
  });
});
