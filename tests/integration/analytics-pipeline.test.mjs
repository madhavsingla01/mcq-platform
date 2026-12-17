import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { ApiClient } from '../e2e/helpers/api-client.js';
import { approvedSellerFixture } from '../fixtures/approved-marketplace-seller.mjs';

const require = createRequire(new URL('../../services/analytics-service/package.json', import.meta.url));
const { MongoClient, ObjectId } = require('mongoose').mongo;

async function waitForRecord(read, message) {
  for (let i = 0; i < 75; i += 1) {
    const record = await read();
    if (record) return record;
    await delay(200);
  }
  assert.fail(message);
}

test('Quiz attempts reach the Analytics database through the service outbox', async (t) => {
  const uri = process.env.ANALYTICS_MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_analytics_verification\?replicaSet=quizfocusAnalytics$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());

  const gateway = new ApiClient();
  const health = await gateway.get('/api/v1/analytics/health', { expectedStatus: 200 });
  assert.equal(health.data.ready, true);
  await gateway.post('/api/v1/analytics/events/ingest', {}, { expectedStatus: 404 });

  const author = new ApiClient();
  const player = new ApiClient();
  const [{ userId: authorId }, { userId: playerId }] = await Promise.all([
    author.registerTestUser('studioauthor'),
    player.registerTestUser('studioplayer'),
  ]);
  const sourceUri = process.env.MONGO_URI || '';
  assert.match(sourceUri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const source = await new MongoClient(sourceUri).connect();
  t.after(() => source.close());
  const follows = source.db().collection('follows');
  const relationship = { follower: new ObjectId(playerId), following: new ObjectId(authorId) };
  await follows.insertOne({ ...relationship, createdAt: new Date(), updatedAt: new Date() });
  const quiz = await author.post('/api/v1/quiz/manual', {
    title: 'Studio pipeline verification',
    questions: [{
      questionType: 'multiple_choice',
      questionText: 'Which response is a primary color?',
      options: [{ label: 'A', text: 'Red', isCorrect: true }, { label: 'B', text: 'Green' }],
      correctAnswer: 'A',
    }],
  }, { expectedStatus: 201 });
  const { quizId } = quiz.data.data;
  const observe = `/api/v1/quiz/${quizId}/explore-activity`;
  await player.post(observe, { kind: 'opened' }, { expectedStatus: 204 });
  await player.post(observe, { kind: 'impression' }, { expectedStatus: 204 });
  await player.post(observe, { kind: 'impression' }, { expectedStatus: 204 });
  await player.post(observe, { kind: 'opened' }, { expectedStatus: 204 });
  await author.post(observe, { kind: 'impression' }, { expectedStatus: 204 });
  const credit = await player.post(observe, { kind: 'opened', withAttribution: true }, { expectedStatus: 200 });
  const attribution = credit.data.data.attribution;
  assert.equal(typeof attribution, 'string');
  assert.match(credit.headers.get('cache-control') || '', /no-store/);
  const start = await player.post('/api/v1/attempts/start', { quizId, attribution }, {
    expectedStatus: 201,
    headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Mobile Safari/537.36' },
  });
  const attemptId = start.data.data.attempt._id;
  assert.equal(start.data.data.attempt.analyticsSource, undefined);
  assert.equal(start.data.data.attempt.analyticsFollowerStatus, undefined);
  assert.equal(start.data.data.attempt.analyticsStartDevice, undefined);
  assert.equal(start.data.data.attempt.analyticsPublicBenchmark, undefined);
  assert.equal((await source.db().collection('attempts').findOne({ _id: new ObjectId(attemptId) })).analyticsPublicBenchmark, true);

  const events = mongo.db().collection('analytics_events');
  const filter = { quizId, eventType: 'quiz.started.v1', 'data.attemptId': attemptId };
  const event = await waitForRecord(() => events.findOne(filter), 'Attempt outbox did not deliver the quiz start event');
  assert.equal(event.producer, 'attempt-service');
  assert.equal(event.data.deviceClass, 'phone');
  assert.equal(event.data.trafficSource, 'explore');
  assert.equal(event.data.followerStatus, 'follower');
  assert.ok(!JSON.stringify(event.data).includes(attribution));
  assert.doesNotMatch(JSON.stringify(event.data), /Mozilla|AppleWebKit/);

  const outbox = source.db().collection('outbox_events');
  const published = { eventId: event.eventId, status: 'published' };
  await waitForRecord(() => outbox.findOne(published), 'Attempt outbox did not acknowledge the first delivery');

  // Simulate the producer stopping after Analytics committed and before it saved the acknowledgement.
  const recovered = await outbox.updateOne(published, {
    $set: { status: 'processing', leaseId: 'expired-test-lease', nextRetryAt: new Date(0) },
  });
  assert.equal(recovered.modifiedCount, 1);
  await waitForRecord(() => outbox.findOne(published), 'The Attempt worker did not recover the expired claim');
  assert.equal(await events.countDocuments(filter), 1);
  const metric = await mongo.db().collection('daily_quiz_metrics').findOne({ quizId });
  assert.equal(metric.starts, 1);
  await waitForRecord(() => events.findOne({ quizId, eventType: 'quiz.discovery.opened.v1' }), 'Explore open was not delivered');
  assert.equal(await events.countDocuments({ quizId, eventType: 'quiz.discovery.impression.v1' }), 1);
  const publishedReport = await author.get(`/api/v1/analytics/studio?contentId=${quizId}`, { expectedStatus: 200 });
  assert.equal(publishedReport.data.data.summary.starts, 1);
  assert.equal(publishedReport.data.data.summary.impressions, 1);
  assert.equal(publishedReport.data.data.summary.attributedViews, 1);
  assert.equal(publishedReport.data.data.items[0].title, 'Studio pipeline verification');
  assert.equal(publishedReport.data.data.audience.known, 1);
  assert.doesNotMatch(JSON.stringify(publishedReport.data), new RegExp(String(event.data.userId)));

  const outsider = await player.get(`/api/v1/analytics/studio?contentId=${quizId}`, { expectedStatus: 200 });
  assert.equal(outsider.data.data.summary.starts, 0);
  assert.deepEqual(outsider.data.data.items, []);
  await author.get('/api/v1/analytics/studio?from=2024-01-01&to=2026-01-01', { expectedStatus: 400 });

  const questions = await player.get(`/api/v1/attempts/${attemptId}/questions`, { expectedStatus: 200 });
  assert.equal((await follows.deleteOne(relationship)).deletedCount, 1);
  const submitted = await player.put(`/api/v1/quiz/${quizId}/attempt/${attemptId}`, {
    questionStates: questions.data.data.questions.map(question => ({ questionId: question._id, selectedAnswer: 'A' })),
  }, { expectedStatus: 200, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142.0.0.0' } });
  const completed = await waitForRecord(() => events.findOne({ quizId, eventType: 'quiz.completed.v1' }), 'Completion did not reach Analytics');
  assert.deepEqual(completed.data.questionActivity, { reached: [1], answered: [1] });
  assert.equal(completed.data.followerStatus, 'follower');
  assert.equal(submitted.data.data.attempt.analyticsFollowerStatus, undefined);
  const engagement = await author.get(`/api/v1/analytics/studio?contentId=${quizId}`, { expectedStatus: 200 });
  assert.equal(engagement.data.data.questionSamples, 1);
  assert.deepEqual([engagement.data.data.summary.gradedAnswers, engagement.data.data.summary.correctAnswers], [1, 1]);
  assert.deepEqual(engagement.data.data.funnel, [{ question: 1, reached: 1, answered: 1 }]);
  const exportResult = await author.get(`/api/v1/analytics/studio.csv?contentId=${quizId}`, { expectedStatus: 200 });
  assert.match(exportResult.headers.get('content-disposition'), /^attachment;/);
  assert.match(exportResult.data, /^date_utc,starts,completions,/);
  assert.match(exportResult.data, /,graded_answers,correct_answers,accuracy_percent,/);
  assert.doesNotMatch(exportResult.data, /Studio pipeline verification|participantId|userId/);

  const guest = await new ApiClient().post('/api/v1/attempts/start', { quizId, attribution }, {
    expectedStatus: 201, headers: { 'User-Agent': 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) Mobile Safari/604.1' },
  });
  const guestAttempt = guest.data.data.attempt._id;
  await waitForRecord(() => events.findOne({ eventType: 'quiz.started.v1', quizId, 'data.attemptId': guestAttempt }),
    'Guest start did not reach Analytics');
  const reportPath = `/api/v1/analytics/studio?contentId=${quizId}`;
  const all = await author.get(reportPath, { expectedStatus: 200 });
  const byDevice = new Map(all.data.data.attemptSegments.devices.map(row => [row.segment, [row.starts, row.completions]]));
  assert.deepEqual(byDevice.get('phone'), [1, 0]);
  assert.deepEqual(byDevice.get('desktop'), [0, 1]);
  assert.deepEqual(byDevice.get('tablet'), [1, 0]);
  const mobile = await author.get(`${reportPath}&device=phone&audience=signed-in`, { expectedStatus: 200 });
  assert.equal(mobile.data.data.attemptSegments.applied, true);
  assert.equal(mobile.data.data.hasReachTracking, false);
  assert.equal(mobile.data.data.summary.starts, 1);
  assert.equal(mobile.data.data.summary.completions, 0);
  const guestReport = await author.get(`${reportPath}&device=tablet&audience=guest`, { expectedStatus: 200 });
  assert.equal(guestReport.data.data.summary.starts, 1);
  assert.equal(guestReport.data.data.audience, null);
  assert.deepEqual(guestReport.data.data.attemptSegments.audiences, [{ segment: 'guest', starts: 1, completions: 0 }]);
  assert.equal(guestReport.data.data.traffic.attempts[0].source, 'unattributed');
  const explore = await author.get(`${reportPath}&source=explore`, { expectedStatus: 200 });
  assert.equal(explore.data.data.summary.starts, 1);
  assert.equal(explore.data.data.summary.completions, 1);
  assert.equal(explore.data.data.summary.impressions, 1);
  assert.equal(explore.data.data.summary.attributedViews, 1);
  assert.deepEqual(explore.data.data.traffic.attempts, [{
    source: 'explore', starts: 1, completions: 1, seconds: explore.data.data.summary.seconds,
    timedCompletions: explore.data.data.summary.timedCompletions,
  }]);
  const noSource = await author.get(`${reportPath}&source=unattributed`, { expectedStatus: 200 });
  assert.equal(noSource.data.data.summary.starts, 1);
  assert.equal(noSource.data.data.summary.completions, 0);
  assert.equal(noSource.data.data.summary.impressions, 0);
  const repeat = await player.post('/api/v1/attempts/start', { quizId, followerStatus: 'follower' }, { expectedStatus: 201 });
  await waitForRecord(() => events.findOne({
    eventType: 'quiz.started.v1', quizId, 'data.attemptId': repeat.data.data.attempt._id,
  }), 'Post-unfollow start did not reach Analytics');
  const followerReport = await author.get(`${reportPath}&follower=follower`, { expectedStatus: 200 });
  const followerTotals = followerReport.data.data;
  assert.equal(followerTotals.hasReachTracking, false);
  assert.ok(followerTotals.summary.seconds > 0);
  assert.deepEqual(followerTotals.attemptSegments.followers, [
    { segment: 'follower', starts: 1, completions: 1, timedCompletions: 1, seconds: followerTotals.summary.seconds },
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const cohortPath = `/api/v1/analytics/studio/retention?contentId=${quizId}&from=${today}&to=${today}&source=explore&follower=follower`;
  const startedOnPhone = await author.get(cohortPath + '&device=phone&audience=signed-in', { expectedStatus: 200 });
  assert.equal(startedOnPhone.data.data.attempts, 1);
  assert.equal(startedOnPhone.data.data.submitted, 1);
  assert.deepEqual(startedOnPhone.data.data.accuracy, {
    graded: 1, correct: 1, omitted: 0,
    questions: [{ questionNumber: 1, prompt: 'Which response is a primary color?', graded: 1, correct: 1 }],
  });
  assert.equal((await author.get(cohortPath + '&device=desktop', { expectedStatus: 200 })).data.data.attempts, 0);
  const nonFollower = await author.get(`${reportPath}&follower=non-follower`, { expectedStatus: 200 });
  assert.deepEqual(nonFollower.data.data.attemptSegments.followers, [
    { segment: 'non-follower', starts: 1, completions: 0, timedCompletions: 0, seconds: 0 },
  ]);
  await author.get(`${reportPath}&follower=other`, { expectedStatus: 400 });
  const segmentExport = await author.get(`/api/v1/analytics/studio.csv?contentId=${quizId}&device=phone`, { expectedStatus: 200 });
  assert.match(segmentExport.data.split('\r\n')[0], /time_seconds$/);
  assert.equal(segmentExport.data.trim().split('\r\n').at(-1).split(',')[1], '1');
  await author.get(`${reportPath}&device=other`, { expectedStatus: 400 });

  const repeatId = repeat.data.data.attempt._id;
  await player.put(`/api/v1/quiz/${quizId}/attempt/${repeatId}`, {
    questionStates: [{ questionId: questions.data.data.questions[0]._id, selectedAnswer: 'B' }],
  }, { expectedStatus: 200 });
  await waitForRecord(() => events.findOne({ eventType: 'quiz.completed.v1', 'data.attemptId': repeatId }),
    'Wrong-answer completion did not reach Analytics');
  const combined = await author.get(reportPath, { expectedStatus: 200 });
  assert.deepEqual([combined.data.data.summary.gradedAnswers, combined.data.data.summary.correctAnswers], [2, 1]);
  const zeroAccuracy = await author.get(`/api/v1/analytics/studio.csv?contentId=${quizId}&follower=non-follower`, { expectedStatus: 200 });
  const [header, ...dailyRows] = zeroAccuracy.data.split('\r\n');
  const values = dailyRows.find(row => row.startsWith(today)).split(',');
  assert.equal(values[header.split(',').indexOf('graded_answers')], '1');
  assert.equal(values[header.split(',').indexOf('accuracy_percent')], '0');
});

test('Analytics uses Auth to reject a revoked session through the gateway', async () => {
  const client = new ApiClient();
  await client.registerTestUser('studiosession');
  const token = client.token;
  assert.ok(token);
  const report = '/api/v1/analytics/overview';
  const authorized = await client.get(report, { expectedStatus: 200 });
  assert.equal(authorized.headers.get('cache-control'), 'no-store');
  await client.post('/api/v1/auth/logout', {}, { expectedStatus: 200 });
  const signedOut = await new ApiClient().get(report, {
    headers: { Authorization: `Bearer ${token}` },
    expectedStatus: 401,
  });
  assert.match(signedOut.data.message, /invalid or expired session/i);
});

test('Studio reports dated public engagement without actor identities or comment bodies', async (t) => {
  const uri = process.env.ANALYTICS_MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_analytics_verification\?replicaSet=quizfocusAnalytics$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());
  const owner = new ApiClient();
  const learner = new ApiClient();
  const other = new ApiClient();
  const [{ userId: creatorId }] = await Promise.all([
    owner.registerTestUser('engagementowner'), learner.registerTestUser('engagementlearner'),
    other.registerTestUser('engagementother'),
  ]);
  const questions = [{
    questionType: 'multiple_choice', questionText: 'Which is a primary color?', correctAnswer: 'A',
    options: [{ label: 'A', text: 'Red', isCorrect: true }, { label: 'B', text: 'Green' }],
  }];
  const createQuiz = async (visibility) => {
    const result = await owner.post('/api/v1/quiz/manual', { title: 'Studio engagement', questions, visibility },
      { expectedStatus: 201 });
    return result.data.data.quizId;
  };
  const quizId = await createQuiz('public');
  const privateId = await createQuiz('private');
  const path = `/api/v1/social/quizzes/${quizId}`;
  const today = new Date().toISOString().slice(0, 10);
  await learner.post(path + '/like', {}, { expectedStatus: 200 });
  await learner.post(path + '/like', {}, { expectedStatus: 200 });
  await learner.delete(path + '/like', { expectedStatus: 200 });
  await learner.post(path + '/like', {}, { expectedStatus: 200 });
  await other.post(path + '/like', {}, { expectedStatus: 200 });
  await owner.post(path + '/like', {}, { expectedStatus: 200 });
  await learner.post(path + '/bookmark', {}, { expectedStatus: 200 });
  await learner.post(`/api/v1/social/quizzes/${privateId}/like`, {}, { expectedStatus: 404 });
  const comment = await learner.post(path + '/comments', { body: 'Original text never sent to Analytics' }, { expectedStatus: 201 });
  const commentId = comment.data.data.comment._id;
  await other.post(path + '/comments', { parentComment: commentId, body: 'A reply counts once' }, { expectedStatus: 201 });
  await learner.patch(`/api/v1/social/comments/${commentId}`, { body: 'Edited comment' }, { expectedStatus: 200 });
  await learner.delete(`/api/v1/social/comments/${commentId}`, { expectedStatus: 200 });
  await learner.post(path + '/share', { channel: 'copy_link' }, { expectedStatus: 201 });
  await learner.post(path + '/share', { channel: 'copy_link' }, { expectedStatus: 201 });
  await owner.post(path + '/share', { channel: 'copy_link' }, { expectedStatus: 201 });

  const filter = { eventType: 'quiz.social_engagement.v1', creatorId };
  const events = mongo.db().collection('analytics_events');
  const records = await waitForRecord(async () => {
    const eventsForCreator = await events.find(filter).toArray();
    return eventsForCreator.length >= 5 ? eventsForCreator : null;
  }, 'Social outbox did not deliver likes, comments and shares through the legacy publisher');
  assert.deepEqual(records.map(({ data }) => data.kind).sort(), ['comment', 'comment', 'like', 'like', 'share']);
  for (const { data, producer } of records) {
    assert.equal(producer, 'social-service');
    assert.deepEqual(data, { quizId, creatorId, isChallenge: false, kind: data.kind });
  }

  const query = `from=${today}&to=${today}&contentId=${quizId}&format=quiz`;
  const counters = ({ likesReceived, commentsReceived, linkSharesRecorded }) =>
    [likesReceived, commentsReceived, linkSharesRecorded];
  const reportPath = '/api/v1/analytics/studio?' + query;
  const report = (await owner.get(reportPath, { expectedStatus: 200 })).data.data;
  assert.equal(report.socialActivityAvailable, true);
  assert.deepEqual(counters(report.summary), [2, 2, 1]);
  assert.deepEqual(counters(report.daily[0]), [2, 2, 1]);
  assert.deepEqual(counters(report.items[0]), [2, 2, 1]);
  assert.deepEqual(counters(report.previous), [0, 0, 0]);
  assert.deepEqual(counters((await other.get(reportPath, { expectedStatus: 200 })).data.data.summary), [0, 0, 0]);
  const filtered = (await owner.get(reportPath + '&audience=signed-in', { expectedStatus: 200 })).data.data;
  assert.equal(filtered.socialActivityAvailable, false);
  assert.deepEqual(counters(filtered.summary), [0, 0, 0]);
  const csvPath = '/api/v1/analytics/studio.csv?' + query;
  const csv = (await owner.get(csvPath, { expectedStatus: 200 })).data;
  assert.match(csv, /,likes_received,comments_received,link_shares_recorded,quizzes_published,challenges_published\r\n[^\r\n]+,2,2,1,1,0$/);
  assert.doesNotMatch((await owner.get(csvPath + '&source=explore', { expectedStatus: 200 })).data, /likes_received/);
});

test('Studio counts first publications by UTC day for the signed-in creator', async (t) => {
  const uri = process.env.MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());
  const quizzes = mongo.db().collection('quizzes');
  const creator = new ApiClient();
  const visitor = new ApiClient();
  const [owner] = await Promise.all([creator.registerTestUser('publicationauthor'), visitor.registerTestUser('publicationvisitor')]);
  const guessed = '2025-01-01T00:00:00.000Z';
  const questions = [{
    questionType: 'multiple_choice', questionText: 'Which is a primary color?', correctAnswer: 'A',
    options: [{ label: 'A', text: 'Red', isCorrect: true }, { label: 'B', text: 'Green' }],
  }];
  const quizInput = { questions, publishedAt: guessed, metadata: { publishedAt: guessed }, visibility: 'private' };
  const direct = await creator.post('/api/v1/quiz/manual', { ...quizInput, title: 'Private published quiz' }, { expectedStatus: 201 });
  const quizId = direct.data.data.quizId;
  const stamp = direct.data.data.quiz.publishedAt;
  const today = stamp.slice(0, 10);
  assert.notEqual(stamp, guessed);
  assert.equal(direct.data.data.quiz.visibility, 'private');

  const duplicate = await creator.post(`/api/v1/quiz/drafts/${quizId}/duplicate`, {}, { expectedStatus: 201 });
  const draftId = duplicate.data.data.draft._id;
  assert.equal(duplicate.data.data.draft.publishedAt, undefined);
  assert.notEqual(duplicate.data.data.draft.quizCode, direct.data.data.quiz.quizCode);
  const empty = await creator.post('/api/v1/quiz/manual', {
    title: 'Unpublished empty draft', isDraft: true, questions: [], publishedAt: guessed,
  }, { expectedStatus: 201 });
  const emptyId = empty.data.data.quizId;
  await creator.post(`/api/v1/quiz/drafts/${emptyId}/publish`, {}, { expectedStatus: 400 });
  assert.equal((await quizzes.findOne({ _id: new ObjectId(emptyId) })).publishedAt, undefined);
  const published = await creator.post(`/api/v1/quiz/drafts/${draftId}/publish`, { visibility: 'private' }, { expectedStatus: 200 });
  const duplicateStamp = published.data.data.quiz.publishedAt;
  assert.equal(duplicateStamp.slice(0, 10), today);
  const repeat = await creator.post(`/api/v1/quiz/drafts/${draftId}/publish`, { visibility: 'private' }, { expectedStatus: 200 });
  assert.equal(repeat.data.data.quiz.publishedAt, duplicateStamp);

  const manualDraft = await creator.post('/api/v1/quiz/manual', {
    ...quizInput, title: 'In-place publication', isDraft: true,
  }, { expectedStatus: 201 });
  assert.equal(manualDraft.data.data.quiz.publishedAt, undefined);
  const manual = await creator.post('/api/v1/quiz/manual', {
    ...quizInput, title: 'In-place publication', draftId: manualDraft.data.data.quizId,
  }, { expectedStatus: 200 });
  assert.equal(manual.data.data.quiz.publishedAt.slice(0, 10), today);

  const challengeInput = {
    title: 'Invite-only publication fixture', durationMinutes: 10,
    deadlineAt: new Date(Date.now() + 3_600_000).toISOString(),
    accessType: 'invite_only', inviteAccessType: 'invitation', publishedAt: guessed, questions,
  };
  const challengeDraft = await creator.post('/api/v1/challenges', { ...challengeInput, isDraft: true }, { expectedStatus: 201 });
  const challengeId = challengeDraft.data.data.challengeId;
  assert.equal((await quizzes.findOne({ _id: new ObjectId(challengeId) })).publishedAt, undefined);
  const challenge = await creator.post('/api/v1/challenges', { draftId: challengeId }, { expectedStatus: 201 });
  const challengeStamp = challenge.data.data.challenge.publishedAt;
  assert.equal(challengeStamp.slice(0, 10), today);
  assert.equal(challenge.data.data.challenge.visibility, 'private');
  const repeatedChallenge = await creator.post('/api/v1/challenges', { draftId: challengeId }, { expectedStatus: 200 });
  assert.equal(repeatedChallenge.data.data.challenge.publishedAt, challengeStamp);
  const directChallenge = await creator.post('/api/v1/challenges', {
    ...challengeInput, title: 'Direct challenge publication',
  }, { expectedStatus: 201 });
  assert.equal(directChallenge.data.data.challenge.publishedAt.slice(0, 10), today);

  await quizzes.insertOne({
    title: 'Undated legacy quiz', uploader: new ObjectId(owner.userId),
    metadata: { publishedAt: guessed },
  });
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  const path = `/api/v1/analytics/studio?from=${today}&to=${today}&compareFrom=${yesterday}&compareTo=${yesterday}`;
  const selection = await creator.get(path, { expectedStatus: 200 });
  const data = selection.data.data;
  assert.deepEqual(data.publication, { undated: 1 });
  assert.deepEqual([data.summary.quizzesPublished, data.summary.challengesPublished], [3, 2]);
  assert.deepEqual([data.previous.quizzesPublished, data.previous.challengesPublished], [0, 0]);
  assert.deepEqual([data.daily[0].quizzesPublished, data.daily[0].challengesPublished], [3, 2]);
  assert.equal(data.items.find(item => item.id === quizId).publishedAt, stamp);
  assert.ok(data.items.every(item => item.id !== emptyId));
  const filtered = await creator.get(path + '&format=challenge&contentId=' + challengeId, { expectedStatus: 200 });
  assert.deepEqual([filtered.data.data.summary.quizzesPublished, filtered.data.data.summary.challengesPublished], [0, 1]);
  assert.equal((await creator.get(path + '&device=phone', { expectedStatus: 200 })).data.data.publication, null);

  const exports = await creator.get(path.replace('/studio?', '/studio.csv?'), { expectedStatus: 200 });
  assert.match(exports.data, /,quizzes_published,challenges_published\r\n[^\r\n]+,3,2$/);
  const other = await visitor.get(path, { expectedStatus: 200 });
  assert.deepEqual([other.data.data.summary.quizzesPublished, other.data.data.summary.challengesPublished], [0, 0]);
  assert.deepEqual(other.data.data.items, []);
});

test('Studio challenge reports reveal only counts before the deadline and aggregate results after it', async (t) => {
  const uri = process.env.MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());
  const creator = new ApiClient();
  const early = new ApiClient();
  const late = new ApiClient();
  const pending = new ApiClient();
  const [, earlyUser] = await Promise.all([
    creator.registerTestUser('challenge_report_owner'), early.registerTestUser('challenge_report_early'),
    late.registerTestUser('challenge_report_late'), pending.registerTestUser('challenge_report_pending'),
  ]);
  const published = await creator.post('/api/v1/challenges', {
    title: 'Challenge report results',
    durationMinutes: 10,
    deadlineAt: new Date(Date.now() + 3_600_000).toISOString(),
    questions: [{ questionText: '2 plus 2?', options: ['4', '5'], correctOption: 0 }],
  }, { expectedStatus: 201 });
  const quizId = published.data.data.challengeId;
  const begin = async client => (await client.post('/api/v1/attempts/start', { quizId }, {
    expectedStatus: 201,
  })).data.data.attempt;
  const [earlyAttempt, lateAttempt, pendingAttempt, practiceAttempt] = await Promise.all([
    begin(early), begin(late), begin(pending), begin(creator),
  ]);
  const today = earlyAttempt.startedAt.slice(0, 10);
  await early.put(`/api/v1/quiz/${quizId}/attempt/${earlyAttempt._id}`, {
    questionStates: [{ questionId: earlyAttempt.answers[0].questionId, selectedAnswer: 'A' }],
  }, { expectedStatus: 200 });

  const endpoint = `/api/v1/analytics/studio/challenge?contentId=${quizId}`;
  const current = `${endpoint}&from=${today}&to=${today}`;
  await new ApiClient().get(current, { expectedStatus: 401 });
  await early.get(current, { expectedStatus: 404 });
  await early.get(`/api/v1/attempts/studio-challenge/${quizId}?from=${today}&to=${today}`, { expectedStatus: 404 });
  await creator.get(`${endpoint}&from=2025-02-30&to=${today}`, { expectedStatus: 400 });
  const active = await creator.get(current, { expectedStatus: 200 });
  assert.match(active.headers.get('cache-control') || '', /no-store/);
  const sealed = active.data.data;
  assert.equal(sealed.isQuarantined, true);
  assert.deepEqual([sealed.joins, sealed.activeAttempts, sealed.submissions], [3, 2, 1]);
  assert.deepEqual(sealed.daily, [{ date: today, joins: 3, submissions: 1 }]);
  assert.doesNotMatch(JSON.stringify(sealed), /"results"|"percentage"|"score"|"totalTimeMs"|"userId"|"answers"/);

  const attempts = mongo.db().collection('attempts');
  const quizzes = mongo.db().collection('quizzes');
  const ownerChallenge = { _id: new ObjectId(quizId) };
  await quizzes.updateOne(ownerChallenge, { $set: { deadlineAt: new Date('2025-05-02T09:00:00Z') } });
  const startedAt = new Date('2025-05-01T10:00:00Z');
  const firstCompletion = new Date('2025-05-01T10:00:20Z');
  const secondCompletion = new Date('2025-05-02T12:00:00Z');
  await attempts.bulkWrite([
    { updateOne: { filter: { _id: new ObjectId(earlyAttempt._id) }, update: { $set: {
      startedAt, completedAt: firstCompletion, totalTimeMs: 20_000, percentage: 100,
    } } } },
    { updateOne: { filter: { _id: new ObjectId(lateAttempt._id) }, update: { $set: {
      startedAt, completedAt: secondCompletion, status: 'completed', totalTimeMs: 360_000, percentage: 40,
    } } } },
    { updateMany: { filter: { _id: { $in: [pendingAttempt, practiceAttempt].map(row => new ObjectId(row._id)) } },
      update: { $set: { startedAt } } } },
    { insertOne: { document: {
      quizId: new ObjectId(quizId), userId: new ObjectId(earlyUser.userId),
      startedAt: new Date('2025-05-01T09:00:00Z'), completedAt: firstCompletion, status: 'completed',
      percentage: 0, totalTimeMs: 5_000,
    } } },
  ]);
  const final = await creator.get(`${endpoint}&from=2025-05-01&to=2025-05-02`, { expectedStatus: 200 });
  const report = final.data.data;
  assert.equal(report.isQuarantined, false);
  assert.deepEqual([report.joins, report.activeAttempts, report.submissions], [3, 0, 2]);
  assert.deepEqual(report.daily, [{ date: '2025-05-01', joins: 3, submissions: 1 }, { date: '2025-05-02', joins: 0, submissions: 1 }]);
  const result = report.results;
  assert.equal(result.averageScorePercent, 70);
  assert.equal(result.averageDurationMs, 190_000);
  assert.equal(result.onTimeCohortSubmissions, 1);
  assert.equal(result.deadlineCompletionRate, 100 / 3);
  assert.equal(result.lateSubmissions, 1);
  assert.deepEqual(result.scoreDistribution.map(row => row.count), [0, 0, 1, 0, 1]);
  assert.deepEqual(result.durationDistribution.map(row => row.count), [1, 0, 1, 0, 0]);
  assert.doesNotMatch(JSON.stringify(report), /"userId"|"attemptId"|"answers"/);

  const startDay = await creator.get(`${endpoint}&from=2025-05-01&to=2025-05-01`, { expectedStatus: 200 });
  assert.equal(startDay.data.data.activeAttempts, 2);
  assert.equal(startDay.data.data.results.onTimeCohortSubmissions, 1);
  const submissionDay = await creator.get(`${endpoint}&from=2025-05-02&to=2025-05-02`, { expectedStatus: 200 });
  assert.deepEqual([submissionDay.data.data.joins, submissionDay.data.data.submissions], [0, 1]);
  assert.equal(submissionDay.data.data.results.deadlineCompletionRate, null);
  await late.get(`${endpoint}&from=2025-05-01&to=2025-05-02`, { expectedStatus: 404 });
  await quizzes.updateOne(ownerChallenge, { $unset: { deadlineAt: '' } });
  const missingDeadline = await creator.get(`${endpoint}&from=2025-05-01&to=2025-05-02`, { expectedStatus: 200 });
  assert.equal(missingDeadline.data.data.isQuarantined, true);
  assert.equal(missingDeadline.data.data.results, undefined);
});

test('Studio question retention includes saved progress from unfinished attempts and respects the date cutoff', async (t) => {
  const uri = process.env.MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());

  const creator = new ApiClient();
  const learner = new ApiClient();
  const [owner] = await Promise.all([
    creator.registerTestUser('retentionauthor'), learner.registerTestUser('retentionlearner'),
  ]);
  const quiz = await creator.post('/api/v1/quiz/manual', {
    title: 'Retention with incomplete attempts',
    visibility: 'public',
    questions: ['First', 'Second', 'Third'].map(position => ({
      questionType: 'multiple_choice', questionText: `${position} question?`, correctAnswer: 'A',
      options: [{ label: 'A', text: 'Yes', isCorrect: true }, { label: 'B', text: 'No' }],
    })),
  }, { expectedStatus: 201 });
  const { quizId } = quiz.data.data;
  const start = await learner.post('/api/v1/attempts/start', { quizId }, {
    expectedStatus: 201, headers: { 'User-Agent': 'Mozilla/5.0 (iPhone) Mobile Safari/604.1' },
  });
  const attempt = start.data.data.attempt;
  const response = await learner.get(`/api/v1/attempts/${attempt._id}/questions`, { expectedStatus: 200 });
  const [first, second] = response.data.data.questions;
  const firstEvent = new Date(attempt.startedAt).toISOString();
  const secondEvent = new Date().toISOString();
  await learner.put(`/api/v1/quiz/${quizId}/attempt/${attempt._id}/sync-progress`, {
    questionStates: [
      { questionId: first._id, selectedAnswer: 'A', visitedAt: firstEvent, submittedAt: firstEvent },
      { questionId: second._id, visitedAt: secondEvent },
    ],
  }, { expectedStatus: 200 });
  await new ApiClient().post('/api/v1/attempts/start', { quizId }, {
    expectedStatus: 201, headers: { 'User-Agent': 'Mozilla/5.0 (iPad) Mobile Safari/604.1' },
  });

  const today = new Date().toISOString().slice(0, 10);
  const endpoint = '/api/v1/analytics/studio/retention';
  const url = `${endpoint}?contentId=${quizId}&from=${today}&to=${today}`;
  await new ApiClient().get(url, { expectedStatus: 401 });
  await learner.get(url, { expectedStatus: 404 });
  const report = await creator.get(url, { expectedStatus: 200 });
  assert.match(report.headers.get('cache-control') || '', /no-store/);
  assert.equal(report.data.data.attempts, 2);
  assert.equal(report.data.data.submitted, 0);
  assert.equal(report.data.data.explicitlyAbandoned, 0);
  assert.equal(report.data.data.withoutProgress, 1);
  assert.deepEqual(report.data.data.questions, [
    { question: 1, eligible: 2, recordedEligible: 1, reached: 1, answered: 1, lastReachedUnsubmitted: 0, lastReachedAbandoned: 0 },
    { question: 2, eligible: 2, recordedEligible: 1, reached: 1, answered: 0, lastReachedUnsubmitted: 1, lastReachedAbandoned: 0 },
    { question: 3, eligible: 2, recordedEligible: 1, reached: 0, answered: 0, lastReachedUnsubmitted: 0, lastReachedAbandoned: 0 },
  ]);
  assert.doesNotMatch(JSON.stringify(report.data), /userId|questionId|selectedAnswer|submittedAt|answerText/);
  const guest = await creator.get(url + '&audience=guest&device=tablet&follower=guest&source=unattributed', { expectedStatus: 200 });
  assert.equal(guest.data.data.attempts, 1);
  assert.equal(guest.data.data.withoutProgress, 1);
  const signedIn = await creator.get(url + '&audience=signed-in&device=phone&follower=non-follower&source=unattributed',
    { expectedStatus: 200 });
  assert.equal(signedIn.data.data.attempts, 1);
  assert.equal(signedIn.data.data.questions[1].lastReachedUnsubmitted, 1);
  await creator.get(url + '&device=phone&device=tablet', { expectedStatus: 400 });
  await creator.get(`/api/v1/attempts/studio-retention/${quizId}?from=${today}&to=${today}&device=watch`, { expectedStatus: 400 });

  const replacement = await learner.post('/api/v1/attempts/start', { quizId, forceNew: true }, {
    expectedStatus: 201, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/142.0.0.0' },
  });
  assert.notEqual(replacement.data.data.attempt._id, attempt._id);
  const abandoned = await mongo.db().collection('attempts').findOne({ _id: new ObjectId(attempt._id) });
  assert.equal(abandoned.status, 'abandoned');
  assert.ok(abandoned.abandonedAt instanceof Date);
  const analyticsUri = process.env.ANALYTICS_MONGO_URI || '';
  assert.match(analyticsUri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_analytics_verification\?replicaSet=quizfocusAnalytics$/);
  const analytics = await new MongoClient(analyticsUri).connect();
  t.after(() => analytics.close());
  const event = await waitForRecord(() => analytics.db().collection('analytics_events').findOne({
    eventType: 'quiz.abandoned.v1', 'data.attemptId': attempt._id,
  }), 'Restart did not reach Analytics');
  assert.equal(event.data.reason, 'restart');
  assert.equal(event.data.deviceClass, 'phone');
  assert.equal(event.timestamp.toISOString(), abandoned.abandonedAt.toISOString());
  assert.equal(event.timestamp.toISOString(), event.data.abandonedAt);
  assert.doesNotMatch(JSON.stringify(event.data), /answers|questionId|sessionId/);

  const stopped = await creator.get(url, { expectedStatus: 200 });
  assert.equal(stopped.data.data.attempts, 3);
  assert.equal(stopped.data.data.explicitlyAbandoned, 1);
  assert.equal(stopped.data.data.questions[1].lastReachedAbandoned, 1);
  const filter = `contentId=${quizId}&device=phone&audience=signed-in`;
  const activity = await creator.get(`/api/v1/analytics/studio?${filter}`, { expectedStatus: 200 });
  assert.equal(activity.data.data.summary.abandonments, 1);
  assert.doesNotMatch(JSON.stringify(activity.data), new RegExp(attempt._id));
  const exported = await creator.get(`/api/v1/analytics/studio.csv?${filter}`, { expectedStatus: 200 });
  const [header, ...rows] = exported.data.split('\r\n');
  assert.equal(rows.find(row => row.startsWith(today)).split(',')[header.split(',').indexOf('abandonments')], '1');

  const firstId = new ObjectId(first._id);
  const secondId = new ObjectId(second._id);
  const within = new Date('2025-03-01T10:05:00.000Z');
  const later = new Date('2025-03-02T10:05:00.000Z');
  await mongo.db().collection('attempts').insertOne({
    quizId: new ObjectId(quizId), status: 'completed', totalQuestions: 2,
    startedAt: new Date('2025-03-01T10:00:00.000Z'), completedAt: later,
    abandonedAt: new Date('2025-03-01T10:06:00.000Z'),
    questionSnapshot: [{ _id: secondId }, { _id: firstId }],
    answers: [
      { questionId: firstId, answeredAt: later },
      { questionId: secondId, lastVisitedAt: later, visitTimestamps: [within, later] },
    ],
  });
  const historical = `${endpoint}?contentId=${quizId}&from=2025-03-01&to=`;
  await creator.get(historical + '2025-02-30', { expectedStatus: 400 });
  const before = await creator.get(historical + '2025-03-01', { expectedStatus: 200 });
  const after = await creator.get(historical + '2025-03-02', { expectedStatus: 200 });
  assert.equal(before.data.data.submitted, 0);
  assert.equal(before.data.data.explicitlyAbandoned, 1);
  assert.equal(before.data.data.questions[0].lastReachedUnsubmitted, 1);
  assert.equal(before.data.data.questions[0].lastReachedAbandoned, 1);
  assert.equal(before.data.data.questions[1].reached, 0);
  const historicalCohort = historical + '2025-03-01&device=unknown&audience=unknown&follower=unknown&source=unattributed';
  assert.equal((await creator.get(historicalCohort, { expectedStatus: 200 })).data.data.attempts, 1);
  assert.equal((await creator.get(historical + '2025-03-01&audience=guest', { expectedStatus: 200 })).data.data.attempts, 0);
  assert.equal(after.data.data.submitted, 1);
  assert.equal(after.data.data.explicitlyAbandoned, 0);
  assert.equal(after.data.data.questions[0].lastReachedUnsubmitted, 0);
  assert.equal(after.data.data.questions[1].answered, 1);
  assert.equal(after.data.data.accuracy.graded, 0);

  const firstQuestion = { _id: firstId, questionNumber: 1, questionText: 'First question?' };
  const secondQuestion = { _id: secondId, questionNumber: 2, questionText: 'Second question?' };
  const newStart = new Date('2025-03-04T10:00:00Z');
  const outcomes = [
    { questionId: firstId, selectedAnswer: 'PRIVATE_RESPONSE', isCorrect: true },
    { questionId: secondId, selectedAnswer: 'PRIVATE_RESPONSE', isCorrect: false },
    { questionId: new ObjectId(), selectedAnswer: 'PRIVATE_RESPONSE', isCorrect: true, isSkipped: true },
    { questionId: new ObjectId(), selectedAnswer: 'PRIVATE_RESPONSE' },
    { questionId: new ObjectId(), selectedAnswer: null, isCorrect: false },
  ];
  await mongo.db().collection('attempts').insertMany([
    { quizId: new ObjectId(quizId), status: 'completed', startedAt: newStart,
      completedAt: new Date('2025-03-04T10:10:00Z'), questionSnapshot: [firstQuestion, secondQuestion], answers: outcomes },
    { quizId: new ObjectId(quizId), status: 'completed', startedAt: newStart,
      completedAt: new Date('2025-03-05T10:10:00Z'), questionSnapshot: [secondQuestion, firstQuestion],
      answers: [outcomes[1], outcomes[0], outcomes[0]] },
    { quizId: new ObjectId(quizId), status: 'in_progress', startedAt: newStart,
      questionSnapshot: [secondQuestion], answers: [{ ...outcomes[1], isCorrect: true }] },
  ]);
  const grading = `${endpoint}?contentId=${quizId}&from=2025-03-04&to=`;
  const singleDay = await creator.get(grading + '2025-03-04', { expectedStatus: 200 });
  assert.equal(singleDay.data.data.accuracy.graded, 2);
  const bothDays = await creator.get(grading + '2025-03-05', { expectedStatus: 200 });
  assert.deepEqual(bothDays.data.data.accuracy, {
    graded: 4, correct: 2, omitted: 0,
    questions: [
      { questionNumber: 2, prompt: 'Second question?', graded: 2, correct: 0 },
      { questionNumber: 1, prompt: 'First question?', graded: 2, correct: 2 },
    ],
  });
  assert.doesNotMatch(JSON.stringify(bothDays.data), /PRIVATE_RESPONSE|questionId|selectedAnswer|userId/);
  await mongo.db().collection('attempts').insertOne({
    quizId: new ObjectId(quizId), completed: true,
    startedAt: new Date('2025-03-06T10:00:00Z'), completedAt: new Date('2025-03-06T10:05:00Z'),
    answers: [{ questionId: firstId, selectedAnswer: 'PRIVATE_RESPONSE', isCorrect: true }],
  });
  const legacy = await creator.get(`${endpoint}?contentId=${quizId}&from=2025-03-06&to=2025-03-06`, { expectedStatus: 200 });
  assert.deepEqual(legacy.data.data.accuracy.questions, [
    { questionNumber: 1, prompt: 'First question?', graded: 1, correct: 1 },
  ]);

  const compare = await creator.post('/api/v1/quiz/manual', {
    title: 'Another owned retention quiz',
    questions: [{ questionType: 'multiple_choice', questionText: 'Sample comparison question?', correctAnswer: 'A',
      options: [{ label: 'A', text: 'Yes', isCorrect: true }, { label: 'B', text: 'No' }] }],
  }, { expectedStatus: 201 });
  const compareId = compare.data.data.quizId;
  const overview = await creator.get(`/api/v1/analytics/studio?contentId=${quizId}`, { expectedStatus: 200 });
  assert.deepEqual(overview.data.data.retentionCatalog.map(item => [item.id, item.title]), [[compareId, 'Another owned retention quiz']]);
  await learner.get(url.replace(quizId, compareId), { expectedStatus: 404 });
  await mongo.db().collection('attempts').insertOne({
    quizId: new ObjectId(compareId), status: 'in_progress', totalQuestions: 1, startedAt: within,
  });
  const otherQuiz = await creator.get((historical + '2025-03-01').replace(quizId, compareId), { expectedStatus: 200 });
  assert.equal(otherQuiz.data.data.attempts, 1);
  assert.equal(otherQuiz.data.data.withoutProgress, 1);

  const challengeId = new ObjectId();
  await mongo.db().collection('quizzes').insertOne({
    _id: challengeId, title: 'Sealed retention fixture', uploader: new ObjectId(owner.userId), isChallenge: true,
  });
  await creator.get(url.replace(quizId, challengeId.toHexString()), { expectedStatus: 404 });
});

