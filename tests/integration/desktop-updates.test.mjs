import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { ApiClient } from '../e2e/helpers/api-client.js';
import { uploadFixture, readyFixture, clip } from '../fixtures/media/samples.mjs';
import { QuizFocusClient } from '../../packages/sdk/dist/index.js';
import { computeLegacyQuestionFingerprint } from '../../services/quiz-service/dist/utils/questionFingerprint.js';
import { BankQuestionCreateResponse, BankQuestionResponse, BankQuestionListResponse, BankQuizPickerResponse } from '../../contracts/dist/v1/question-bank.js';

const expect = (response, status) => assert.equal(response.status, status, JSON.stringify(response.data));

test('desktop update APIs through the isolated Gateway', async t => {
  assert.match(process.env.MONGO_URI || '', /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const author = new ApiClient(), recipient = new ApiClient(), outsider = new ApiClient();
  const [writer, reader, other] = await Promise.all([
    author.registerTestUser('desktop_author'), recipient.registerTestUser('desktop_recipient'),
    outsider.registerTestUser('desktop_outsider'),
  ]);

  await t.test('profile CRUD validates fields and image ownership through Auth and Media without crossing account boundaries', async () => {
    const sharp = createRequire(new URL('../../services/media-service/package.json', import.meta.url))('sharp');
    const bytes = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#ff4500' } }).png().toBuffer();
    async function image(actor, purpose) {
      const form = new FormData(); form.append('image', new Blob([bytes], { type: 'image/png' }), 'profile.png'); form.append('purpose', purpose);
      const response = await fetch(actor.baseUrl + '/api/v1/media/images', { method: 'POST',
        headers: { Cookie: actor._buildCookieHeader(), 'x-csrf-token': actor.getCookie('csrfToken') }, body: form });
      const body = await response.json(); assert.equal(response.status, 201, JSON.stringify(body)); return body.data.asset;
    }
    const avatar = await image(author, 'profile-avatar'), banner = await image(author, 'profile-banner');
    const foreign = await image(outsider, 'profile-avatar'), cover = await image(author, 'quiz-cover');
    expect(await new ApiClient().post('/api/v1/media/profile-images/validate-reference', { assetId: avatar.id, purpose: 'profile-avatar' }), 401);
    for (const [field, asset] of [['avatar', foreign], ['avatar', cover], ['avatar', banner], ['banner', avatar]]) {
      expect(await author.patch('/api/v1/auth/me', { [field]: asset.url }), 400);
      expect(await author.post(`/api/v1/auth/me/${field}`, { imageUrl: asset.url }), 400);
    }
    expect(await author.post('/api/v1/auth/me/avatar', { imageUrl: avatar.url }), 200);
    expect(await author.post('/api/v1/auth/me/banner', { imageUrl: banner.url }), 200);
    const edit = { name: 'Profile CRUD fixture', phone: '+91 90000 12345', gender: 'prefer_not_to_say', bio: 'Updated profile',
      dateOfBirth: '2000-01-01', age: 0, address: { city: 'Example city' }, socialLinks: [{ platform: 'Website', url: 'https://example.com' }],
      avatar: avatar.url, banner: banner.url };
    expect(await author.patch('/api/v1/auth/me', edit), 200);
    let own = (await author.get('/api/v1/auth/me')).data.data.user;
    assert.equal(own.name, edit.name); assert.equal(own.avatar, avatar.url); assert.equal(own.banner, banner.url); assert.equal(own.age, 0);
    assert.equal(own.dateOfBirth.slice(0, 10), edit.dateOfBirth); assert.equal(own.socialLinks[0].url, edit.socialLinks[0].url);
    assert.equal((await outsider.get('/api/v1/auth/me')).data.data.user.name, other.name);
    for (const body of [{ role: 'admin' }, { isPrivate: true, isProfilePublic: true }, { address: { unknown: 'field' } },
      { dateOfBirth: 'invalid' }, { dateOfBirth: '2026-02-31' }, { socialLinks: [{ platform: 'Website', url: 'javascript:alert(1)' }] },
      { socialLinks: [{ platform: 'Website', url: 'not a website address' }] },
      { avatar: 'https://untrusted.example/image' }, { avatar: '/media/assets/11111111-1111-4111-8111-111111111111/image' }]) {
      expect(await author.patch('/api/v1/auth/me', body), 400);
    }
    expect(await author.patch('/api/v1/auth/me', { avatar: '', banner: '', dateOfBirth: '', address: {}, socialLinks: [], bio: '' }), 200);
    own = (await author.get('/api/v1/auth/me')).data.data.user;
    assert.equal(own.avatar, ''); assert.equal(own.banner, ''); assert.equal(own.dateOfBirth, null); assert.equal(own.bio, ''); assert.deepEqual(own.socialLinks, []);
    assert.equal((await author.get(`/api/v1/users/${writer.username}`)).data.data.profile.name, edit.name);
  });

  await t.test('personal CSS preferences validate, persist, remain account scoped and can be removed', async () => {
    const css = ':root { --color-bg: #101010; --color-primary: #ff4500; }';
    expect(await new ApiClient().patch('/api/v1/auth/me', { preferences: { personalThemeCss: css } }), 401);
    expect(await author.patch('/api/v1/auth/me', { preferences: { personalThemeCss: css } }), 200);
    assert.equal((await author.get('/api/v1/auth/me')).data.data.user.preferences.personalThemeCss, css);
    assert.equal((await outsider.get('/api/v1/auth/me')).data.data.user.preferences.personalThemeCss || '', '');
    for (const value of ['body { display: none; }', ':root { --color-bg: url(https://evil.example); }', 'x'.repeat(32769)]) {
      expect(await author.patch('/api/v1/auth/me', { preferences: { personalThemeCss: value } }), 400);
    }
    assert.equal((await author.get('/api/v1/auth/me')).data.data.user.preferences.personalThemeCss, css);
    expect(await author.patch('/api/v1/auth/me', { preferences: { personalThemeCss: '' } }), 200);
    assert.equal((await author.get('/api/v1/auth/me')).data.data.user.preferences.personalThemeCss, '');
  });

  await t.test('account deletion clears profile and recovery PII, prevents replay and hides the account from public reads', async () => {
    const actor = new ApiClient(), identity = await actor.registerTestUser('delete_profile');
    const peer = new ApiClient(), independent = new ApiClient();
    const [peerIdentity, independentIdentity] = await Promise.all([peer.registerTestUser('delete_peer'), independent.registerTestUser('delete_unrelated')]);
    const { MongoClient, ObjectId } = createRequire(new URL('../../services/auth-service/package.json', import.meta.url))('mongoose').mongo;
    const mongo = new MongoClient(process.env.MONGO_URI); await mongo.connect();
    try {
      const db = mongo.db(), id = new ObjectId(identity.userId);
      const peerId = new ObjectId(peerIdentity.userId), independentId = new ObjectId(independentIdentity.userId);
      await db.collection('follows').insertMany([{ follower: id, following: peerId }, { follower: peerId, following: id }, { follower: peerId, following: independentId }]);
      const blockPath = username => `/api/v1/social/users/${username}/block`;
      expect(await actor.post(blockPath(independentIdentity.username), {}), 200);
      expect(await independent.post(blockPath(identity.username), {}), 200);
      expect(await independent.post(blockPath(writer.username), {}), 200);
      await db.collection('users').updateOne({ _id: peerId }, { $set: { followersCount: 1, followingCount: 2 } });
      await db.collection('users').updateOne({ _id: id }, { $set: { phone: '+91 90000 12345', dateOfBirth: new Date('2000-01-01'),
        address: { street: 'Private street' }, banner: '/legacy/private-banner.png', socialLinks: [{ platform: 'Website', url: 'https://example.com' }] } });
      for (const name of ['authemailverifications', 'authemailverificationproofs', 'authpasswordresets']) {
        await db.collection(name).updateOne({ _id: id }, { $set: { emailSnapshot: identity.email } }, { upsert: true });
      }
      const access = actor.token;
      const result = await actor.delete('/api/v1/auth/me'); expect(result, 200);
      assert.equal(typeof result.data.data.cleanupPending, 'boolean');
      expect(await actor.get('/api/v1/auth/me'), 401);
      expect(await outsider.get(`/api/v1/users/${identity.username}`), 404);
      const deleted = await db.collection('users').findOne({ _id: id });
      assert.equal(deleted.isDeleted, true); assert.equal(deleted.phone, ''); assert.equal(deleted.banner, ''); assert.equal(deleted.dateOfBirth, null);
      assert.deepEqual(deleted.socialLinks, []); assert.equal(deleted.address?.street, undefined);
      for (const name of ['authemailverifications', 'authemailverificationproofs', 'authpasswordresets']) assert.equal(await db.collection(name).countDocuments({ _id: id }), 0);
      const replay = await fetch(process.env.GATEWAY_URL + '/api/v1/auth/me', { method: 'DELETE', headers: { Authorization: `Bearer ${access}` } });
      assert.equal(replay.status, 401);
      expect(await outsider.get('/api/v1/users/search?q=x&page=-1'), 400);
      expect(await outsider.get('/api/v1/users/search?q[]=x'), 400);
      const deadline = Date.now() + 15000;
      let remaining, completion;
      do {
        remaining = await db.collection('users').findOne({ _id: id });
        completion = await db.collection('authsecurityaudits').findOne({ event: 'account_cleanup', actorId: identity.userId });
        if (!remaining.deletionCleanup && completion) break;
        await delay(100);
      } while (Date.now() < deadline);
      assert.equal(remaining.deletionCleanup, undefined, 'the running Auth worker must finish queued cleanup');
      assert.ok(completion);
      assert.equal(await db.collection('follows').countDocuments({ $or: [{ follower: id }, { following: id }] }), 0);
      assert.equal(await db.collection('follows').countDocuments({ follower: peerId, following: independentId }), 1);
      assert.equal(await db.collection('blocks').countDocuments({ $or: [{ blocker: id }, { blocked: id }] }), 0);
      assert.equal(await db.collection('blocks').countDocuments({ blocker: independentId, blocked: new ObjectId(writer.userId) }), 1);
      const repaired = await db.collection('users').findOne({ _id: peerId });
      assert.deepEqual([repaired.followersCount, repaired.followingCount], [0, 1]);
    } finally { await mongo.close(); }
  });

  await t.test('question bank copies preserve ownership, independent snapshots, scoring totals and quiz attempt rules', async () => {
    const bankAuthor = new ApiClient();
    await bankAuthor.registerTestUser('bank_owner');
    const question = { questionText: 'Bank copy fixture', questionType: 'multiple_choice',
      options: [{ label: 'A', text: 'First', isCorrect: true }, { label: 'B', text: 'Second', isCorrect: false }], correctAnswer: 'A' };
    const bank = await bankAuthor.post('/api/v1/quiz/bank', question);
    expect(bank, 201);
    const bankId = bank.data.data._id;
    const created = await bankAuthor.post('/api/v1/quiz/manual', { title: 'Bank copy target', visibility: 'private', questions: [question] });
    expect(created, 201);
    const quizId = created.data.data.quizId;
    const copyRoute = `/api/v1/quiz/bank/use/${bankId}`;
    expect(await outsider.post(copyRoute, { targetQuizId: quizId }), 404);
    const copied = await bankAuthor.post(copyRoute, { targetQuizId: quizId });
    expect(copied, 201);
    const copyId = copied.data.data._id;
    const quiz = (await bankAuthor.get(`/api/v1/quiz/${quizId}`)).data.data.quiz;
    assert.equal(quiz.questionCount, 2); assert.equal(quiz.totalMarks, 2);
    expect(await bankAuthor.put(`/api/v1/quiz/bank/${bankId}`, { questionText: 'Changed only in bank' }), 200);
    let questions = (await bankAuthor.get(`/api/v1/quiz/${quizId}/questions`)).data.data.questions;
    assert.equal(questions.find(item => item._id === copyId).questionText, question.questionText);
    const incomplete = await bankAuthor.post('/api/v1/quiz/bank', { questionText: 'Unfinished bank draft',
      options: [{ label: 'A', text: 'First' }, { label: 'B', text: 'Second' }] }); expect(incomplete, 201);
    expect(await bankAuthor.post(`/api/v1/quiz/bank/use/${incomplete.data.data._id}`, { targetQuizId: quizId }), 400);
    const draft = await bankAuthor.post('/api/v1/quiz/manual', { title: 'Incomplete bank draft target', isDraft: true, questions: [question] }); expect(draft, 201);
    expect(await bankAuthor.post(`/api/v1/quiz/bank/use/${incomplete.data.data._id}`, { targetQuizId: draft.data.data.quizId }), 201);
    expect(await bankAuthor.post(`/api/v1/quiz/drafts/${draft.data.data.quizId}/publish`, {}), 400);
    assert.equal((await bankAuthor.get(`/api/v1/quiz/drafts/${draft.data.data.quizId}`)).data.data.draft.metadata.savedAsDraft, true);
    const unsupported = await bankAuthor.post('/api/v1/quiz/manual', { title: 'Unsupported graded type draft', isDraft: true,
      questions: [{ questionText: 'Paragraph input', questionType: 'paragraph' }] }); expect(unsupported, 201);
    expect(await bankAuthor.post(`/api/v1/quiz/drafts/${unsupported.data.data.quizId}/publish`, {}), 400);
    expect(await bankAuthor.post(`/api/v1/quiz/${quizId}/attempt`, {}), 201);
    expect(await bankAuthor.post(copyRoute, { targetQuizId: quizId }), 409);
    questions = (await bankAuthor.get(`/api/v1/quiz/${quizId}/questions`)).data.data.questions;
    assert.equal(questions.length, 2);
    const limited = await bankAuthor.post('/api/v1/quiz/manual', { title: 'Bank challenge limit', isChallenge: true, isDraft: true,
      durationMinutes: 15, deadlineAt: new Date(Date.now() + 86400000).toISOString(), questions: Array.from({ length: 10 }, () => question) });
    expect(limited, 201);
    expect(await bankAuthor.post(copyRoute, { targetQuizId: limited.data.data.quizId }), 409);
    expect(await outsider.delete(`/api/v1/quiz/bank/${bankId}`), 404);
    expect(await bankAuthor.delete(`/api/v1/quiz/bank/${bankId}`), 200);
    questions = (await bankAuthor.get(`/api/v1/quiz/${quizId}/questions`)).data.data.questions;
    assert.equal(questions.find(item => item._id === copyId).questionText, question.questionText);
  });

  await t.test('question bank validates payloads, media ownership, partial updates and optimistic conflicts through Gateway', async () => {
    const bankOwner = new ApiClient();
    const identity = await bankOwner.registerTestUser('bank_validation');
    const root = '/api/v1/quiz/bank';
    expect(await new ApiClient().post(root, { questionText: 'Not authenticated' }), 401);
    for (const input of [{}, { questionText: 'Invalid', options: [null] }, { questionText: 'Invalid', options: 'wrong' },
      { questionText: 'Invalid', userId: other.userId }, { questionText: 'Invalid', version: 500 },
      { questionText: 'Invalid', tags: [{}] }, { questionText: 'Invalid', correctAnswer: 'x'.repeat(65537) }]) {
      expect(await bankOwner.post(root, input), 400);
    }
    for (const query of ['page=bad', 'limit=101', 'search[]=term', 'search=' + 'x'.repeat(201)]) expect(await bankOwner.get(root + '?' + query), 400);
    const own = await readyFixture(bankOwner, 'spoken-question.wav', 'audio');
    const foreign = await readyFixture(outsider, 'spoken-question.wav', 'audio');
    const question = { questionText: 'Bank validation prompt', questionType: 'multiple_choice', category: 'Science', tags: ['bank-crud'],
      options: [{ label: 'A', text: 'First', isCorrect: true }, { label: 'B', text: 'Second', isCorrect: false }], correctAnswer: 'A',
      accessibilityMedia: [clip('audio', own._id, 'Prompt recording', 'Bank validation prompt')] };
    expect(await bankOwner.post(root, { ...question, accessibilityMedia: [clip('audio', foreign._id, 'Foreign recording', 'Prompt')] }), 403);
    const created = await bankOwner.post(root, question); expect(created, 201);
    BankQuestionCreateResponse.parse(created.data);
    const item = created.data.data, route = root + '/' + item._id;
    const duplicate = await bankOwner.post(root, question); expect(duplicate, 200);
    assert.equal(duplicate.data.isDuplicate, true); assert.equal(duplicate.data.data._id, item._id);
    expect(await outsider.get(route), 404);
    expect(await outsider.put(route, { explanation: 'Foreign edit' }), 404);
    expect(await bankOwner.put(route, { accessibilityMedia: [clip('audio', foreign._id, 'Foreign recording', 'Prompt')] }), 403);
    const changes = await Promise.all(['First edit', 'Second edit'].map(explanation => bankOwner.put(route, { explanation, version: item.version })));
    assert.deepEqual(changes.map(result => result.status).sort(), [200, 409]);
    let saved = (await bankOwner.get(route)).data.data;
    BankQuestionResponse.parse((await bankOwner.get(route)).data);
    BankQuizPickerResponse.parse((await bankOwner.get('/api/v1/quiz/my?includeDrafts=true&page=1&limit=20')).data);
    assert.equal(saved.version, item.version + 1); assert.equal(saved.options.length, 2); assert.equal(saved.correctAnswer, 'A');
    assert.equal(saved.accessibilityMedia[0].assetId, own._id);
    expect(await bankOwner.put(route, { explanation: 'Stale edit', version: item.version }), 409);
    expect(await bankOwner.put(route, {}), 400);
    const list = await bankOwner.get(root + '?search=validation&category=Science&tag=bank-crud&limit=1&page=1'); expect(list, 200);
    BankQuestionListResponse.parse(list.data);
    assert.match(list.headers.get('cache-control'), /private.*no-store/);
    assert.equal(list.data.data.total, 1); assert.equal(list.data.data.items[0]._id, item._id);
    const target = await bankOwner.post('/api/v1/quiz/manual', { title: 'Bank media boundary', isDraft: true, questions: [question] }); expect(target, 201);
    const requireQuiz = createRequire(new URL('../../services/quiz-service/package.json', import.meta.url));
    const { MongoClient, ObjectId } = requireQuiz('mongodb');
    const mongo = await MongoClient.connect(process.env.MONGO_URI);
    try {
      const bank = mongo.db().collection('questionbanks');
      await bank.updateOne({ _id: new ObjectId(item._id), userId: new ObjectId(identity.userId) }, { $set: { accessibilityMedia: [clip('audio', foreign._id, 'Legacy foreign recording', 'Prompt')] } });
      expect(await bankOwner.post(root + '/use/' + item._id, { targetQuizId: target.data.data.quizId }), 403);
      assert.equal((await bankOwner.get(`/api/v1/quiz/${target.data.data.quizId}/questions`)).data.data.questions.length, 1);
      await bank.updateOne({ _id: new ObjectId(item._id) }, { $set: { accessibilityMedia: [] } });
    } finally { await mongo.close(); }
    expect(await bankOwner.put(route, { explanation: '', accessibilityMedia: [], correctAnswer: null, version: saved.version }), 200);
    saved = (await bankOwner.get(route)).data.data;
    assert.equal(saved.explanation, ''); assert.deepEqual(saved.accessibilityMedia, []); assert.equal(saved.correctAnswer, null);
    expect(await outsider.request('DELETE', route, { body: { version: saved.version } }), 404);
    expect(await bankOwner.request('DELETE', route, { body: { version: item.version } }), 409);
    expect(await bankOwner.request('DELETE', route, { body: { version: '3' } }), 400);
    expect(await bankOwner.get(route), 200);
    expect(await bankOwner.request('DELETE', route, { body: { version: saved.version } }), 200);
    expect(await bankOwner.request('DELETE', route, { body: { version: saved.version } }), 404);
    expect(await bankOwner.get(route), 404);
  });

  await t.test('bank duplicate prevention includes answers and media, handles old fingerprints and serializes concurrent ordinary creates', async () => {
    const bankOwner = new ApiClient(), independent = new ApiClient();
    const [identity] = await Promise.all([bankOwner.registerTestUser('bank_duplicates'), independent.registerTestUser('bank_independent')]);
    const root = '/api/v1/quiz/bank';
    const first = { questionText: 'Answer semantics fixture', questionType: 'short_answer', correctAnswer: 'First answer' };
    const original = await bankOwner.post(root, first); expect(original, 201);
    const requireQuiz = createRequire(new URL('../../services/quiz-service/package.json', import.meta.url));
    const { MongoClient, ObjectId } = requireQuiz('mongodb');
    const mongo = await MongoClient.connect(process.env.MONGO_URI);
    try {
      const bank = mongo.db().collection('questionbanks');
      await bank.updateOne({ _id: new ObjectId(original.data.data._id) }, {
        $set: { fingerprint: computeLegacyQuestionFingerprint(first) }, $unset: { deduplicated: '', version: '' },
      });
      const retry = await bankOwner.post(root, first); expect(retry, 200);
      assert.equal(retry.data.data._id, original.data.data._id, 'legacy records remain discoverable without a destructive hash migration');
      const legacyEdit = await bankOwner.put(root + '/' + original.data.data._id, { explanation: 'Legacy partial edit', version: 1 }); expect(legacyEdit, 200);
      assert.equal(legacyEdit.data.data.version, 2); assert.equal(legacyEdit.data.data.correctAnswer, first.correctAnswer);
      const second = await bankOwner.post(root, { ...first, correctAnswer: 'Second answer' }); expect(second, 201);
      assert.notEqual(second.data.data._id, original.data.data._id);
      expect(await bankOwner.put(root + '/' + second.data.data._id, { correctAnswer: 'First answer', version: 1 }), 409);
      await bank.updateMany({ userId: new ObjectId(identity.userId), questionText: first.questionText }, { $set: { createdAt: new Date('2020-01-01T00:00:00.000Z') } });
      const pages = await Promise.all([1, 2].map(page => bankOwner.get(root + '?search=Answer%20semantics&limit=1&page=' + page)));
      assert.ok(pages.every(page => page.status === 200 && page.data.data.total === 2));
      assert.notEqual(pages[0].data.data.items[0]._id, pages[1].data.data.items[0]._id);
      const concurrent = { questionText: 'Concurrent ordinary create', questionType: 'short_answer', correctAnswer: 'One record' };
      const replies = await Promise.all(Array.from({ length: 6 }, () => bankOwner.post(root, concurrent)));
      assert.equal(replies.filter(reply => reply.status === 201).length, 1);
      assert.ok(replies.every(reply => [200, 201].includes(reply.status)), JSON.stringify(replies));
      assert.equal(new Set(replies.map(reply => reply.data.data._id)).size, 1);
      assert.equal(await bank.countDocuments({ userId: new ObjectId(identity.userId), questionText: concurrent.questionText }), 1);
      expect(await bankOwner.post(root + '?force=true', concurrent), 201);
      expect(await bankOwner.post(root, { ...concurrent, force: true }), 201);
      assert.equal(await bank.countDocuments({ userId: new ObjectId(identity.userId), questionText: concurrent.questionText }), 3);
      expect(await independent.post(root, concurrent), 201);
      const ownedAudio = await readyFixture(bankOwner, 'spoken-question.wav', 'audio');
      const otherAudio = await readyFixture(bankOwner, 'choice-a.wav', 'audio');
      const mediaQuestion = { ...first, questionText: 'Same text with distinct media' };
      const mediaOne = await bankOwner.post(root, { ...mediaQuestion, accessibilityMedia: [clip('audio', ownedAudio._id, 'Audio', 'Prompt')] }); expect(mediaOne, 201);
      const mediaTwo = await bankOwner.post(root, { ...mediaQuestion, accessibilityMedia: [clip('audio', otherAudio._id, 'Audio', 'Prompt')] }); expect(mediaTwo, 201);
      assert.notEqual(mediaOne.data.data._id, mediaTwo.data.data._id);
      const bulkQuiz = await bankOwner.post('/api/v1/quiz/manual', { title: 'Bulk question bank fixture', isDraft: true,
        questions: [first, { ...first, correctAnswer: 'Second answer' }] }); expect(bulkQuiz, 201);
      expect(await outsider.post(root + '/from-quiz/' + bulkQuiz.data.data.quizId, {}), 403);
      for (let attempt = 0; attempt < 2; attempt++) {
        const copied = await bankOwner.post(root + '/from-quiz/' + bulkQuiz.data.data.quizId, {}); expect(copied, 200);
        assert.equal(copied.data.data.addedCount, 0); assert.equal(copied.data.data.duplicateCount, 2);
      }
    } finally { await mongo.close(); }
  });

  await t.test('quiz replacement validates the full edit before changing saved questions or metadata', async () => {
    const owner = new ApiClient(); await owner.registerTestUser('quiz_edit_recovery');
    const question = { questionText: 'Original saved question', options: [{ label: 'A', text: 'One', isCorrect: true }, { label: 'B', text: 'Two', isCorrect: false }], correctAnswer: 'A' };
    const created = await owner.post('/api/v1/quiz/manual', { title: 'Retained quiz', visibility: 'public', questions: [question] }); expect(created, 201);
    const route = '/api/v1/quiz/' + created.data.data.quizId;
    const before = (await owner.get(route + '/questions')).data.data.questions;
    const replacement = [{ ...question, questionText: 'Replacement should not commit' }];
    expect(await new ApiClient().put(route, { title: 'Unauthorized', questions: replacement }), 401);
    expect(await outsider.put(route, { title: 'Foreign edit', questions: replacement }), 403);
    expect(await owner.put(route, { title: 'x'.repeat(71), questions: replacement }), 400);
    const after = (await owner.get(route + '/questions')).data.data.questions;
    assert.deepEqual(after.map(question => question._id), before.map(question => question._id));
    assert.equal(after[0].questionText, 'Original saved question');
    const saved = (await owner.get(route)).data.data.quiz;
    assert.equal(saved.title, 'Retained quiz'); assert.equal(saved.questionCount, 1); assert.equal(saved.totalMarks, 1);
  });

  await t.test('ordinary quiz edits preserve written, dropdown and multiple-select question semantics', async () => {
    const owner = new ApiClient(); await owner.registerTestUser('quiz_edit_types');
    const original = { questionText: 'First question', options: [{ label: 'A', text: 'One', isCorrect: true }, { label: 'B', text: 'Two', isCorrect: false }], correctAnswer: 'A' };
    const created = await owner.post('/api/v1/quiz/manual', { title: 'Type preservation', visibility: 'private', questions: [original] }); expect(created, 201);
    const route = '/api/v1/quiz/' + created.data.data.quizId;
    const questions = [
      { questionText: 'Written answer', questionType: 'short_answer', correctAnswer: 'Preserve this answer', marks: 2 },
      { questionText: 'Choose two', questionType: 'checkboxes', options: [{ label: 'A', text: 'One', isCorrect: true }, { label: 'B', text: 'Two', isCorrect: true }, { label: 'C', text: 'Three', isCorrect: false }], correctAnswer: ['A', 'B'], marks: 3 },
      { questionText: 'Choose from dropdown', questionType: 'dropdown', options: original.options, correctAnswer: 'A', marks: 4 },
    ];
    expect(await owner.put(route, { questions }), 200);
    const saved = (await owner.get(route + '/questions')).data.data.questions;
    assert.deepEqual(saved.map(question => question.questionType), ['short_answer', 'checkboxes', 'dropdown']);
    assert.equal(saved[0].correctAnswer, 'Preserve this answer'); assert.deepEqual(saved[1].correctAnswer, ['A', 'B']);
    assert.deepEqual(saved[1].options.map(option => option.isCorrect), [true, true, false]);
    const quiz = (await owner.get(route)).data.data.quiz;
    assert.equal(quiz.questionCount, 3); assert.equal(quiz.totalMarks, 9); assert.equal(quiz.visibility, 'private');
  });

  await t.test('service root explains how to reach its health endpoint', async () => {
    const response = await new ApiClient(process.env.MEDIA_SERVICE_URL).get('/');
    expect(response, 200);
    assert.equal(response.data.service, 'media-service');
    assert.equal(response.data.health, '/api/v1/health');
    expect(await author.get('/'), 200);
  });

  await t.test('search matches rows beyond the preview and stays owner scoped', async () => {
    const rows = Array.from({ length: 13 }, (_, index) =>
      `${index === 12 ? 'Hidden target' : 'Example ' + index},0,1,A`).join('\n');
    const uploaded = await uploadFixture(author, 'desktop-rows.csv', {
      endpoint: '/api/v1/upload', bytes: Buffer.from('Question,Option A,Option B,Correct Answer\n' + rows),
    });
    expect(uploaded, 201);
    const id = uploaded.data.data.upload.id;
    expect(await author.post(`/api/v1/parser/parse/${id}`, {}), 200);
    const path = `/api/v1/parser/preview/${id}/search?q=hidden%20target`;
    const found = await author.get(path);
    expect(found, 200);
    assert.equal(found.data.data.total, 1);
    assert.equal(found.data.data.matches[0].index, 12);
    expect(await outsider.get(path), 403);
  });

  await t.test('public profile list and private owner view stay separate', async () => {
    const questions = [{ questionText: 'Which number is smaller?', questionType: 'multiple_choice', correctAnswer: 'A',
      options: [{ text: '1', isCorrect: true }, { text: '2' }] }];
    for (const visibility of ['public', 'private', 'unlisted']) {
      expect(await author.post('/api/v1/quiz/manual', {
        visibility, title: visibility + ' profile fixture', questions, tags: [visibility + '-profile-fixture'],
      }), 201);
    }
    const route = '/api/v1/users/' + writer.username + '/quizzes';
    for (const actor of [author, outsider]) {
      const result = await actor.get(route);
      expect(result, 200);
      assert.deepEqual(result.data.data.quizzes.map(quiz => quiz.visibility), ['public']);
    }
    const ownerView = await author.get(route + '?visibility=private');
    expect(ownerView, 200);
    assert.deepEqual(ownerView.data.data.quizzes.map(quiz => quiz.visibility), ['private']);
    expect(await outsider.get(route + '?visibility=private'), 403);
    const tags = await outsider.get('/api/v1/search/trending-tags?order=recent&limit=30');
    expect(tags, 200);
    assert.ok(tags.data.data.tags.some(tag => tag.tag === 'public-profile-fixture'));
    assert.ok(tags.data.data.tags.every(tag => Object.keys(tag).length === 1 && !['private-profile-fixture', 'unlisted-profile-fixture'].includes(tag.tag)));
  });

  await t.test('clearing and removing a chat only affect the requesting participant', async () => {
    const started = await author.post('/api/v1/messages/start', { recipientId: other.userId, initialMessage: 'Only the author will clear this' });
    expect(started, 200);
    const { conversation, message } = started.data.data;
    const root = '/api/v1/messages/conversations/' + conversation._id;
    const inbox = '/api/v1/messages/conversations';
    const contains = response => response.data.data.conversations.some(item => item._id === conversation._id);
    expect(await recipient.post(root + '/clear', {}), 404);
    expect(await recipient.delete(root), 404);

    expect(await author.post(root + '/clear', {}), 200);
    const cleared = await author.get(root);
    expect(cleared, 200);
    assert.deepEqual(cleared.data.data.messages, []);
    assert.deepEqual((await author.get(root + '?match=closest&q=clear')).data.data.messages, []);
    expect(await author.get(root + '?before=' + message._id), 400);
    assert.equal((await outsider.get(root)).data.data.messages[0]._id, message._id);
    assert.ok(contains(await author.get(inbox)));

    expect(await author.delete(root), 200);
    assert.equal(contains(await author.get(inbox)), false);
    assert.ok(contains(await outsider.get(inbox)));
    expect(await outsider.post(root + '/messages', { text: 'New message after removal' }), 201);
    assert.ok(contains(await author.get(inbox)));
    assert.deepEqual((await author.get(root)).data.data.messages.map(item => item.text), ['New message after removal']);
  });

  await t.test('SDK creates and edits private drafts through the live API', async () => {
    const client = new QuizFocusClient({ baseUrl: author.baseUrl, accessToken: () => author.token });
    const draft = await client.challenges.createDraft({ title: 'SDK live challenge' }, { idempotencyKey: randomUUID() });
    assert.equal(draft.visibility, 'private');
    assert.equal(draft.kind, 'challenge');
    await client.drafts.update(draft.id, { title: 'SDK challenge revised' }, { idempotencyKey: randomUUID() });
    assert.equal((await client.drafts.get(draft.id)).title, 'SDK challenge revised');
    assert.equal((await client.challenges.listDrafts({ search: 'SDK challenge revised' })).drafts[0].id, draft.id);
  });

  await t.test('written answers autosave, clear and submit without locking a ranked attempt early', async () => {
    const challenge = await author.post('/api/v1/challenges', {
      title: 'Written answer fixture', durationMinutes: 10, deadlineAt: new Date(Date.now() + 600_000).toISOString(),
      questions: [{ questionType: 'short_answer', questionText: 'Type the word orange.', correctAnswer: 'orange' }],
    });
    expect(challenge, 201);
    const id = challenge.data.data.challengeId;
    const started = await recipient.post(`/api/v1/quiz/${id}/attempt`, {});
    expect(started, 201);
    const attempt = started.data.data.attempt;
    const route = `/api/v1/quiz/${id}/attempt/${attempt._id}`;
    const now = Date.now() - 2000;
    const sync = (selectedAnswer, seconds) => {
      const submittedAt = new Date(now + seconds * 1000).toISOString();
      return recipient.put(route + '/sync-progress', { questionStates: [{
        questionId: attempt.answers[0].questionId, selectedAnswer, submittedAt, lastClientUpdatedAt: submittedAt,
      }] });
    };
    const typed = await sync('or', 0);
    expect(typed, 200);
    assert.equal(typed.data.data.attempt.answers[0].selectedAnswer, 'or');
    assert.equal(typed.data.data.attempt.answers[0].isLocked, false);
    const cleared = await sync(null, 1);
    expect(cleared, 200);
    assert.equal(cleared.data.data.attempt.answers[0].selectedAnswer, null);
    const stale = await sync('or', 0);
    expect(stale, 200);
    assert.equal(stale.data.data.attempt.answers[0].selectedAnswer, null);
    const final = await recipient.put(route, { questionStates: [{
      questionId: attempt.answers[0].questionId, selectedAnswer: 'orange', submittedAt: new Date().toISOString(),
    }] });
    expect(final, 200);
    assert.equal(final.data.data.attempt.answers[0].selectedAnswer, 'orange');
    assert.equal(final.data.data.score, null);
  });

  await t.test('chat uploads require a visible message and its conversation membership', async () => {
    const started = await author.post('/api/v1/messages/start', { recipientId: reader.userId, initialMessage: 'Attachment fixture' });
    assert.ok([200, 201].includes(started.status), JSON.stringify(started.data));
    const conversationId = started.data.data.conversation._id;
    const root = `/api/v1/media/chat/${conversationId}`;
    const form = new FormData();
    form.set('kind', 'document');
    form.set('file', new Blob(['Private text attachment'], { type: 'text/plain' }), 'private.txt');
    const response = await fetch(author.baseUrl + root + '/attachments', {
      method: 'POST', body: form, headers: { Authorization: 'Bearer ' + author.token },
    });
    assert.equal(response.status, 201, JSON.stringify(await response.clone().json()));
    const asset = (await response.json()).data;
    expect(await recipient.get(root + '/attachments/' + asset.id), 404);
    const metadata = await author.get(root + '/attachments/' + asset.id);
    expect(metadata, 200);
    const proof = metadata.data.data.proof;
    const send = `/api/v1/messages/conversations/${conversationId}/messages`;
    expect(await recipient.post(send, { attachmentProof: proof }), 400);
    const second = await author.post('/api/v1/messages/start', { recipientId: other.userId, initialMessage: 'Second conversation' });
    expect(await author.post(`/api/v1/messages/conversations/${second.data.data.conversation._id}/messages`, { attachmentProof: proof }), 400);
    const sent = await author.post(send, { attachmentProof: proof, text: 'Review this attachment', clientMessageId: randomUUID() });
    expect(sent, 201);
    const message = sent.data.data.message;
    assert.equal(message.media.assetId, asset.id);
    assert.equal(message.isForwarded, false);
    assert.equal(message.text, 'Review this attachment');
    assert.equal(message.attachmentProof, undefined);
    const content = root + '/messages/' + message._id + '/attachments/' + asset.id;
    expect(await outsider.get(content), 404);
    expect(await recipient.get('/api/v1/media/assets/' + asset.id + '/access'), 404);
    const accessible = await fetch(recipient.baseUrl + content, {
      headers: { Authorization: 'Bearer ' + recipient.token, Range: 'bytes=0-6' },
    });
    assert.equal(accessible.status, 206);
    assert.equal(accessible.headers.get('content-disposition'), 'attachment; filename="private.txt"');
    assert.equal(await accessible.text(), 'Private');
    const forwardConversation = second.data.data.conversation._id;
    const forwardPath = '/api/v1/messages/conversations/' + forwardConversation;
    const denied = await outsider.post(forwardPath + '/messages', { text: 'Attempted forward', forwardedMessageId: message._id });
    expect(denied, 404);
    const copy = await fetch(author.baseUrl + '/api/v1/media/chat/' + forwardConversation + '/attachments', {
      method: 'POST', body: form, headers: { Authorization: 'Bearer ' + author.token },
    });
    assert.equal(copy.status, 201);
    const copyId = (await copy.json()).data.id;
    const copyMetadata = await author.get('/api/v1/media/chat/' + forwardConversation + '/attachments/' + copyId);
    const forwarded = await author.post(forwardPath + '/messages', {
      forwardedMessageId: message._id, attachmentProof: copyMetadata.data.data.proof, text: 'Review this attachment',
    });
    expect(forwarded, 201);
    assert.equal(forwarded.data.data.message.isForwarded, true);
    assert.equal(forwarded.data.data.message.forwardedMessageId, undefined);
    const sharedHistory = await outsider.get(forwardPath);
    expect(sharedHistory, 200);
    assert.equal(sharedHistory.data.data.messages.at(-1).isForwarded, true);
    assert.equal(sharedHistory.data.data.messages.at(-1).media.assetId, copyId);
    const videoUpload = await uploadFixture(author, 'gesture-a.mp4', {
      kind: 'video', endpoint: root + '/attachments', key: null,
    });
    expect(videoUpload, 202);
    const videoId = videoUpload.data.data.id;
    let video;
    for (let tries = 0; tries < 30; tries++) {
      const status = await author.get(root + '/attachments/' + videoId);
      expect(status, 200);
      video = status.data.data;
      if (video.status === 'ready' || video.status === 'failed') break;
      await delay(500);
    }
    assert.equal(video?.status, 'ready');
    const videoMessage = await author.post(send, { attachmentProof: video.proof });
    expect(videoMessage, 201);
    assert.equal(videoMessage.data.data.message.type, 'video');
    const videoUrl = root + '/messages/' + videoMessage.data.data.message._id + '/attachments/' + videoId;
    const playback = await fetch(recipient.baseUrl + videoUrl, {
      headers: { Authorization: 'Bearer ' + recipient.token, Range: 'bytes=0-63' },
    });
    assert.equal(playback.status, 206);
    assert.equal(playback.headers.get('content-type'), 'video/mp4');
    assert.equal((await playback.arrayBuffer()).byteLength, 64);
    expect(await author.delete(`/api/v1/messages/${message._id}`), 200);
    expect(await recipient.get(content), 404);
  });

  await t.test('CSV and Excel attachments download to authorized recipients', async () => {
    const requireFromParser = createRequire(new URL('../../services/parser-service/package.json', import.meta.url));
    const xlsx = requireFromParser('xlsx');
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, xlsx.utils.aoa_to_sheet([['Question', 'Answer'], ['2 + 2', 4]]), 'Questions');
    const started = await author.post('/api/v1/messages/start', { recipientId: reader.userId, initialMessage: 'Spreadsheet fixture' });
    assert.ok([200, 201].includes(started.status), JSON.stringify(started.data));
    const conversationId = started.data.data.conversation._id;
    const root = `/api/v1/media/chat/${conversationId}`;
    for (const [name, bytes] of [
      ['questions.csv', Buffer.from('Question,Answer\n2 + 2,4\n')],
      ['questions.xlsx', xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' })],
    ]) {
      const form = new FormData();
      form.set('kind', 'document');
      form.set('file', new Blob([bytes]), name);
      const uploaded = await fetch(author.baseUrl + root + '/attachments', {
        method: 'POST', body: form, headers: { Authorization: 'Bearer ' + author.token },
      });
      const body = await uploaded.json();
      assert.equal(uploaded.status, 201, JSON.stringify(body));
      const asset = body.data;
      const metadata = await author.get(root + '/attachments/' + asset.id);
      expect(metadata, 200);
      const sent = await author.post(`/api/v1/messages/conversations/${conversationId}/messages`, {
        attachmentProof: metadata.data.data.proof, clientMessageId: randomUUID(),
      });
      expect(sent, 201);
      const content = root + '/messages/' + sent.data.data.message._id + '/attachments/' + asset.id;
      expect(await outsider.get(content), 404);
      const download = await fetch(recipient.baseUrl + content, { headers: { Authorization: 'Bearer ' + recipient.token } });
      assert.equal(download.status, 200);
      assert.equal(download.headers.get('content-disposition'), `attachment; filename="${name}"`);
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
    }
  });
});
