process.env.NODE_ENV = 'test';
process.env.PORT = '5009';
process.env.CHALLENGE_LIST_DEFAULT_PAGE_SIZE = '10';
process.env.CHALLENGE_LIST_MAX_PAGE_SIZE = '50';
process.env.LEADERBOARD_CACHE_TTL_SECONDS = '30';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/challenge-tests';
process.env.JWT_SECRET = 'challenge-service-test-secret-at-least-32-chars!';
process.env.CLIENT_URL = 'http://localhost:5173';

import { test } from 'node:test';
import assert from 'node:assert/strict';
const { sanitizeQuestionsForContest, validateChallengePublicationInput } = await import('../src/controllers/challenge.controller.js');
import { RankingService } from '../src/services/ranking.service.js';
import { isRecord } from '../src/utils/requestValues.js';

const deadlineAt = new Date(Date.now() + 86400000).toISOString();
const publication = {
  title: 'Competitive fixture',
  durationMinutes: 60,
  deadlineAt,
  questions: [{ text: 'Fixture question', options: ['A', 'B'], correctOption: 0 }],
};

test('competitive challenge 10-question cap validation', () => {
  const elevenQuestions = Array.from({ length: 11 }, (_, i) => ({
    text: `Q${i + 1}`, options: ['A', 'B'], correctOption: 0,
  }));
  const validate = (questions: unknown) => validateChallengePublicationInput({ ...publication, questions });
  assert.equal(validate(elevenQuestions.slice(0, 10)).normalizedList.length, 10);
  assert.equal(validate(elevenQuestions.slice(0, 1)).normalizedList.length, 1);
  assert.throws(() => validate([]), /At least 1 question is required/);
  assert.throws(() => validate(elevenQuestions), /strictly capped at a maximum of 10 questions/);
});

test('challenge deadline and duration validation rules', () => {
  const validateTiming = (input: Record<string, unknown>) => validateChallengePublicationInput({ ...publication, ...input });
  const pastDeadline = new Date(Date.now() - 1000).toISOString();

  // Valid timing
  const valid = validateTiming({ durationMinutes: '60' });
  assert.equal(valid.duration, 60);
  assert.ok(valid.deadlineDate instanceof Date);

  // Invalid duration
  assert.throws(() => validateTiming({ durationMinutes: 0 }), /valid duration/);
  assert.throws(() => validateTiming({ durationMinutes: 181 }), /valid duration/);
  assert.throws(() => validateTiming({ durationMinutes: 45.5 }), /valid duration/);

  // Invalid deadline
  assert.throws(() => validateTiming({ durationMinutes: 30, deadlineAt: null }), /future finalization deadline/);
  assert.throws(() => validateTiming({ durationMinutes: 30, deadlineAt: 'not-a-date' }), /valid timestamp in the future/);
  assert.throws(() => validateTiming({ durationMinutes: 30, deadlineAt: pastDeadline }), /valid timestamp in the future/);
});

test('sanitizeQuestionsForContest withholds answers before deadline and reveals after deadline', () => {
  const rawQuestions = [
    {
      _id: 'q1',
      questionText: 'What is 2+2?',
      correctOption: 1,
      correctOptionIndex: 1,
      correctAnswer: '4',
      explanation: 'Basic arithmetic',
      options: [
        { label: 'A', text: '3', isCorrect: false },
        { label: 'B', text: '4', isCorrect: true },
      ],
    },
  ];

  // 1. Before deadline: answers withheld
  const [before] = sanitizeQuestionsForContest(rawQuestions, false);
  assert.ok(before);
  assert.equal(before.questionText, 'What is 2+2?');
  assert.equal(before.correctOption, undefined);
  assert.equal(before.correctOptionIndex, undefined);
  assert.equal(before.correctAnswer, undefined);
  assert.equal(before.explanation, undefined);
  assert.deepEqual(before.options, [{ label: 'A', text: '3' }, { label: 'B', text: '4' }]);

  // 2. After deadline: answers and explanations revealed
  const [after] = sanitizeQuestionsForContest(rawQuestions, true);
  assert.ok(after);
  assert.equal(after.correctOption, 1);
  assert.equal(after.correctAnswer, '4');
  assert.equal(after.explanation, 'Basic arithmetic');
  assert.ok(Array.isArray(after.options));
  const option: unknown = after.options[1];
  assert.ok(isRecord(option));
  assert.equal(option.isCorrect, true);
});

test('RankingService calculates deterministic competitive rankings with tie-breaking', () => {
  const attempts = [
    { id: 'att-1', userId: { _id: 'u1', name: 'Alice', username: 'alice' }, score: 80, totalTimeMs: 120000, isPractice: false },
    { id: 'att-2', userId: { _id: 'u2', name: 'Bob', username: 'bob' }, score: 100, totalTimeMs: 90000, isPractice: false },
    { id: 'att-3', userId: { _id: 'u3', name: 'Charlie', username: 'charlie' }, score: 80, totalTimeMs: 110000, isPractice: false }, // faster than Alice
    { id: 'att-4', userId: { _id: 'u4', name: 'David', username: 'david' }, score: 80, totalTimeMs: 110000, isPractice: false }, // exact tie with Charlie
    { id: 'att-5', userId: { _id: 'u5', name: 'Creator Practice', username: 'creator' }, score: 100, totalTimeMs: 50000, isPractice: true }, // should be excluded
  ];

  const rankings = RankingService.calculateRankings(attempts);

  // 1. Creator practice attempts excluded
  assert.equal(rankings.length, 4);
  assert.equal(rankings.some((r) => r.attemptId === 'att-5'), false);

  // 2. Rank 1: Bob (100 pts)
  assert.equal(rankings[0]?.attemptId, 'att-2');
  assert.equal(rankings[0]?.rank, 1);
  assert.equal(rankings[0]?.score, 100);

  // 3. Rank 2: Charlie and David (80 pts, 110000 ms) - identical score and time share rank 2
  assert.equal(rankings[1]?.score, 80);
  assert.equal(rankings[1]?.rank, 2);
  assert.equal(rankings[2]?.score, 80);
  assert.equal(rankings[2]?.rank, 2);

  // 4. Rank 4: Alice (80 pts, 120000 ms) - competition rank jumps to 4
  assert.equal(rankings[3]?.attemptId, 'att-1');
  assert.equal(rankings[3]?.rank, 4);
  assert.equal(rankings[3]?.score, 80);
});