test('Retention benchmarks expose a fixed rounded public cohort with enough independent participants', async (t) => {
  const uri = process.env.MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());
  const db = mongo.db();
  const primary = new ApiClient();
  const other = new ApiClient();
  const [firstOwner, otherOwner] = await Promise.all([
    primary.registerTestUser('benchmarkauthor'), other.registerTestUser('benchmarkreader'),
  ]);
  const category = 'Retention Benchmark Fixture';
  const profile = { category, difficulty: 'Intermediate', questionCount: 2, contentKind: 'quiz', visibility: 'public' };
  const target = new ObjectId();
  const twin = new ObjectId();
  await db.collection('quizzes').insertMany([
    { _id: target, ...profile, title: 'Owned private quiz', visibility: 'private', uploader: new ObjectId(firstOwner.userId) },
    { _id: twin, ...profile, title: 'Matching owned quiz', uploader: new ObjectId(otherOwner.userId) },
  ]);
  const monday = new Date();
  monday.setUTCHours(0, 0, 0, 0);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const dayMs = 86_400_000;
  const startedAt = new Date(monday.getTime() - 14 * dayMs);
  const reachedAt = new Date(startedAt.getTime() + 1000);
  const questionIds = [new ObjectId(), new ObjectId()];
  const regularPeers = Array.from({ length: 5 }, () => ({
    ...profile, _id: new ObjectId(), title: 'Private benchmark fixture title',
    uploader: new ObjectId(), publishedAt: startedAt,
  }));
  const extras = [
    { ...profile, _id: new ObjectId(), uploader: new ObjectId(), visibility: 'private', isPublic: true },
    { ...profile, _id: new ObjectId(), uploader: new ObjectId(), isRestricted: true },
    { ...profile, _id: new ObjectId(), uploader: new ObjectId(), isChallenge: true },
    { ...profile, _id: new ObjectId(), uploader: new ObjectId(), questionCount: 6 },
    { ...profile, _id: new ObjectId(), uploader: new ObjectId(), difficulty: 'Advanced' },
    { ...profile, _id: new ObjectId(), uploader: regularPeers[0].uploader },
  ].map(quiz => ({ ...quiz, title: 'Excluded quiz', publishedAt: new Date(startedAt.getTime() - dayMs) }));
  await db.collection('quizzes').insertMany([...regularPeers, ...extras]);
  const fixture = (quizId, userId, second, markers = {}, time = startedAt) => ({
    quizId, userId, startedAt: time, status: 'in_progress', totalQuestions: 2,
    questionSnapshot: questionIds.map(_id => ({ _id })),
    answers: questionIds.slice(0, second ? 2 : 1).map(questionId => ({
      questionId, firstVisitedAt: new Date(time.getTime() + 1000), selectedAnswer: 'PRIVATE_BENCHMARK_ANSWER',
    })),
    ...markers,
  });
  const samples = [3, 6, 7, 9, 9];
  const learners = regularPeers.map(() => Array.from({ length: 20 }, () => new ObjectId()));
  await db.collection('attempts').insertMany([
    ...regularPeers.flatMap((peer, index) => learners[index].map((id, n) => fixture(
      peer._id, id, n < samples[index], index === 4 ? { analyticsSource: 'search' } : { analyticsPublicBenchmark: true },
    ))),
    ...extras.flatMap(peer => Array.from({ length: 20 }, () =>
      fixture(peer._id, new ObjectId(), true, { analyticsPublicBenchmark: true }))),
    ...regularPeers.flatMap(peer => [
      fixture(peer._id, peer.uploader, true, { analyticsPublicBenchmark: true }),
      fixture(peer._id, null, true, { analyticsPublicBenchmark: true }),
      fixture(peer._id, new ObjectId(), true, { analyticsPublicBenchmark: false, analyticsSource: 'explore' }),
      fixture(peer._id, new ObjectId(), true, { analyticsPublicBenchmark: true }, monday),
    ]),
    fixture(regularPeers[0]._id, learners[0][19], true, { analyticsPublicBenchmark: true }, reachedAt),
  ]);
  const route = id => `/api/v1/analytics/studio/retention-benchmark?contentId=${id}`;
  await new ApiClient().get(route(target), { expectedStatus: 401 });
  await other.get(route(target), { expectedStatus: 404 });
  await primary.get(route(target) + '&from=2025-01-01', { expectedStatus: 400 });
  const response = await primary.get(route(target), { expectedStatus: 200 });
  const data = response.data.data;
  assert.match(response.headers.get('cache-control') || '', /no-store/);
  assert.deepEqual(data.range, {
    from: new Date(monday.getTime() - 28 * dayMs).toISOString().slice(0, 10),
    to: new Date(monday.getTime() - dayMs).toISOString().slice(0, 10),
  });
  assert.deepEqual(data.points, [{ question: 1, reachPercent: 100 }, { question: 2, reachPercent: 35 }]);
  assert.deepEqual((await other.get(route(twin), { expectedStatus: 200 })).data.data, data);
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE_BENCHMARK_ANSWER|fixture title|creatorId|learnerId|quizId|samples/);

  await db.collection('quizzes').updateOne({ _id: regularPeers[4]._id }, { $set: { visibility: 'private', isPublic: true } });
  assert.deepEqual((await primary.get(route(target), { expectedStatus: 200 })).data.data.points, []);
  await db.collection('quizzes').updateOne({ _id: regularPeers[4]._id }, { $set: { visibility: 'public' } });
  await db.collection('attempts').bulkWrite(regularPeers.slice(1).flatMap((peer, index) =>
    learners[index + 1].map((userId, position) => ({ updateOne: {
      filter: { quizId: peer._id, userId }, update: { $set: { userId: learners[0][position] } },
    } }))));
  assert.deepEqual((await primary.get(route(target), { expectedStatus: 200 })).data.data.points, []);
});

