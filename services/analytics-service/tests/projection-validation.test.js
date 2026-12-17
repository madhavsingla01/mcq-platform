import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { IngestionEnvelopeSchema } from '../dist/validators/events.validator.js';
import { QuizCompletedProjectionSchema, projectionSchemaForEvent } from '../dist/validators/projection-input.validator.js';

const identity = { quizId: '507f1f77bcf86cd799439011', creatorId: '507f1f77bcf86cd799439012' };
const envelope = (data, eventType = 'quiz.completed.v1') => ({ eventId: randomUUID(), eventType,
  timestamp: '2024-02-01T10:00:00.000Z', producer: 'attempt-service', data });

test('projection validation retains canonical and legacy receipt payloads without changing fingerprint inputs', () => {
  const data = { ...identity, totalQuestions: '2', score: '-1', totalMarks: '2', extra: { schema: 'legacy' },
    answers: [{ questionIndex: '1', correct: true, timeSpentSeconds: '2.5' }] };
  const parsed = IngestionEnvelopeSchema.parse(envelope(data, 'quiz.attempt.completed.v1'));
  assert.deepEqual(parsed.data, data);
  const projection = QuizCompletedProjectionSchema.parse(data);
  assert.equal(projection.totalQuestions, 2); assert.equal(projection.score, -1);
  assert.equal(projection.answers[0].timeSpentSeconds, 2.5);
  assert.equal(IngestionEnvelopeSchema.safeParse(envelope({ ...identity, totalQuestions: 0, answers: null })).success, true);
  assert.equal(IngestionEnvelopeSchema.safeParse(envelope({ ...identity, totalQuestions: 1001 })).success, true);
});

test('malformed nested answers, numeric coercion traps and unbounded projection loops are rejected', () => {
  for (const bad of [
    { answers: [null] }, { answers: [false] }, { answers: 'raw' }, { answers: Array(100001).fill({}) },
    { answers: [{ questionIndex: -1 }] }, { answers: [{ correct: 'false' }] },
    { answers: [{ timeSpentSeconds: -1 }] }, { answers: [{ timeSpentSeconds: Number.MAX_VALUE }] },
    { totalQuestions: 'Infinity' }, { totalQuestions: 100001 }, { totalQuestions: 1.5 },
    { totalQuestions: {} }, { totalQuestions: [] }, { score: true }, { score: Infinity },
    { totalMarks: Number.MAX_VALUE }, { title: { private: 'not a title' } },
  ]) {
    const parsed = IngestionEnvelopeSchema.safeParse(envelope({ ...identity, ...bad }));
    assert.equal(parsed.success, false, JSON.stringify(bad));
    assert.ok(parsed.error.issues.every(issue => issue.path[0] === 'data'));
  }
});

test('challenge dates and percentages are validated before projection', () => {
  const data = { challengeId: identity.quizId, creatorId: identity.creatorId };
  for (const bad of [{ submittedAt: 'invalid date' }, { submittedAt: {} }, { percentage: 101 }, { totalTimeMs: -1 }]) {
    assert.equal(IngestionEnvelopeSchema.safeParse(envelope({ ...data, ...bad }, 'challenge.submitted.v1')).success, false);
  }
  assert.equal(IngestionEnvelopeSchema.safeParse(envelope({ ...data, deadlineAt: 'invalid date' }, 'challenge.created.v1')).success, false);
  assert.equal(IngestionEnvelopeSchema.safeParse(envelope({ ...data, submittedAt: '2024-02-01T10:00:00Z', percentage: '50' }, 'challenge.submitted.v1')).success, true);
});

test('marketplace numeric strings remain supported while malformed price fields are rejected', () => {
  const data = { listingId: identity.quizId, sellerId: identity.creatorId, amount: '50', platformFeeCents: '500' };
  for (const eventType of ['marketplace.listing_purchased.v1', 'marketplace.purchase.completed.v1']) {
    assert.equal(IngestionEnvelopeSchema.safeParse(envelope(data, eventType)).success, true);
    assert.equal(IngestionEnvelopeSchema.safeParse(envelope({ ...data, amount: {} }, eventType)).success, false);
  }
  assert.equal(IngestionEnvelopeSchema.safeParse(envelope({ ...data, creatorDeduction: false }, 'marketplace.refund.processed.v1')).success, false);
});

test('unprojected event families and inherited object names do not resolve a projection schema', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'quiz.discovery.opened.v1']) assert.equal(projectionSchemaForEvent(name), undefined);
  const account = envelope({ userId: identity.creatorId }, 'user.registered.v1');
  account.producer = 'auth-service'; assert.equal(IngestionEnvelopeSchema.safeParse(account).success, true);
});
