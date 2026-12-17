import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.PORT = '5015';
process.env.CLIENT_URL = 'http://localhost:5173,http://localhost:3000';
process.env.JWT_SECRET = 'quizfocus-local-development-secret-minimum-32-bytes-long';
const testMongoUri = process.env.ANALYTICS_TEST_MONGO_URI;
const disposableDatabase = /^mongodb:\/\/127\.0\.0\.1:\d+\/quizfocus_analytics_ingest_verification\?replicaSet=quizfocusAnalytics$/.test(testMongoUri ?? '');
if (testMongoUri && !disposableDatabase) throw new Error('Expected a disposable local Analytics ingestion database');
process.env.MONGO_URI = testMongoUri || 'mongodb://127.0.0.1:27017/quizfocus_analytics_ingest_verification';
const attemptKey = crypto.randomBytes(32).toString('hex');
const marketplaceKey = crypto.randomBytes(32).toString('hex');
const challengeKey = crypto.randomBytes(32).toString('hex');
const authKey = crypto.randomBytes(32).toString('hex');
process.env.ANALYTICS_ATTEMPT_INGEST_KEY = attemptKey;
process.env.ANALYTICS_MARKETPLACE_INGEST_KEY = marketplaceKey;
process.env.ANALYTICS_CHALLENGE_INGEST_KEY = challengeKey;
process.env.ANALYTICS_AUTH_INGEST_KEY = authKey;
const headersFor = (key = attemptKey) => ({
  'Content-Type': 'application/json',
  Authorization: 'Bearer ' + key,
});

const { start, shutdown } = await import('../dist/server.js');
const { reconcileAnalyticsLedger } = await import('../dist/maintenance/reconcile-ledger.js');
const {
  ProcessedEvent,
  AnalyticsEvent,
  DailyQuizMetric,
  DailyCreatorMetric,
  DailyMarketplaceMetric,
  DailyAudienceMetric,
  DailyChallengeMetric,
} = await import('../dist/models/index.js');