test('Studio compares daily pace and credits acquisition to the first quiz started', async () => {
  assert.match(process.env.MONGO_URI || '', /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const service = process.env.ANALYTICS_SERVICE_URL || '';
  const credential = process.env.ANALYTICS_ATTEMPT_INGEST_KEY || '';
  assert.match(service, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.ok(credential, 'The isolated runner must supply the attempt producer credential');

  const author = new ApiClient();
  const outsider = new ApiClient();
  const [{ userId: creatorId }] = await Promise.all([
    author.registerTestUser('growthauthor'), outsider.registerTestUser('growthreader'),
  ]);
  async function publish(title) {
    const response = await author.post('/api/v1/quiz/manual', {
      title,
      questions: [{
        questionType: 'multiple_choice', questionText: 'What is 1 + 1?',
        options: [{ label: 'A', text: '2', isCorrect: true }, { label: 'B', text: '9' }],
        correctAnswer: 'A',
      }],
    }, { expectedStatus: 201 });
    return response.data.data.quizId;
  }
  const firstQuiz = await publish('First quiz for repeat learners');
  const secondQuiz = await publish('Follow-up quiz for repeat learners');
  const learners = Array.from({ length: 7 }, () => new ObjectId().toHexString());
  const oldAttempt = new ObjectId().toHexString();
  async function event(quizId, userId, timestamp, eventType = 'quiz.started.v1', attemptId = new ObjectId().toHexString()) {
    const response = await fetch(service + '/api/v1/analytics/events/ingest', {
      method: 'POST',
      headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: crypto.randomUUID(), eventType, timestamp, producer: 'attempt-service',
        data: { creatorId, quizId, userId, attemptId, isChallenge: false },
      }),
      signal: AbortSignal.timeout(6000),
    });
    assert.equal(response.status, 200, await response.text());
  }
  const olderLearner = new ObjectId().toHexString();
  await event(firstQuiz, olderLearner, '2025-01-19T08:00:00.000Z', 'quiz.started.v1', oldAttempt);
  await event(firstQuiz, olderLearner, '2025-01-19T08:02:00.000Z', 'quiz.completed.v1', oldAttempt);
  await event(secondQuiz, learners[6], '2025-02-09T09:00:00.000Z');

  for (const learner of learners) await event(firstQuiz, learner, '2025-02-10T09:00:00.000Z');
  await event(firstQuiz, null, '2025-02-11T12:00:00.000Z');
  for (const learner of learners.slice(0, 5)) await event(secondQuiz, learner, '2025-02-12T17:00:00.000Z');
  await event(secondQuiz, learners[5], '2025-02-10T17:00:00.000Z');

  const path = `/api/v1/analytics/studio?contentId=${firstQuiz}&from=2025-02-10&to=2025-02-16`;
  const { data: { data: report } } = await author.get(path, { expectedStatus: 200 });
  assert.deepEqual(report.typicalPerformance, {
    range: { from: '2025-01-13', to: '2025-02-09' },
    historical: { days: 28, starts: 1 / 28, completions: 1 / 28 },
    current: { days: 7, starts: 8 / 7, completions: 0 },
  });
  assert.deepEqual(report.audienceGrowth, [
    { quizId: firstQuiz, title: 'First quiz for repeat learners', newLearners: 6, returnedLearners: 5 },
  ]);
  assert.deepEqual(report.audienceActivity.range, { from: '2025-01-20', to: '2025-02-16' });
  assert.deepEqual(report.audienceActivity.weekdays.filter(row => row.count), [{ label: 'Monday', count: 7 }]);
  assert.deepEqual(report.audienceActivity.hours.filter(row => row.count), [{ label: '09:00', count: 7 }]);
  assert.deepEqual(report.attemptSegments.devices, [{ segment: 'unknown', starts: 8, completions: 0 }]);
  assert.deepEqual(report.attemptSegments.followers, [
    { segment: 'unknown', starts: 8, completions: 0, timedCompletions: 0, seconds: 0 },
  ]);
  assert.ok(learners.every(learner => !JSON.stringify(report).includes(learner)));
  const restricted = await outsider.get(path, { expectedStatus: 200 });
  assert.equal(restricted.data.data.typicalPerformance, null);
  assert.deepEqual(restricted.data.data.audienceGrowth, []);
  assert.deepEqual(restricted.data.data.audienceActivity.weekdays, []);
  const shortened = await author.get(path.replace('2025-02-16', '2025-02-11'), { expectedStatus: 200 });
  assert.deepEqual(shortened.data.data.audienceGrowth, []);
});

