import { describe, expect, it } from '@jest/globals';
import mongoose from 'mongoose';
import Attempt from '../src/models/Attempt.model.js';
import { buildAttemptAnalytics, buildQuizAnalytics, mergeAttemptTrackingPayload } from '../src/services/quiz/attemptTracking.service.js';

describe('Attempt Tracking Service - Scoring and Analytics', () => {
  it('should correctly build attempt analytics', () => {
    const attempt = {
      totalTimeMs: 45000,
      answers: [
        {
          questionId: 'q1',
          selectedAnswer: 'A',
          isCorrect: true,
          timeTakenMs: 15000,
        },
        {
          questionId: 'q2',
          selectedAnswer: 'B',
          isCorrect: false,
          timeTakenMs: 30000,
        },
        {
          questionId: 'q3',
          selectedAnswer: null,
          isCorrect: false,
          timeTakenMs: 0,
        }
      ]
    };

    const questions = [
      { _id: 'q1', questionNumber: 1, correctAnswer: 'A' },
      { _id: 'q2', questionNumber: 2, correctAnswer: 'C' },
      { _id: 'q3', questionNumber: 3, correctAnswer: 'D' }
    ];

    const analytics = buildAttemptAnalytics({ attempt, questions });

    expect(analytics.answeredCount).toBe(2);
    expect(analytics.correctCount).toBe(1);
    expect(analytics.wrongCount).toBe(1);
    expect(analytics.skippedCount).toBe(1);
    expect(analytics.averageTimePerQuestionMs).toBe(15000); // 45000 / 3
    expect(analytics.timeSpentCorrectMs).toBe(15000);
    expect(analytics.timeSpentWrongMs).toBe(30000);
  });

  it('scores and persists reordered checkbox choices from a stored question snapshot', () => {
    const questionId = new mongoose.Types.ObjectId();
    const attempt = new Attempt({ quizId: new mongoose.Types.ObjectId(), totalQuestions: 1 });
    const selectedAt = new Date().toISOString();
    mergeAttemptTrackingPayload({
      attempt,
      questions: [{
        _id: questionId,
        questionNumber: 1,
        questionType: 'checkboxes',
        marks: 2,
        correctAnswer: ['A', 'B'],
        options: [{ label: 'B' }, { label: 'C' }, { label: 'A' }],
      }],
      payload: {
        questionStates: [{
          questionId: questionId.toHexString(), selectedAnswer: 'B,A', visitedAt: selectedAt, submittedAt: selectedAt,
        }],
      },
      finalizing: true,
    });

    expect(attempt.status).toBe('completed');
    expect(attempt.score).toBe(2);
    const [answer] = attempt.answers;
    expect(answer?.selectedAnswer).toBe('A,B');
    expect(answer?.isLocked).toBe(true);
    expect(answer?.visitTimestamps?.[0]).toEqual(new Date(selectedAt));
    expect(answer?.submissionTimestamps?.[0]).toEqual(new Date(selectedAt));
  });

  it('counts written answers that share names with object properties', () => {
    const result = buildQuizAnalytics({
      questions: [{ _id: 'q1', questionNumber: 1 }],
      attempts: [{
        status: 'completed',
        answers: [{ questionId: 'q1', selectedAnswer: 'constructor', isCorrect: false }],
      }],
    });

    expect(result.wrongAnswerFrequency.q1).toEqual({ constructor: 1 });
  });
});
