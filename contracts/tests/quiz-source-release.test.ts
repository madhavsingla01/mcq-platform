import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuizSourcePayload, QuizSourceReleaseRequest, QuizSourceReleaseManifest } from '../v1/quiz-source-release.js';

test('quiz release contracts distinguish private payloads from safe manifests and reject malformed identities/counts', () => {
  const id = '111111111111111111111111', updatedAt = '2026-11-24T00:00:00.000Z';
  const question = { sourceQuestionId: id, questionNumber: 1, orderIndex: 0, questionText: 'A prompt', questionType: 'multiple_choice',
    options: [{ optionId: 'option-a', label: 'A', text: 'Secret answer', isCorrect: true, accessibilityMedia: [] }],
    correctAnswer: 'A', explanation: 'An explanation', difficulty: 'All Levels', category: 'General', marks: 1, negativeMarks: 0,
    accessibilityMedia: [], settings: {} };
  const payload = { schemaVersion: 1, quizId: id, ownerId: id, sourceUpdatedAt: updatedAt, title: 'Source quiz', description: '',
    category: 'General', difficulty: 'All Levels', contentKind: 'quiz', builderMode: 'exam', quickModeEnabled: true,
    settings: {}, questionCount: 1, totalMarks: 1, questions: [question] };
  assert.equal(QuizSourcePayload.safeParse(payload).success, true);
  for (const bad of [{ ...payload, questionCount: 2 }, { ...payload, questions: [question, question], questionCount: 2 },
    { ...payload, visibility: 'public' }, { ...payload, totalMarks: Infinity }]) assert.equal(QuizSourcePayload.safeParse(bad).success, false);
  const manifest = { schemaVersion: 1, id, quizId: id, ownerId: id, hash: 'a'.repeat(64), sourceUpdatedAt: updatedAt,
    createdAt: updatedAt, questionCount: 1, mediaBinding: 'live_media_references' };
  assert.equal(QuizSourceReleaseManifest.safeParse(manifest).success, true);
  assert.equal(QuizSourceReleaseManifest.safeParse({ ...manifest, questions: [question] }).success, false);
  assert.equal(QuizSourceReleaseManifest.safeParse({ ...manifest, mediaBinding: 'immutable_bytes' }).success, false);
  assert.equal(QuizSourceReleaseRequest.safeParse({ schemaVersion: 1, expectedUpdatedAt: updatedAt }).success, true);
  assert.equal(QuizSourceReleaseRequest.safeParse({ schemaVersion: 1, expectedUpdatedAt: updatedAt, ownerId: id }).success, false);
});