test('Marketplace conversion attributes previewed visits, free claims, and verified sandbox payments', async (t) => {
  const uri = process.env.MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());
  const db = mongo.db();
  const seller = new ApiClient(), buyer = new ApiClient(), other = new ApiClient(), guest = new ApiClient();
  const [owner, purchaser, visitor] = await Promise.all([
    seller.registerTestUser('conversion_seller'),
    buyer.registerTestUser('conversion_buyer'),
    other.registerTestUser('conversion_other'),
  ]);
  const sellerId = new ObjectId(owner.userId);
  const quiz = await seller.post('/api/v1/quiz/manual', {
    title: 'Conversion preview source',
    questions: [{ questionType: 'multiple_choice', questionText: 'Which is red?', correctAnswer: 'A',
      options: [{ label: 'A', text: 'Red', isCorrect: true }, { label: 'B', text: 'Blue' }] }],
  }, { expectedStatus: 201 });
  const ref = { contentType: 'quiz', contentId: quiz.data.data.quizId };
  const free = new ObjectId(), paid = new ObjectId(), hidden = new ObjectId();
  const listing = { sellerId, status: 'published', contentRef: ref, contents: [ref], currency: 'USD', licenseType: 'single_user' };
  await db.collection('marketplacelistings').insertMany([
    { ...listing, _id: free, title: 'Free listing', slug: 'conversion-free-listing', price: 0, isFree: true },
    { ...listing, _id: paid, title: 'Paid listing', slug: 'conversion-paid-listing', price: 5 },
    { ...listing, _id: hidden, title: 'Hidden draft', slug: 'conversion-hidden-draft', price: 5, status: 'draft' },
  ]);
  const path = id => `/api/v1/marketplace/listings/${id}`;
  await seller.get(path(paid), { expectedStatus: 200 });
  await guest.get(path(paid), { expectedStatus: 404 });
  await approvedSellerFixture(db, sellerId);
  await guest.get(path(paid), { expectedStatus: 200 });
  await other.get(path(paid), { expectedStatus: 200, headers: { 'Sec-Purpose': 'prefetch' } });
  await other.get(path(hidden), { expectedStatus: 404 });
  await other.post(path(paid) + '/preview-opened', {}, { expectedStatus: 204 });
  assert.equal(await db.collection('marketplacevisits').countDocuments({ sellerId }), 0);
  await Promise.all([buyer.get(path(paid), { expectedStatus: 200 }), buyer.get(path(paid), { expectedStatus: 200 })]);
  await buyer.post(path(paid) + '/preview-opened', {}, { expectedStatus: 204 });
  await buyer.post(path(paid) + '/preview-opened', {}, { expectedStatus: 204 });
  await buyer.get(path(free), { expectedStatus: 200 });
  await other.get(path(paid), { expectedStatus: 200 });
  await buyer.post(path(free) + '/claim', {}, { expectedStatus: 200 });
  await buyer.post(path(free) + '/claim', {}, { expectedStatus: 200 });

  const orderRoute = '/api/v1/marketplace/orders';
  const order = await buyer.post(orderRoute, { listingId: String(paid) }, {
    expectedStatus: 201, headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
  const orderId = new ObjectId(order.data.data.order.orderId);
  const pending = await other.post(orderRoute, { listingId: String(paid) }, {
    expectedStatus: 201, headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
  const visits = await db.collection('marketplacevisits').find({ sellerId }).toArray();
  assert.equal(visits.length, 3);
  assert.ok(visits.every(visit => !Object.hasOwn(visit, 'viewerId') && /^[\da-f]{64}$/.test(visit.viewerKey)));
  const today = visits[0].day;
  const endpoint = '/api/v1/analytics/studio/conversion';
  const report = `${endpoint}?from=${today}&to=${today}`;
  await guest.get(report, { expectedStatus: 401 });
  await seller.get(report + '&sellerId=' + visitor.userId, { expectedStatus: 400 });
  const initial = await seller.get(report, { expectedStatus: 200 });
  assert.deepEqual(initial.data.data.summary, { visits: 3, previews: 1, freeClaims: 1, paidPurchases: 0, converted: 1 });

  const orders = db.collection('marketplaceorders');
  const paidOrder = await orders.findOne({ _id: orderId });
  assert.equal(String(paidOrder.buyerId), purchaser.userId);
  assert.ok(visits.some(visit => String(visit._id) === String(paidOrder.analyticsVisitId)));
  assert.equal(order.data.data.order.analyticsVisitId, undefined);
  const now = new Date();
  await orders.updateOne({ _id: orderId }, { $set: {
    status: 'completed', providerSessionId: 'cs_test_conversion', paymentIntentId: 'pi_conversion', paidAt: now, active: false,
  } });
  await orders.updateOne({ _id: new ObjectId(pending.data.data.order.orderId) }, { $set: {
    providerSessionId: 'cs_live_unverified', paymentIntentId: 'pi_unverified', paidAt: now, active: false, status: 'completed',
  } });
  const completed = await seller.get(report, { expectedStatus: 200 });
  assert.match(completed.headers.get('cache-control') || '', /no-store/);
  assert.deepEqual(completed.data.data.summary, { visits: 3, previews: 1, freeClaims: 1, paidPurchases: 1, converted: 2 });
  assert.equal(completed.data.data.listings[0].title, 'Paid listing');
  assert.deepEqual(completed.data.data.daily[0], { date: today, ...completed.data.data.summary });
  assert.doesNotMatch(JSON.stringify(completed.data), /viewerKey|buyerId|paymentIntent|analyticsVisitId|cs_test_/);
  assert.equal((await other.get(report, { expectedStatus: 200 })).data.data.summary.visits, 0);

  const oldVisit = await db.collection('marketplacevisits').findOne({ _id: paidOrder.analyticsVisitId });
  const yesterday = new Date(now.getTime() - 86_400_000);
  const yesterdayDay = yesterday.toISOString().slice(0, 10);
  await db.collection('marketplacevisits').updateOne({ _id: oldVisit._id }, { $set: { firstSeenAt: yesterday, day: yesterdayDay } });
  const deferred = await seller.get(`${endpoint}?from=${yesterdayDay}&to=${yesterdayDay}`, { expectedStatus: 200 });
  assert.deepEqual([deferred.data.data.summary.visits, deferred.data.data.summary.paidPurchases], [1, 1]);
  const past = new Date(now.getTime() - 8 * 86_400_000);
  const pastDay = past.toISOString().slice(0, 10);
  await db.collection('marketplacevisits').updateOne({ _id: oldVisit._id }, { $set: { firstSeenAt: past, day: pastDay } });
  const expired = await seller.get(`${endpoint}?from=${pastDay}&to=${pastDay}`, { expectedStatus: 200 });
  assert.deepEqual([expired.data.data.summary.visits, expired.data.data.summary.paidPurchases], [1, 0]);
});

test('Marketplace counts complete licensed downloads once per viewer, file, and listing day', async (t) => {
  const uri = process.env.MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());
  const db = mongo.db();
  const seller = new ApiClient(), buyer = new ApiClient(), outsider = new ApiClient();
  const [owner, customer] = await Promise.all([
    seller.registerTestUser('downloads_seller'),
    buyer.registerTestUser('downloads_buyer'),
    outsider.registerTestUser('downloads_outsider'),
  ]);
  const sellerId = new ObjectId(owner.userId);
  const buyerId = new ObjectId(customer.userId);
  const assetId = crypto.randomUUID();
  const storage = process.env.MEDIA_STORAGE_PATH || '';
  assert.match(storage, /quizfocus-verify-[^\\/]+[\\/]media$/);
  const file = join(storage, assetId + '.csv');
  const content = 'Question,Answer\nWhat is 2+2?,4\n';
  await mkdir(storage, { recursive: true });
  await writeFile(file, content);
  await db.collection('mediaassets').insertOne({
    _id: assetId, ownerId: owner.userId, status: 'ready', purpose: 'educational-resource',
    kind: 'spreadsheet', originalName: 'Sample.csv', sourceMimeType: 'text/csv', sourcePath: file, deletedAt: null,
  });

  const free = new ObjectId(), paid = new ObjectId(), denied = new ObjectId();
  const contentRef = { contentType: 'educational_resource', contentId: assetId };
  const listing = { sellerId, status: 'published', publishedAt: new Date(), contentRef, allowDownload: true };
  await db.collection('marketplacelistings').insertMany([
    { ...listing, _id: free, title: 'Free resource', slug: 'download-free-resource' },
    { ...listing, _id: paid, title: 'Paid resource', slug: 'download-paid-resource' },
    { ...listing, _id: denied, title: 'View-only resource', slug: 'download-view-only', allowDownload: false },
  ]);
  await db.collection('marketplaceentitlements').insertMany([
    { listingId: free, userId: buyerId, source: 'free', status: 'active' },
    { listingId: paid, userId: buyerId, source: 'purchase', status: 'active' },
    { listingId: denied, userId: buyerId, source: 'free', status: 'active' },
  ]);
  const path = `/api/v1/media/assets/${assetId}/access?download=1`;
  await outsider.get(path + '&listingId=' + free, { expectedStatus: 403 });
  await buyer.get(path + '&listingId=' + denied, { expectedStatus: 403 });
  await buyer.get(path + '&listingId=' + new ObjectId(), { expectedStatus: 403 });
  const grant = async (client, id) => (await client.get(path + (id ? '&listingId=' + id : ''), { expectedStatus: 200 })).data.data.accessUrl;
  const stream = async (client, accessUrl, options = {}) => {
    const response = await fetch(process.env.GATEWAY_URL + accessUrl, {
      ...options, headers: { Authorization: `Bearer ${client.token}`, ...options.headers },
    });
    return { status: response.status, body: await response.text(), disposition: response.headers.get('content-disposition') };
  };
  const collection = db.collection('marketplacedownloads');
  const legacy = await grant(buyer);
  assert.equal((await stream(buyer, legacy)).body, content);
  assert.equal((await stream(seller, await grant(seller, free))).status, 200);
  const freeGrant = await grant(buyer, free);
  assert.equal((await stream(buyer, freeGrant, { method: 'HEAD' })).status, 200);
  assert.equal((await stream(buyer, freeGrant, { headers: { Range: 'bytes=0-2' } })).status, 206);
  assert.match((await stream(buyer, freeGrant.replace('&download=1', ''))).disposition, /^inline/);
  assert.equal(await collection.countDocuments({ sellerId }), 0);
  const downloaded = await stream(buyer, freeGrant + '&listingId=' + paid);
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.body, content);
  const stored = await waitForRecord(() => collection.findOne({ sellerId, listingId: free }), 'Download completion was not recorded');
  assert.equal(stored.source, 'free');
  assert.doesNotMatch(JSON.stringify(stored), /viewerId|viewerKey|buyerId|assetId|Sample\.csv/);

  assert.equal((await stream(buyer, await grant(buyer, free))).status, 200);
  const paidGrant = await grant(buyer, paid);
  const wholeRange = await stream(buyer, paidGrant, { headers: { Range: `bytes=0-${Buffer.byteLength(content) - 1}` } });
  assert.equal(wholeRange.status, 206);
  assert.equal(wholeRange.body, content);
  await waitForRecord(() => collection.findOne({ sellerId, listingId: paid }), 'Full-range download was not recorded');
  assert.equal(await collection.countDocuments({ sellerId }), 2);
  await db.collection('marketplaceentitlements').updateOne({ listingId: paid, userId: buyerId }, { $set: { status: 'revoked' } });
  assert.equal((await stream(buyer, paidGrant)).status, 403);

  const endpoint = `/api/v1/analytics/studio/downloads?from=${stored.day}&to=${stored.day}`;
  await new ApiClient().get(endpoint, { expectedStatus: 401 });
  await seller.get(endpoint + '&sellerId=' + buyerId, { expectedStatus: 400 });
  const report = await seller.get(endpoint, { expectedStatus: 200 });
  assert.match(report.headers.get('cache-control') || '', /no-store/);
  const expected = { downloads: 2, freeDownloads: 1, purchaseDownloads: 1, otherDownloads: 0 };
  assert.deepEqual(report.data.data.summary, expected);
  assert.deepEqual(report.data.data.daily, [{ date: stored.day, ...expected }]);
  assert.deepEqual(report.data.data.listings.map(row => row.title).sort(), ['Free resource', 'Paid resource']);
  const hidden = await outsider.get(endpoint, { expectedStatus: 200 });
  assert.equal(hidden.data.data.summary.downloads, 0);
  assert.deepEqual(hidden.data.data.listings, []);
});

test('Studio Revenue reports only the signed-in seller’s verified sandbox payments and full refunds', async (t) => {
  const uri = process.env.MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());

  const seller = new ApiClient();
  const other = new ApiClient();
  const [owner, anotherOwner] = await Promise.all([
    seller.registerTestUser('sandboxseller'),
    other.registerTestUser('otherseller'),
  ]);
  const sellerId = new ObjectId(owner.userId);
  const otherId = new ObjectId(anotherOwner.userId);
  const day1 = '2025-01-07';
  const day2 = '2025-01-08';
  const paidAt = new Date(day1 + 'T23:59:59.999Z');
  const refundedAt = new Date(day2 + 'T00:00:00.000Z');
  const orders = mongo.db().collection('marketplaceorders');
  function order(fields = {}) {
    const id = new ObjectId();
    return {
      _id: id, sellerId, buyerId: new ObjectId(), listingId: new ObjectId(),
      provider: 'stripe', idempotencyKey: id.toHexString(), providerSessionId: `cs_test_${id}`,
      paymentIntentId: `pi_${id}`, amountMinor: 1000, sellerMinor: 850, commissionMinor: 150,
      taxMinor: 99, currency: 'USD', paidAt, status: 'completed', listingTitle: 'Private order data',
      ...fields,
    };
  }
  await orders.insertMany([
    order({ status: 'refunded', refundedAt }),
    order({ currency: 'EUR', amountMinor: 500, sellerMinor: 425, commissionMinor: 75 }),
    order({ sellerId: otherId, amountMinor: 10000, sellerMinor: 8500, commissionMinor: 1500 }),
    order({ status: 'checkout_open', paidAt: null, paymentIntentId: null }),
    order({ providerSessionId: 'cs_live_fixture' }),
    order({ paidAt: new Date(day2 + 'T23:59:59.999Z'), refundedAt: null }),
  ]);

  const endpoint = '/api/v1/analytics/studio/revenue';
  const request = `${endpoint}?from=${day1}&to=${day2}`;
  await new ApiClient().get(request, { expectedStatus: 401 });
  await seller.get(`${endpoint}?from=2025-02-30&to=${day2}`, { expectedStatus: 400 });
  await seller.get(`${endpoint}?from=2023-01-01&to=${day2}`, { expectedStatus: 400 });
  await seller.get(`${request}&sellerId=${otherId}`, { expectedStatus: 400 });
  const report = await seller.get(request, { expectedStatus: 200 });
  assert.match(report.headers.get('cache-control') || '', /no-store/);
  assert.equal(report.data.data.mode, 'test');
  assert.deepEqual(report.data.data.range, { from: day1, to: day2 });
  assert.deepEqual(report.data.data.daily, [
    { date: day1, currency: 'EUR', sales: 1, fullRefunds: 0, salesMinor: 500, fullRefundsMinor: 0,
      sellerSalesMinor: 425, sellerRefundsMinor: 0, commissionMinor: 75 },
    { date: day1, currency: 'USD', sales: 1, fullRefunds: 0, salesMinor: 1000, fullRefundsMinor: 0,
      sellerSalesMinor: 850, sellerRefundsMinor: 0, commissionMinor: 150 },
    { date: day2, currency: 'USD', sales: 1, fullRefunds: 1, salesMinor: 1000, fullRefundsMinor: 1000,
      sellerSalesMinor: 850, sellerRefundsMinor: 850, commissionMinor: 150 },
  ]);
  const onlyRefundDay = await seller.get(`${endpoint}?from=${day2}&to=${day2}`, { expectedStatus: 200 });
  assert.deepEqual(onlyRefundDay.data.data.daily, report.data.data.daily.slice(2));
  const otherReport = await other.get(request, { expectedStatus: 200 });
  assert.equal(otherReport.data.data.daily.length, 1);
  assert.equal(otherReport.data.data.daily[0].salesMinor, 10000);
  assert.doesNotMatch(JSON.stringify(report.data), /buyerId|paymentIntent|Private order data|cs_test_/);
});