describe('Analytics Service — Ingestion Endpoint & Aggregations', { skip: !disposableDatabase }, () => {
  let baseUrl;

  before(async () => {
    const server = await start(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => shutdown(false));

  it('requires the correct producer key and event permission for internal writes', async () => {
    const eventId = crypto.randomUUID();
    const body = JSON.stringify({
      eventId,
      eventType: 'marketplace.listing_purchased.v1',
      timestamp: new Date().toISOString(),
      producer: 'marketplace-service',
      data: {},
    });
    const endpoint = `${baseUrl}/api/v1/analytics/events/ingest`;
    const missing = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    assert.equal(missing.status, 401);
    const forged = await fetch(endpoint, { method: 'POST', headers: headersFor(), body });
    assert.equal(forged.status, 403);
    const wrongType = await fetch(endpoint, {
      method: 'POST',
      headers: headersFor(),
      body: body.replace('marketplace-service', 'attempt-service'),
    });
    assert.equal(wrongType.status, 403);
    assert.equal(await AnalyticsEvent.countDocuments({ eventId }), 0);
  });

  it('accepts only minimal Auth lifecycle events and deduplicates delivery', async () => {
    const eventId = crypto.randomUUID();
    const event = {
      eventId,
      eventType: 'user.registered.v1',
      producer: 'auth-service',
      timestamp: new Date().toISOString(),
      data: { userId: '0123456789abcdef01234567' },
    };
    const post = (payload, key = authKey) => fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(key),
      body: JSON.stringify(payload),
    });

    const forged = await post({ ...event, data: { ...event.data, email: 'private@example.test' } });
    assert.equal(forged.status, 400);
    const accepted = await post(event);
    assert.equal(accepted.status, 200);
    const replay = await post(event);
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).duplicate, true);
    assert.equal(await AnalyticsEvent.countDocuments({ eventId }), 1);
    assert.equal(await AnalyticsEvent.countDocuments({ eventId, 'data.email': { $exists: true } }), 0);
  });

  it('validates restart events and counts them once on a day without quiz starts', async () => {
    const timestamp = '2024-01-30T10:05:00.000Z';
    const data = {
      quizId: '507f1f77bcf86cd799439020',
      creatorId: '507f1f77bcf86cd799439021',
      attemptId: '507f1f77bcf86cd799439022',
      isChallenge: false,
      abandonedAt: timestamp,
      reason: 'restart',
      totalQuestions: 2,
    };
    const event = {
      eventId: crypto.randomUUID(),
      eventType: 'quiz.abandoned.v1',
      producer: 'attempt-service',
      timestamp,
      data,
    };
    const post = (overrides = {}) => fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({ ...event, data: { ...data, ...overrides } }),
    });
    for (const malformed of [
      { isChallenge: true },
      { abandonedAt: '2024-01-31T10:05:00.000Z' },
      { answers: [{ text: 'raw answer' }] },
    ]) {
      const response = await post(malformed);
      assert.equal(response.status, 400);
      assert.equal((await response.json()).success, false);
    }
    assert.equal(await AnalyticsEvent.countDocuments({ eventId: event.eventId }), 0);

    const first = await post();
    assert.equal(first.status, 200);
    assert.equal((await first.json()).duplicate, false);
    const replay = await post();
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).duplicate, true);
    const date = timestamp.slice(0, 10);
    const quiz = await DailyQuizMetric.findOne({ date, quizId: data.quizId }).lean();
    assert.equal(quiz.starts, 0);
    assert.equal(quiz.abandonments, 1);
    assert.deepEqual(quiz.questionStats, []);
    assert.equal((await DailyCreatorMetric.findOne({ date, creatorId: data.creatorId })).totalAbandonments, 1);
  });

  it('rolls back a partial projection and applies the retried event once', async (t) => {
    const event = {
      eventId: crypto.randomUUID(),
      eventType: 'quiz.started.v1',
      producer: 'attempt-service',
      timestamp: new Date().toISOString(),
      data: {
        quizId: '507f1f77bcf86cd799439011',
        creatorId: '507f1f77bcf86cd799439012',
        totalQuestions: 2,
      },
    };
    const post = (payload) => fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify(payload),
    });
    const fault = t.mock.method(DailyCreatorMetric, 'findOneAndUpdate', () => {
      throw new Error('Simulated creator projection write failure');
    });
    try {
      const failed = await post(event);
      assert.equal(failed.status, 500);
      assert.equal(await AnalyticsEvent.countDocuments({ eventId: event.eventId }), 0);
      assert.equal(await ProcessedEvent.countDocuments({ eventId: event.eventId }), 0);
      assert.equal(await DailyQuizMetric.countDocuments({ quizId: event.data.quizId }), 0);
    } finally {
      fault.mock.restore();
    }

    const first = await post(event);
    assert.equal(first.status, 200);
    assert.equal((await first.json()).duplicate, false);
    const replay = await post({
      ...event, traceId: 'different-request-trace',
      data: { totalQuestions: 2, creatorId: event.data.creatorId, quizId: event.data.quizId },
    });
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).duplicate, true);
    const conflict = await post({ ...event, data: { ...event.data, totalQuestions: 3 } });
    assert.equal(conflict.status, 409);
    assert.equal((await DailyQuizMetric.findOne({ quizId: event.data.quizId })).starts, 1);
    assert.equal((await DailyCreatorMetric.findOne({ creatorId: event.data.creatorId })).totalStarts, 1);
  });

  it('preserves increments from different concurrent events for the same quiz', async () => {
    const data = {
      quizId: '507f1f77bcf86cd799439011',
      creatorId: '507f1f77bcf86cd799439012',
      totalQuestions: 2,
    };
    const responses = await Promise.all(Array.from({ length: 12 }, () =>
      fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
        method: 'POST',
        headers: headersFor(),
        body: JSON.stringify({
          eventId: crypto.randomUUID(),
          eventType: 'quiz.started.v1',
          producer: 'attempt-service',
          timestamp: new Date().toISOString(),
          data,
        }),
      }),
    ));
    for (const response of responses) assert.equal(response.status, 200, await response.text());
    assert.equal((await DailyQuizMetric.findOne({ quizId: data.quizId })).starts, 12);
    assert.equal((await DailyCreatorMetric.findOne({ creatorId: data.creatorId })).totalStarts, 12);
  });

  it('reports inconsistent legacy ledger rows without modifying them', async () => {
    const missingReceipt = crypto.randomUUID();
    const missingEvent = crypto.randomUUID();
    const differentMetadata = crypto.randomUUID();
    const envelope = {
      eventType: 'quiz.started.v1',
      version: '1.0.0',
      producer: 'attempt-service',
      timestamp: new Date(),
      data: { totalQuestions: 2 },
    };
    await AnalyticsEvent.create([
      { ...envelope, eventId: missingReceipt },
      { ...envelope, eventId: differentMetadata },
    ]);
    await ProcessedEvent.create([
      { eventId: missingEvent, eventType: envelope.eventType, producer: envelope.producer },
      { eventId: differentMetadata, eventType: 'quiz.completed.v1', producer: envelope.producer },
    ]);
    const { db } = mongoose.connection;
    const result = await mongoose.connection.getClient().withSession({ snapshot: true }, session =>
      reconcileAnalyticsLedger(db, session),
    );
    assert.deepEqual(result, {
      eventsWithoutReceipt: 1,
      receiptsWithoutEvent: 1,
      receiptsWithDifferentMetadata: 1,
      legacyReceipts: 2,
    });
    assert.equal(await AnalyticsEvent.countDocuments({}), 2);
    assert.equal(await ProcessedEvent.countDocuments({}), 2);
  });

  it('rebuilds a separate database from verified events and resumes without counting twice', async () => {
    const quizId = '507f1f77bcf86cd799439011';
    const envelope = {
      eventType: 'quiz.started.v1',
      version: '1.0.0',
      producer: 'attempt-service',
      timestamp: new Date().toISOString(),
      data: { quizId, creatorId: '507f1f77bcf86cd799439012', totalQuestions: 2 },
    };
    const verified = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({ ...envelope, eventId: crypto.randomUUID() }),
    });
    assert.equal(verified.status, 200);
    await AnalyticsEvent.create({ ...envelope, eventId: crypto.randomUUID(), quizId });

    const target = 'quizfocus_analytics_replay_' + crypto.randomBytes(8).toString('hex');
    const targetUri = new URL(testMongoUri);
    targetUri.pathname = '/' + target;
    const runReplay = async () => {
      const script = fileURLToPath(new URL('../dist/maintenance/replay-ledger-cli.js', import.meta.url));
      const { stdout } = await promisify(execFile)(process.execPath, [script], {
        env: {
          ...process.env,
          ANALYTICS_REPLAY_SOURCE_URI: testMongoUri,
          ANALYTICS_REPLAY_TARGET_URI: targetUri.href,
        },
      });
      return JSON.parse(stdout.slice(stdout.indexOf('{'), stdout.indexOf('}') + 1));
    };
    assert.deepEqual(await runReplay(), { replayed: 1, duplicates: 0, skippedUnverified: 1 });
    assert.deepEqual(await runReplay(), { replayed: 0, duplicates: 1, skippedUnverified: 1 });
    const replayed = mongoose.connection.getClient().db(target);
    assert.equal(await replayed.collection('analytics_events').countDocuments({}), 1);
    assert.equal((await replayed.collection('daily_quiz_metrics').findOne({ quizId })).starts, 1);
    assert.equal(await AnalyticsEvent.countDocuments({}), 2);
  });

  it('preserves counts and challenge metadata when lifecycle events arrive out of order', async () => {
    const quizId = '507f1f77bcf86cd799439011';
    const creatorId = '507f1f77bcf86cd799439012';
    const userId = '507f1f77bcf86cd799439013';
    const challengeId = '507f1f77bcf86cd799439014';
    const timestamp = new Date().toISOString();
    const post = async (eventType, data, producer = 'attempt-service', key = attemptKey) => {
      const response = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
        method: 'POST',
        headers: headersFor(key),
        body: JSON.stringify({ eventId: crypto.randomUUID(), eventType, producer, timestamp, data }),
      });
      assert.equal(response.status, 200, await response.text());
    };

    await post('quiz.completed.v1', {
      quizId, creatorId, userId, totalQuestions: 1, answers: [{ questionIndex: 1, correct: true }],
    });
    await post('quiz.started.v1', { quizId, creatorId, userId, totalQuestions: 1 });
    const quiz = await DailyQuizMetric.findOne({ quizId });
    assert.equal(quiz.starts, 1);
    assert.equal(quiz.completions, 1);
    assert.equal(quiz.questionStats[0].reachedCount, 1);

    await post('challenge.participated.v1', { challengeId, creatorId, userId });
    await post('challenge.submitted.v1', { challengeId, creatorId, userId, submittedAt: timestamp });
    await post('challenge.created.v1', {
      challengeId, creatorId, title: 'Recovered challenge', deadlineAt: timestamp,
    }, 'challenge-service', challengeKey);
    const challenge = await DailyChallengeMetric.findOne({ challengeId });
    assert.equal(challenge.creatorId, creatorId);
    assert.equal(challenge.title, 'Recovered challenge');
    assert.equal(challenge.totalParticipants, 1);
    assert.equal(challenge.totalSubmissions, 1);
  });

  it('rejects malformed projection data without receipts or counters and accepts a repaired legacy replay', async () => {
    const event = { eventId: crypto.randomUUID(), eventType: 'quiz.attempt.completed.v1', producer: 'attempt-service',
      timestamp: '2024-02-01T10:00:00.000Z', data: {
        quizId: '507f1f77bcf86cd799439041', creatorId: '507f1f77bcf86cd799439042', totalQuestions: 2,
      } };
    const post = data => fetch(`${baseUrl}/api/v1/analytics/events/ingest`, { method: 'POST', headers: headersFor(),
      body: JSON.stringify({ ...event, data: { ...event.data, ...data } }) });
    for (const malformed of [
      { answers: [null] }, { answers: [{ correct: 'false' }] }, { totalQuestions: 'Infinity' },
      { totalQuestions: 100001 }, { answers: [{ timeSpentSeconds: -1 }] }, { title: { private: 'private-fixture-value' } },
    ]) {
      const response = await post(malformed); assert.equal(response.status, 400);
      assert.ok(!JSON.stringify(await response.json()).includes('private-fixture-value'));
      assert.equal(await AnalyticsEvent.countDocuments({ eventId: event.eventId }), 0);
      assert.equal(await ProcessedEvent.countDocuments({ eventId: event.eventId }), 0);
      assert.equal(await DailyQuizMetric.countDocuments({ quizId: event.data.quizId }), 0);
      assert.equal(await DailyCreatorMetric.countDocuments({ creatorId: event.data.creatorId }), 0);
    }
    const repaired = { totalQuestions: '2', score: '1', totalMarks: '2',
      answers: [{ questionIndex: '1', correct: true, timeSpentSeconds: '2' }] };
    assert.equal((await post(repaired)).status, 200);
    const replay = await post(repaired); assert.equal(replay.status, 200); assert.equal((await replay.json()).duplicate, true);
    const metric = await DailyQuizMetric.findOne({ quizId: event.data.quizId });
    assert.equal(metric.completions, 1); assert.equal(metric.totalScore, 1); assert.equal(metric.totalQuestions, 2);
    assert.equal(metric.totalCorrectAnswers, 1); assert.equal(metric.questionStats[0].totalTimeMs, 2000);
    assert.equal((await AnalyticsEvent.findOne({ eventId: event.eventId })).data.answers[0].timeSpentSeconds, '2');
    const largerId = '507f1f77bcf86cd799439043';
    const larger = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, { method: 'POST', headers: headersFor(),
      body: JSON.stringify({ ...event, eventId: crypto.randomUUID(), eventType: 'quiz.started.v1',
        data: { ...event.data, quizId: largerId, totalQuestions: 1001 } }) });
    assert.equal(larger.status, 200);
    assert.equal((await DailyQuizMetric.findOne({ quizId: largerId })).questionStats.length, 1001);
  });

  beforeEach(async () => {
    if (mongoose.connection.readyState === 1) {
      await ProcessedEvent.deleteMany({});
      await AnalyticsEvent.deleteMany({});
      await DailyQuizMetric.deleteMany({});
      await DailyCreatorMetric.deleteMany({});
      await DailyMarketplaceMetric.deleteMany({});
      await DailyAudienceMetric.deleteMany({});
      await DailyChallengeMetric.deleteMany({});
    }
  });

  it('T1-ING-01: Ingests valid authenticated event and returns 200 with duplicate: false', async () => {
    const eventId = crypto.randomUUID();
    const payload = {
      eventId,
      eventType: 'quiz.attempt.started.v1',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      producer: 'attempt-service',
      data: {
        attemptId: crypto.randomUUID(),
        quizId: '507f1f77bcf86cd799439011',
        creatorId: '507f1f77bcf86cd799439012',
        userId: '507f1f77bcf86cd799439013',
        startedAt: new Date().toISOString(),
        totalQuestions: 5,
      },
    };

    const res = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify(payload),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.processed, true);
    assert.equal(body.duplicate, false);
    assert.equal(body.eventId, eventId);

    // Verify ProcessedEvent document
    const processed = await ProcessedEvent.findOne({ eventId });
    assert.ok(processed);

    // Verify AnalyticsEvent document
    const raw = await AnalyticsEvent.findOne({ eventId });
    assert.ok(raw);
    assert.equal(raw.eventType, 'quiz.attempt.started.v1');
  });

  it('T1-ING-02: Repeated submission with duplicate eventId returns 200 with duplicate: true', async () => {
    const eventId = crypto.randomUUID();
    const payload = {
      eventId,
      eventType: 'quiz.started.v1',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      producer: 'attempt-service',
      data: {
        attemptId: crypto.randomUUID(),
        quizId: '507f1f77bcf86cd799439011',
        creatorId: '507f1f77bcf86cd799439012',
        startedAt: new Date().toISOString(),
        totalQuestions: 5,
      },
    };

    // First delivery
    const res1 = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify(payload),
    });
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.duplicate, false);

    // Second delivery (duplicate)
    const res2 = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify(payload),
    });
    assert.equal(res2.status, 200);
    const body2 = await res2.json();
    assert.equal(body2.success, true);
    assert.equal(body2.processed, true);
    assert.equal(body2.duplicate, true);

    // Verify quiz metrics not double counted
    const metrics = await DailyQuizMetric.find({ quizId: '507f1f77bcf86cd799439011' });
    assert.equal(metrics.length, 1);
    assert.equal(metrics[0].starts, 1);
  });

  it('T2-BND-01 to T2-BND-07: Validates envelope boundary requirements', async () => {
    // Missing eventId
    const res1 = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({
        producer: 'attempt-service',
        eventType: 'quiz.started.v1',
        timestamp: new Date().toISOString(),
        data: { quizId: '123' },
      }),
    });
    assert.equal(res1.status, 400);

    // Malformed non-UUID eventId
    const res2 = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({
        producer: 'attempt-service',
        eventId: 'not-a-valid-uuid',
        eventType: 'quiz.started.v1',
        timestamp: new Date().toISOString(),
        data: { quizId: '123' },
      }),
    });
    assert.equal(res2.status, 400);

    // Missing eventType
    const res3 = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({
        producer: 'attempt-service',
        eventId: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        data: { quizId: '123' },
      }),
    });
    assert.equal(res3.status, 400);

    // Missing timestamp
    const res4 = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({
        producer: 'attempt-service',
        eventId: crypto.randomUUID(),
        eventType: 'quiz.started.v1',
        data: { quizId: '123' },
      }),
    });
    assert.equal(res4.status, 400);

    // Malformed non-ISO timestamp
    const res5 = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({
        producer: 'attempt-service',
        eventId: crypto.randomUUID(),
        eventType: 'quiz.started.v1',
        timestamp: 'not-an-iso-date',
        data: { quizId: '123' },
      }),
    });
    assert.equal(res5.status, 400);

    // Timestamp skewed > 24 hours in the future
    const futureTime = new Date(Date.now() + 25 * 3600 * 1000).toISOString();
    const res6 = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({
        producer: 'attempt-service',
        eventId: crypto.randomUUID(),
        eventType: 'quiz.started.v1',
        timestamp: futureTime,
        data: { quizId: '123' },
      }),
    });
    assert.equal(res6.status, 400);

    // Missing data object
    const res7 = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({
        producer: 'attempt-service',
        eventId: crypto.randomUUID(),
        eventType: 'quiz.started.v1',
        timestamp: new Date().toISOString(),
      }),
    });
    assert.equal(res7.status, 400);
  });

  it('T3-CMB-07: Concurrently ingests duplicate event deliveries and safely processes exactly 1', async () => {
    const eventId = crypto.randomUUID();
    const payload = {
      eventId,
      eventType: 'quiz.started.v1',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      producer: 'attempt-service',
      data: {
        attemptId: crypto.randomUUID(),
        quizId: '507f1f77bcf86cd799439011',
        creatorId: '507f1f77bcf86cd799439012',
        startedAt: new Date().toISOString(),
      },
    };

    const requests = Array.from({ length: 20 }, () =>
      fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
        method: 'POST',
        headers: headersFor(),
        body: JSON.stringify(payload),
      }).then((r) => r.json())
    );

    const responses = await Promise.all(requests);
    const processed = responses.filter((r) => r.duplicate === false);
    const duplicates = responses.filter((r) => r.duplicate === true);

    assert.equal(processed.length, 1);
    assert.equal(duplicates.length, 19);
  });

  it('Aggregates marketplace listing purchases and refunds with financial accuracy', async () => {
    const creatorId = '507f1f77bcf86cd799439012';
    const listingId = '507f1f77bcf86cd799439099';

    // Purchase event
    await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(marketplaceKey),
      body: JSON.stringify({
        eventId: crypto.randomUUID(),
        eventType: 'marketplace.listing_purchased.v1',
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        producer: 'marketplace-service',
        data: {
          orderId: crypto.randomUUID(),
          listingId,
          sellerId: creatorId,
          amount: 50.0,
          platformFee: 5.0,
          creatorEarnings: 45.0,
          amountCents: 5000,
          platformFeeCents: 500,
          netEarningsCents: 4500,
          purchasedAt: new Date().toISOString(),
        },
      }),
    });

    const marketMetric = await DailyMarketplaceMetric.findOne({ listingId });
    assert.ok(marketMetric);
    assert.equal(marketMetric.purchases, 1);
    assert.equal(marketMetric.grossRevenueCents, 5000);
    assert.equal(marketMetric.platformFeesCents, 500);
    assert.equal(marketMetric.netEarningsCents, 4500);

    const creatorMetric = await DailyCreatorMetric.findOne({ creatorId });
    assert.ok(creatorMetric);
    assert.equal(creatorMetric.grossRevenueCents, 5000);
    assert.equal(creatorMetric.netEarningsCents, 4500);

    // Refund event
    await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(marketplaceKey),
      body: JSON.stringify({
        eventId: crypto.randomUUID(),
        eventType: 'marketplace.refund_processed.v1',
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        producer: 'marketplace-service',
        data: {
          refundId: crypto.randomUUID(),
          orderId: crypto.randomUUID(),
          listingId,
          sellerId: creatorId,
          amount: 50.0,
          platformFeeRefunded: 5.0,
          creatorDeduction: 45.0,
          refundAmountCents: 5000,
          platformFeeRefundCents: 500,
          netEarningsDeductionCents: 4500,
          refundedAt: new Date().toISOString(),
        },
      }),
    });

    const updatedMarket = await DailyMarketplaceMetric.findOne({ listingId });
    assert.equal(updatedMarket.refunds, 1);
    assert.equal(updatedMarket.grossRevenueCents, 0);
    assert.equal(updatedMarket.netEarningsCents, 0);
  });

  it('T1-QZ-03 & Scenario S1: Question drop-off funnel correctly tracks reach and drop-off without double counting Q1', async () => {
    const quizId = '507f1f77bcf86cd799439077';
    const creatorId = '507f1f77bcf86cd799439012';
    const totalQuestions = 5;

    const student1 = '507f1f77bcf86cd799439081';
    const student2 = '507f1f77bcf86cd799439082';
    const student3 = '507f1f77bcf86cd799439083';

    // 1. All 3 students start the quiz
    for (const userId of [student1, student2, student3]) {
      const res = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
        method: 'POST',
        headers: headersFor(),
        body: JSON.stringify({
          eventId: crypto.randomUUID(),
          eventType: 'quiz.attempt.started.v1',
          version: '1.0.0',
          timestamp: new Date().toISOString(),
          producer: 'attempt-service',
          data: {
            attemptId: crypto.randomUUID(),
            quizId,
            creatorId,
            userId,
            startedAt: new Date().toISOString(),
            totalQuestions,
          },
        }),
      });
      assert.equal(res.status, 200);
    }

    // Intermediate verification: Q1 reach must equal 3, Q2..Q5 reach must be 0
    let metric = await DailyQuizMetric.findOne({ quizId });
    assert.ok(metric);
    assert.equal(metric.starts, 3);
    assert.equal(metric.questionStats[0].reachedCount, 3);
    assert.equal(metric.questionStats[1].reachedCount, 0);

    // 2. Student 1 completes all 5 questions
    const s1Answers = [1, 2, 3, 4, 5].map((idx) => ({
      questionId: `q_${idx}`,
      questionIndex: idx,
      answered: true,
      correct: idx % 2 === 1,
      timeSpentSeconds: 20,
    }));
    await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({
        eventId: crypto.randomUUID(),
        eventType: 'quiz.attempt.completed.v1',
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        producer: 'attempt-service',
        data: {
          attemptId: crypto.randomUUID(),
          quizId,
          creatorId,
          userId: student1,
          startedAt: new Date(Date.now() - 300000).toISOString(),
          completedAt: new Date().toISOString(),
          score: 60,
          maxScore: 100,
          totalQuestions,
          questionsAnswered: 5,
          answers: s1Answers,
        },
      }),
    });

    // 3. Student 2 abandons after answering questions 1 to 3
    const s2Answers = [1, 2, 3].map((idx) => ({
      questionId: `q_${idx}`,
      questionIndex: idx,
      answered: true,
      correct: true,
      timeSpentSeconds: 25,
    }));
    await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({
        eventId: crypto.randomUUID(),
        eventType: 'quiz.attempt.abandoned.v1',
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        producer: 'attempt-service',
        data: {
          attemptId: crypto.randomUUID(),
          quizId,
          creatorId,
          userId: student2,
          abandonedAt: new Date().toISOString(),
          lastQuestionIndex: 3,
          lastQuestionNumber: 3,
          questionsAnswered: 3,
          totalQuestions,
          answers: s2Answers,
        },
      }),
    });

    // 4. Student 3 abandons after answering question 1
    const s3Answers = [
      {
        questionId: 'q_1',
        questionIndex: 1,
        answered: true,
        correct: true,
        timeSpentSeconds: 15,
      },
    ];
    await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: headersFor(),
      body: JSON.stringify({
        eventId: crypto.randomUUID(),
        eventType: 'quiz.attempt.abandoned.v1',
        version: '1.0.0',
        timestamp: new Date().toISOString(),
        producer: 'attempt-service',
        data: {
          attemptId: crypto.randomUUID(),
          quizId,
          creatorId,
          userId: student3,
          abandonedAt: new Date().toISOString(),
          lastQuestionIndex: 1,
          lastQuestionNumber: 1,
          questionsAnswered: 1,
          totalQuestions,
          answers: s3Answers,
        },
      }),
    });

    // 5. Final assertion: verify exact reach counts and drop-off metrics
    metric = await DailyQuizMetric.findOne({ quizId });
    assert.ok(metric);
    assert.equal(metric.starts, 3);
    assert.equal(metric.completions, 1);
    assert.equal(metric.abandonments, 2);

    // Q1 reach must NOT be double-counted to 6; it must equal 3
    assert.equal(metric.questionStats[0].reachedCount, 3);
    assert.equal(metric.questionStats[1].reachedCount, 2);
    assert.equal(metric.questionStats[2].reachedCount, 2);
    assert.equal(metric.questionStats[3].reachedCount, 1);
    assert.equal(metric.questionStats[4].reachedCount, 1);

    // Drop-off count assertions
    // Q1 -> Q2: 3 reached - 2 reached = 1 dropped off (33.33%)
    assert.equal(metric.questionStats[0].dropOffCount, 1);
    // Q2 -> Q3: 2 reached - 2 reached = 0 dropped off (0%)
    assert.equal(metric.questionStats[1].dropOffCount, 0);
    // Q3 -> Q4: 2 reached - 1 reached = 1 dropped off (50%)
    assert.equal(metric.questionStats[2].dropOffCount, 1);
    // Q4 -> Q5: 1 reached - 1 reached = 0 dropped off (0%)
    assert.equal(metric.questionStats[3].dropOffCount, 0);
    // Q5: 0 dropped off
    assert.equal(metric.questionStats[4].dropOffCount, 0);
  });
});