test('Search Insights attributes public quiz opens and releases only aggregate topic demand', async (t) => {
  const uri = process.env.ANALYTICS_MONGO_URI || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_analytics_verification\?replicaSet=quizfocusAnalytics$/);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());
  const events = mongo.db().collection('analytics_events');
  const author = new ApiClient();
  const viewers = Array.from({ length: 5 }, () => new ApiClient());
  const accounts = await Promise.all([
    author.registerTestUser('searchauthor'), ...viewers.map(viewer => viewer.registerTestUser('searchviewer')),
  ]);
  const quiz = await author.post('/api/v1/quiz/manual', {
    title: 'Physics search topic fixture',
    questions: [{
      questionType: 'multiple_choice', questionText: 'Which unit measures force?',
      options: [{ label: 'A', text: 'Newton', isCorrect: true }, { label: 'B', text: 'Joule' }],
      correctAnswer: 'A',
    }],
  }, { expectedStatus: 201 });
  const { quizId } = quiz.data.data;
  const lookup = async (viewer, term) => {
    const response = await viewer.get('/api/v1/search/universal', {
      expectedStatus: 200, query: { q: term, type: 'quizzes' },
    });
    return response.data.data.insightToken;
  };
  const record = (viewer, token, id) => viewer.post('/api/v1/search/insights', {
    token, ...(id ? { quizId: id } : {}),
  }, { expectedStatus: 204 });
  const topic = { eventType: 'quiz.search.topic-demand.v1', 'data.topic': 'Physics' };
  const first = await lookup(viewers[0], 'physics');
  assert.equal(typeof first, 'string');
  assert.equal(await events.countDocuments(topic), 0);
  assert.equal(await lookup(viewers[0], 'person@example.invalid'), undefined);
  await record(viewers[1], first, quizId);
  await record(viewers[0], first, new ObjectId().toHexString());
  assert.equal(await events.countDocuments(topic), 0);
  await record(viewers[0], first, quizId);
  await record(viewers[0], first, quizId);
  await waitForRecord(() => events.findOne(topic), 'No committed search demand event');
  const platformPath = '/api/v1/analytics/studio/search-insights';
  assert.equal((await new ApiClient().get(platformPath)).status, 401);
  assert.deepEqual((await author.get(platformPath)).data.data.topics, []);

  await Promise.all(viewers.slice(1).map(async viewer => record(viewer, await lookup(viewer, 'physics'), quizId)));
  await Promise.all(viewers.map(async viewer => record(viewer, await lookup(viewer, 'geometry'))));
  const opened = { eventType: 'quiz.search.result-opened.v1', quizId };
  await waitForRecord(async () => (await events.countDocuments(opened)) === 5 &&
    (await events.countDocuments({ ...topic, 'data.topic': 'Geometry' })) === 5, 'The search outbox did not deliver all fixtures');
  assert.equal(await events.countDocuments(topic), 5);
  const platform = await author.get(platformPath, { expectedStatus: 200 });
  assert.deepEqual(platform.data.data.topics, [
    { topic: 'Geometry', searches: 5, relativeVolume: 100, searchesWithoutResults: 5 },
    { topic: 'Physics', searches: 5, relativeVolume: 100, searchesWithoutResults: null },
  ]);
  assert.deepEqual(platform.data.data.audienceTopics, []);
  const startFilter = { eventType: 'quiz.started.v1', quizId };
  const start = viewer => viewer.post('/api/v1/attempts/start', { quizId }, { expectedStatus: 201 });
  const credit = await viewers[0].post('/api/v1/search/insights', {
    token: await lookup(viewers[0], 'physics'), quizId, withAttribution: true,
  }, { expectedStatus: 200 });
  const grant = credit.data.data.attribution;
  await viewers[0].post('/api/v1/attempts/start', { quizId, attribution: grant }, { expectedStatus: 201 });
  await viewers[1].post('/api/v1/attempts/start', { quizId, attribution: grant }, { expectedStatus: 201 });
  await Promise.all(viewers.slice(2, 4).map(start));
  await waitForRecord(async () => (await events.countDocuments(startFilter)) === 4,
    'The first four viewers did not reach the audience ledger');
  assert.deepEqual((await author.get(platformPath)).data.data.audienceTopics, []);

  const otherSearchers = Array.from({ length: 3 }, () => new ApiClient());
  await Promise.all(otherSearchers.map(viewer => viewer.registerTestUser('searchother')));
  await Promise.all([viewers[0], author, ...otherSearchers].map(async viewer =>
    record(viewer, await lookup(viewer, 'biology'))));
  await waitForRecord(async () => (await events.countDocuments({ ...topic, 'data.topic': 'Biology' })) === 5,
    'Platform-only topic did not reach the search ledger');
  await start(viewers[4]);
  await waitForRecord(async () => (await events.countDocuments(startFilter)) === 5,
    'The fifth viewer did not reach the audience ledger');
  const audience = await author.get(platformPath, { expectedStatus: 200 });
  assert.match(audience.headers.get('cache-control') || '', /no-store/);
  assert.ok(audience.data.data.topics.some(row => row.topic === 'Biology'));
  assert.deepEqual(audience.data.data.audienceTopics, [
    { topic: 'Geometry', searches: 5, relativeVolume: 100 },
    { topic: 'Physics', searches: 5, relativeVolume: 100 },
  ]);
  assert.deepEqual((await viewers[0].get(platformPath)).data.data.audienceTopics, []);
  await viewers[0].get(`${platformPath}?creatorId=${accounts[0].userId}`, { expectedStatus: 400 });
  assert.ok(accounts.every(account => !JSON.stringify(audience.data).includes(account.userId)));

  const ownerPath = `/api/v1/analytics/studio?contentId=${quizId}`;
  const scoped = await author.get(ownerPath, { expectedStatus: 200 });
  assert.deepEqual(scoped.data.data.reach.searches, [{ label: 'Physics', count: 5 }]);
  const searched = await author.get(`${ownerPath}&source=search`, { expectedStatus: 200 });
  assert.equal(searched.data.data.summary.starts, 1);
  assert.deepEqual(searched.data.data.reach.sources, [{ label: 'QuizFocus search', count: 5 }]);
  assert.equal(searched.data.data.summary.impressions, 0);
  assert.deepEqual((await viewers[0].get(ownerPath)).data.data.reach.searches, []);
  assert.doesNotMatch(JSON.stringify([platform.data, audience.data, scoped.data]), /cohortKey|insightToken|example\.invalid/);
  const fullTitle = await viewers[0].get('/api/v1/search/universal', {
    expectedStatus: 200, query: { q: 'Physics search topic fixture', type: 'quizzes' },
  });
  assert.equal(fullTitle.data.data.insightToken, undefined);
  assert.equal(typeof fullTitle.data.data.resultProof, 'string');
  await viewers[1].post('/api/v1/search/insights', {
    token: fullTitle.data.data.resultProof, quizId, withAttribution: true,
  }, { expectedStatus: 204 });
  await viewers[0].post('/api/v1/search/insights', {
    token: fullTitle.data.data.resultProof, quizId, withAttribution: true,
  }, { expectedStatus: 200 });
  const ordinaryOpen = await waitForRecord(
    () => events.findOne({ ...opened, 'data.topic': { $exists: false } }),
    'The ordinary Search open was not recorded',
  );
  assert.equal(ordinaryOpen.data.sourceType, 'search');
  assert.equal(ordinaryOpen.data.cohortKey, undefined);
  assert.doesNotMatch(JSON.stringify(ordinaryOpen.data), /Physics search topic fixture|resultProof/);
});

test('Studio Trends ranks comparable public quizzes and checks current visibility before release', async (t) => {
  const uri = process.env.MONGO_URI || '';
  const ingestOrigin = process.env.ANALYTICS_SERVICE_URL || '';
  const key = process.env.ANALYTICS_QUIZ_INGEST_KEY || '';
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  assert.match(ingestOrigin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.ok(key);
  const mongo = await new MongoClient(uri).connect();
  t.after(() => mongo.close());

  const author = new ApiClient();
  const peer = new ApiClient();
  const empty = new ApiClient();
  const [ownUser, peerUser] = await Promise.all([
    author.registerTestUser('trendsauthor'), peer.registerTestUser('trendspeer'), empty.registerTestUser('trendsempty'),
  ]);
  const quizzes = mongo.db().collection('quizzes');
  async function publish(client, title, category, createdAt, publishedAt = createdAt) {
    const result = await client.post('/api/v1/quiz/manual', {
      title, category, visibility: 'public',
      questions: [{
        questionType: 'multiple_choice', questionText: 'What is 2 + 2?',
        options: [{ label: 'A', text: '4', isCorrect: true }, { label: 'B', text: '6' }], correctAnswer: 'A',
      }],
    }, { expectedStatus: 201 });
    const { quizId } = result.data.data;
    assert.equal((await quizzes.updateOne({ _id: new ObjectId(quizId) }, {
      $set: { createdAt: new Date(createdAt), publishedAt: publishedAt ? new Date(publishedAt) : null },
    })).modifiedCount, 1);
    return quizId;
  }
  const old = '2025-01-01T00:00:00.000Z';
  const created = '2025-01-25T00:00:00.000Z';
  const ownQuiz = await publish(author, 'My Physics quiz', 'Physics', old);
  const breakout = await publish(peer, 'Older quiz gaining opens', 'physics', old);
  const recent = await publish(peer, 'Older draft recently published', 'Physics', old, created);
  const undated = await publish(peer, 'Legacy quiz without a publication date', 'Physics', created, null);
  const irrelevant = await publish(peer, 'Outside catalog category', 'History', created);
  const formerlyPublic = await publish(peer, 'Confidential title', 'Physics', created);
  const small = await publish(peer, 'Low-volume Physics quiz', 'Physics', created);

  async function opens(quizId, creatorId, timestamp, total) {
    for (let i = 0; i < total; i += 1) {
      const response = await fetch(ingestOrigin + '/api/v1/analytics/events/ingest', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: crypto.randomUUID(), eventType: 'quiz.discovery.opened.v1', producer: 'quiz-service', timestamp,
          data: { quizId, creatorId, sourceType: 'explore', isChallenge: false },
        }),
        signal: AbortSignal.timeout(6000),
      });
      assert.equal(response.status, 200, await response.text());
    }
  }
  const lastWeek = '2025-02-15T09:00:00.000Z';
  const priorWeek = '2025-02-04T09:00:00.000Z';
  for (const [quizId, total] of [[breakout, 7], [recent, 6], [irrelevant, 6], [formerlyPublic, 6], [small, 4]]) {
    await opens(quizId, peerUser.userId, lastWeek, total);
  }
  await opens(ownQuiz, ownUser.userId, lastWeek, 5);
  await opens(breakout, peerUser.userId, priorWeek, 5);
  await opens(recent, peerUser.userId, priorWeek, 2);
  await opens(recent, peerUser.userId, '2025-02-17T00:00:00.000Z', 1);
  await opens(undated, peerUser.userId, lastWeek, 5);

  const route = '/api/v1/analytics/studio/trends?to=2025-02-16';
  await new ApiClient().get(route, { expectedStatus: 401 });
  await author.get('/api/v1/analytics/studio/trends?to=2025-02-30', { expectedStatus: 400 });
  const before = await author.get(route, { expectedStatus: 200 });
  assert.ok(before.data.data.breakouts.some(row => row.quizId === formerlyPublic));
  await quizzes.updateOne({ _id: new ObjectId(formerlyPublic) }, { $set: { visibility: 'private', isPublic: true } });

  const after = await author.get(route, { expectedStatus: 200 });
  const result = after.data.data;
  assert.match(after.headers.get('cache-control') || '', /no-store/);
  assert.deepEqual(result.categories, ['Physics']);
  assert.deepEqual(result.current, { from: '2025-02-10', to: '2025-02-16' });
  assert.deepEqual(result.comparison, { from: '2025-02-03', to: '2025-02-09' });
  assert.deepEqual(result.breakouts.map(row => [row.quizId, row.opens, row.previousOpens]), [
    [undated, 5, null], [recent, 6, null], [breakout, 7, 5],
  ]);
  assert.deepEqual(result.recent.map(row => [row.quizId, row.publishedAt, row.opens]), [[recent, created, 6]]);
  assert.doesNotMatch(JSON.stringify(after.data), /Confidential title|creatorId|userId|eventId/);
  const fallback = await empty.get(route, { expectedStatus: 200 });
  assert.deepEqual(fallback.data.data.categories, []);
  assert.ok(fallback.data.data.recent.some(row => row.quizId === irrelevant));
  assert.ok(fallback.data.data.recent.every(row => row.quizId !== formerlyPublic));
});

test('Historical backfill reconciles source counts and keeps sealed results out of Analytics', async (t) => {
  const sourceUri = process.env.MONGO_URI || '';
  const analyticsUri = process.env.ANALYTICS_MONGO_URI || '';
  assert.match(sourceUri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_verification$/);
  assert.match(analyticsUri, /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_analytics_verification\?replicaSet=quizfocusAnalytics$/);
  const source = await new MongoClient(sourceUri).connect();
  const analytics = await new MongoClient(analyticsUri).connect();
  t.after(() => Promise.all([analytics.close(), source.close()]));
  const creator = new ObjectId();
  const learner = new ObjectId();
  const quizId = new ObjectId();
  const challengeId = new ObjectId();
  await source.db().collection('quizzes').insertMany([
    { _id: quizId, uploader: creator, questionCount: 2, questions: [{ correctAnswer: 'SECRET ANSWER' }] },
    { _id: challengeId, uploader: creator, isChallenge: true, challengeStatus: 'active',
      questionCount: 2, deadlineAt: new Date('2035-01-01') },
  ]);
  const common = {
    userId: learner, totalQuestions: 2, status: 'completed', startedAt: new Date('2024-02-01T10:00:00Z'),
    completedAt: new Date('2024-02-02T10:00:00Z'), score: 1, totalMarks: 2, answers: [{ text: 'SECRET ANSWER' }],
  };
  await source.db().collection('attempts').insertMany([
    { ...common, quizId, analyticsFollowerStatus: 'follower', analyticsSource: 'explore' },
    { ...common, quizId: challengeId, challengeAttempt: true },
    { ...common, quizId, status: 'abandoned', completedAt: null },
    { ...common, quizId, status: 'abandoned', startedAt: new Date('2024-01-31'), completedAt: null,
      abandonedAt: new Date('2024-02-02T12:00:00Z'), analyticsStartDevice: 'tablet' },
    { ...common, quizId: new ObjectId() },
    { ...common, quizId, startedAt: new Date('2024-01-31'), completedAt: new Date('2024-02-03') },
  ]);

  const compareUri = new URL(analyticsUri);
  compareUri.pathname = '/quizfocus_analytics_history_comparison';
  await analytics.db('quizfocus_analytics_history_comparison').collection('daily_quiz_metrics').insertOne({
    date: '2024-02-01', quizId: quizId.toHexString(), starts: 99, completions: 0,
  });
  const targetUri = new URL(analyticsUri);
  const targetName = 'quizfocus_analytics_backfill_integration';
  targetUri.pathname = '/' + targetName;
  const target = analytics.db(targetName);
  const cli = fileURLToPath(new URL('../../services/analytics-service/dist/maintenance/backfill-attempts-cli.js', import.meta.url));
  const env = {
    ...process.env, ANALYTICS_BACKFILL_SOURCE_URI: sourceUri, ANALYTICS_BACKFILL_TARGET_URI: targetUri.href,
    ANALYTICS_BACKFILL_FROM: '2024-02-01', ANALYTICS_BACKFILL_TO: '2024-02-03', ANALYTICS_BACKFILL_COMPARE_URI: '',
  };
  const run = async (flags, override = {}, exit = 0) => {
    let stdout;
    try {
      ({ stdout } = await promisify(execFile)(process.execPath, [cli, ...flags], { env: { ...env, ...override } }));
      assert.equal(exit, 0);
    } catch (error) {
      if (exit === 0) throw error;
      assert.equal(error.code, exit);
      if (exit === 1) return undefined;
      stdout = error.stdout;
    }
    return stdout ? JSON.parse(stdout.slice(stdout.indexOf('{'))) : undefined;
  };

  const dry = await run([], { ANALYTICS_BACKFILL_COMPARE_URI: compareUri.href }, 2);
  assert.equal(dry.existing.quizzes.differingRows, 4);
  assert.equal(await target.collection('analytics_events').countDocuments(), 0);
  assert.deepEqual(dry.skipped, { abandonmentTimestampUnavailable: 1, malformedOrMissingQuiz: 1 });

  const result = await run(['--write']);
  assert.equal(result.inserted, 8);
  assert.equal(result.differences, false);
  assert.equal(result.sourceDigest, dry.sourceDigest);
  assert.equal((await run(['--write'])).duplicates, 8);
  await run(['--write'], { ANALYTICS_BACKFILL_TO: '2024-02-04' }, 1);
  assert.equal(await source.db().collection('attempts').countDocuments({ userId: learner }), 6);
  const contest = await target.collection('daily_challenge_metrics').findOne({ challengeId: challengeId.toHexString() });
  assert.equal(contest.totalParticipants, 1);
  assert.equal(contest.totalSubmissions, 1);
  assert.deepEqual(contest.scores, []);
  const ranked = await target.collection('analytics_events').find({ 'data.isChallenge': true }).toArray();
  assert.equal(ranked.length, 4);
  for (const { data } of ranked) {
    assert.equal(data.userId, undefined);
    assert.equal(data.score, undefined);
    assert.equal(data.answers, undefined);
  }
  const restored = await target.collection('analytics_events').find({
    quizId: quizId.toHexString(), 'data.followerStatus': 'follower',
  }).toArray();
  assert.deepEqual(restored.map(row => row.eventType).sort(), ['quiz.completed.v1', 'quiz.started.v1']);
  assert.ok(restored.every(row => row.data.trafficSource === 'explore' && row.data.userId === undefined));
  const restart = await target.collection('analytics_events').findOne({ eventType: 'quiz.abandoned.v1' });
  assert.equal(restart.data.deviceClass, 'tablet');
  assert.equal(restart.data.userId, undefined);
  assert.equal(restart.timestamp.toISOString(), '2024-02-02T12:00:00.000Z');
  const restarts = await target.collection('daily_quiz_metrics').findOne({ quizId: quizId.toHexString(), date: '2024-02-02' });
  assert.equal(restarts.abandonments, 1);
  assert.equal((await target.collection('daily_quiz_metrics').findOne({ quizId: challengeId.toHexString(), date: '2024-02-02' })).totalMaxScore, 0);
});
