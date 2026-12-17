import type { QuizId } from '../../domain/repositories/IQuizRepository.js';
import type { AttemptFields } from '../../models/Attempt.model.js';

type QuizAnalyticsAnswer = Pick<NonNullable<AttemptFields['answers']>[number],
  'questionId' | 'selectedAnswer' | 'isCorrect' | 'timeTaken' | 'timeTakenMs'>;
type StoredMetrics = NonNullable<AttemptFields['analytics']>;
type QuizAnalyticsAttempt = Partial<Pick<AttemptFields,
  'status' | 'score' | 'percentage' | 'totalQuestions' | 'totalTime' | 'totalTimeMs' | 'isQuickMode'>> & {
    answers?: readonly QuizAnalyticsAnswer[];
    analytics?: Partial<StoredMetrics> | null;
  };
interface QuizAnalyticsQuestion {
  _id: QuizId;
  questionNumber: number;
  questionText?: string | undefined;
}

const MAX_TRACKABLE_MS = 1000 * 60 * 60 * 24 * 14;

function roundNumber(value: number, digits = 1) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clampMs(value: number) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.round(value), MAX_TRACKABLE_MS);
}

const getQuestionTimeMs = (answer: QuizAnalyticsAnswer) => {
  if (answer.timeTakenMs != null && Number.isFinite(Number(answer.timeTakenMs))) return clampMs(Number(answer.timeTakenMs));
  return clampMs((answer.timeTaken || 0) * 1000);
};

function getAttemptTimeMs(attempt: QuizAnalyticsAttempt) {
  return clampMs(attempt.totalTimeMs || (attempt.totalTime || 0) * 1000);
}

const classifySpeedBand = (averageAnsweredQuestionMs: number) => {
  if (!averageAnsweredQuestionMs) {
    return 'unclassified';
  }

  if (averageAnsweredQuestionMs <= 7_000) {
    return 'instant';
  }

  if (averageAnsweredQuestionMs <= 15_000) {
    return 'fast';
  }

  if (averageAnsweredQuestionMs <= 30_000) {
    return 'steady';
  }

  return 'deliberate';
};

function deriveAttemptMetrics(attempt: QuizAnalyticsAttempt, questionCount: number) {
  const answers = (attempt.answers || []).filter(answer => Boolean(answer.selectedAnswer));
  const correct = answers.filter(answer => answer.isCorrect);
  const wrong = answers.filter(answer => !answer.isCorrect);
  const totalQuestions = questionCount || attempt.totalQuestions || 0;
  const totalTimeMs = getAttemptTimeMs(attempt);
  const averageTimePerQuestionMs = totalQuestions > 0 ? totalTimeMs / totalQuestions : 0;
  const averageTime = (items: readonly QuizAnalyticsAnswer[]) => items.length
    ? items.reduce((sum, answer) => sum + getQuestionTimeMs(answer), 0) / items.length
    : 0;
  const averageAnsweredQuestionMs = averageTime(answers);
  const completionRate = totalQuestions > 0 ? answers.length / totalQuestions * 100 : 0;
  const accuracyOnAnswered = answers.length ? correct.length / answers.length * 100 : 0;
  const accuracyScore = totalQuestions > 0 ? correct.length / totalQuestions * 100 : 0;
  const paceScore = Math.max(0, Math.min(100, 100 - (averageTimePerQuestionMs - 30_000) / 30_000 * 40));

  return {
    answeredCount: answers.length,
    correctCount: correct.length,
    wrongCount: wrong.length,
    responseSpeed: {
      averageAnsweredQuestionMs: Math.round(averageAnsweredQuestionMs),
      averageCorrectAnswerMs: Math.round(averageTime(correct)),
      averageWrongAnswerMs: Math.round(averageTime(wrong)),
      speedBand: classifySpeedBand(averageAnsweredQuestionMs),
    },
    completionEfficiency: {
      completionRate: roundNumber(completionRate),
      accuracyOnAnswered: roundNumber(accuracyOnAnswered),
      efficiencyScore: roundNumber(accuracyScore * 0.7 + paceScore * 0.3),
    },
  };
}

export const buildQuizAnalytics = ({ questions, attempts }: {
  questions: readonly QuizAnalyticsQuestion[];
  attempts: readonly QuizAnalyticsAttempt[];
}) => {
  const completedAttempts = attempts.filter((attempt) => attempt.status === 'completed');

  if (!completedAttempts.length) {
    return {
      totalAttempts: 0,
      avgScore: 0,
      highestScore: 0,
      lowestScore: 0,
      passRate: 0,
      averageCompletionTimeMs: 0,
      averageQuestionTimeMs: 0,
      averageTimePerQuestionMs: 0,
      fastestSolvedQuestion: null,
      slowestSolvedQuestion: null,
      questionWiseAccuracy: [],
      mostSkippedQuestions: [],
      skippedQuestions: [],
      mostIncorrectlyAnsweredQuestions: [],
      wrongAnswerFrequency: {},
      responseSpeed: {
        averageQuizTimeMs: 0,
        averageAnsweredQuestionMs: 0,
        averageCorrectAnswerMs: 0,
        averageWrongAnswerMs: 0,
        averageAnswersPerMinute: 0,
        averageCorrectAnswersPerMinute: 0,
        dominantSpeedBand: 'unclassified',
      },
      completionEfficiency: {
        averageCompletionRate: 0,
        averageAccuracyOnAnswered: 0,
        averageEfficiencyScore: 0,
        quickModeUsageRate: 0,
      },
    };
  }

  const questionStats = new Map(
    questions.map((question) => [
      String(question._id),
      {
        questionId: question._id,
        questionNumber: question.questionNumber,
        questionText: question.questionText,
        attemptsSeen: 0,
        answeredCount: 0,
        correctCount: 0,
        wrongCount: 0,
        skippedCount: 0,
        totalTimeMs: 0,
        correctTimeMs: 0,
        wrongTimeMs: 0,
        wrongAnswerFrequency: new Map<string, number>(),
      },
    ])
  );

  let scoreTotal = 0;
  let passCount = 0;
  let highestScore = 0;
  let lowestScore = Number.POSITIVE_INFINITY;
  let totalQuizTimeMs = 0;
  let totalAnsweredQuestionMs = 0;
  let totalCorrectQuestionMs = 0;
  let totalWrongQuestionMs = 0;
  let totalAnsweredCount = 0;
  let totalCorrectCount = 0;
  let totalWrongCount = 0;
  let completionRateSum = 0;
  let accuracyOnAnsweredSum = 0;
  let efficiencyScoreSum = 0;
  let quickModeCount = 0;
  const speedBandCounts = new Map<string, number>();

  completedAttempts.forEach((attempt) => {
    const analytics = attempt.analytics?.responseSpeed && attempt.analytics.completionEfficiency
      ? attempt.analytics
      : deriveAttemptMetrics(attempt, questions.length);

    scoreTotal += attempt.score || 0;
    highestScore = Math.max(highestScore, attempt.score || 0);
    lowestScore = Math.min(lowestScore, attempt.score || 0);
    totalQuizTimeMs += getAttemptTimeMs(attempt);
    totalAnsweredQuestionMs += (analytics.responseSpeed?.averageAnsweredQuestionMs ?? 0) * (analytics.answeredCount ?? 0);
    totalCorrectQuestionMs += (analytics.responseSpeed?.averageCorrectAnswerMs ?? 0) * (analytics.correctCount ?? 0);
    totalWrongQuestionMs += (analytics.responseSpeed?.averageWrongAnswerMs ?? 0) * (analytics.wrongCount ?? 0);
    totalAnsweredCount += analytics.answeredCount ?? 0;
    totalCorrectCount += analytics.correctCount ?? 0;
    totalWrongCount += analytics.wrongCount ?? 0;
    completionRateSum += analytics.completionEfficiency?.completionRate ?? 0;
    accuracyOnAnsweredSum += analytics.completionEfficiency?.accuracyOnAnswered ?? 0;
    efficiencyScoreSum += analytics.completionEfficiency?.efficiencyScore ?? 0;
    quickModeCount += attempt.isQuickMode ? 1 : 0;
    passCount += (attempt.percentage || 0) >= 50 ? 1 : 0;

    const speedBand = analytics.responseSpeed?.speedBand || 'unclassified';
    speedBandCounts.set(speedBand, (speedBandCounts.get(speedBand) || 0) + 1);

    (attempt.answers || []).forEach((answer) => {
      const questionId = String(answer.questionId);
      const stats = questionStats.get(questionId);

      if (!stats) {
        return;
      }

      const timeTakenMs = getQuestionTimeMs(answer);

      stats.attemptsSeen += 1;
      stats.totalTimeMs += timeTakenMs;

      if (!answer.selectedAnswer) {
        stats.skippedCount += 1;
        return;
      }

      stats.answeredCount += 1;

      if (answer.isCorrect) {
        stats.correctCount += 1;
        stats.correctTimeMs += timeTakenMs;
      } else {
        stats.wrongCount += 1;
        stats.wrongTimeMs += timeTakenMs;
        stats.wrongAnswerFrequency.set(answer.selectedAnswer, (stats.wrongAnswerFrequency.get(answer.selectedAnswer) || 0) + 1);
      }
    });
  });

  const questionWiseAccuracy = Array.from(questionStats.values()).map((stats) => {
    const attemptBase = Math.max(stats.attemptsSeen, 1);
    const answeredBase = Math.max(stats.answeredCount, 1);

    return {
      questionId: stats.questionId,
      questionNumber: stats.questionNumber,
      questionText: stats.questionText,
      averageTimeMs: stats.attemptsSeen > 0 ? Math.round(stats.totalTimeMs / stats.attemptsSeen) : 0,
      accuracyPercentage: stats.attemptsSeen > 0 ? roundNumber((stats.correctCount / attemptBase) * 100, 1) : 0,
      answerRatePercentage: stats.attemptsSeen > 0 ? roundNumber((stats.answeredCount / attemptBase) * 100, 1) : 0,
      averageCorrectTimeMs: stats.correctCount > 0 ? Math.round(stats.correctTimeMs / stats.correctCount) : 0,
      averageWrongTimeMs: stats.wrongCount > 0 ? Math.round(stats.wrongTimeMs / stats.wrongCount) : 0,
      correctCount: stats.correctCount,
      wrongCount: stats.wrongCount,
      skippedCount: stats.skippedCount,
      attemptsSeen: stats.attemptsSeen,
      answeredCount: stats.answeredCount,
      accuracyOnAnswered: stats.answeredCount > 0 ? roundNumber((stats.correctCount / answeredBase) * 100, 1) : 0,
      wrongAnswerFrequency: Object.fromEntries(stats.wrongAnswerFrequency),
    };
  });

  const solvedQuestions = questionWiseAccuracy.filter((question) => question.correctCount > 0);
  const fastestSolvedQuestion = solvedQuestions.length
    ? solvedQuestions.toSorted((left, right) => left.averageCorrectTimeMs - right.averageCorrectTimeMs)[0]
    : null;
  const slowestSolvedQuestion = solvedQuestions.length
    ? solvedQuestions.toSorted((left, right) => right.averageCorrectTimeMs - left.averageCorrectTimeMs)[0]
    : null;

  const dominantSpeedBand = [...speedBandCounts.entries()]
    .sort((left, right) => right[1] - left[1])[0]?.[0] || 'unclassified';

  return {
    totalAttempts: completedAttempts.length,
    avgScore: roundNumber(scoreTotal / completedAttempts.length, 1),
    highestScore,
    lowestScore: Number.isFinite(lowestScore) ? lowestScore : 0,
    passRate: Math.round((passCount / completedAttempts.length) * 100),
    averageCompletionTimeMs: Math.round(totalQuizTimeMs / completedAttempts.length),
    averageQuestionTimeMs: questions.length > 0
      ? Math.round((totalQuizTimeMs / completedAttempts.length) / questions.length)
      : 0,
    averageTimePerQuestionMs: questions.length > 0
      ? Math.round((totalQuizTimeMs / completedAttempts.length) / questions.length)
      : 0,
    fastestSolvedQuestion,
    slowestSolvedQuestion,
    questionWiseAccuracy,
    mostSkippedQuestions: questionWiseAccuracy
      .toSorted((left, right) => right.skippedCount - left.skippedCount)
      .slice(0, 5),
    skippedQuestions: questionWiseAccuracy
      .toSorted((left, right) => right.skippedCount - left.skippedCount),
    mostIncorrectlyAnsweredQuestions: questionWiseAccuracy
      .toSorted((left, right) => right.wrongCount - left.wrongCount)
      .slice(0, 5),
    wrongAnswerFrequency: Object.fromEntries(questionWiseAccuracy.map(question =>
      [String(question.questionId), question.wrongAnswerFrequency])),
    responseSpeed: {
      averageQuizTimeMs: Math.round(totalQuizTimeMs / completedAttempts.length),
      averageAnsweredQuestionMs: totalAnsweredCount > 0 ? Math.round(totalAnsweredQuestionMs / totalAnsweredCount) : 0,
      averageCorrectAnswerMs: totalCorrectCount > 0 ? Math.round(totalCorrectQuestionMs / totalCorrectCount) : 0,
      averageWrongAnswerMs: totalWrongCount > 0 ? Math.round(totalWrongQuestionMs / totalWrongCount) : 0,
      averageAnswersPerMinute: roundNumber(
        completedAttempts.reduce((sum, attempt) => sum + (attempt.analytics?.responseSpeed?.answersPerMinute || 0), 0) /
        completedAttempts.length,
        2
      ),
      averageCorrectAnswersPerMinute: roundNumber(
        completedAttempts.reduce((sum, attempt) => sum + (attempt.analytics?.responseSpeed?.correctAnswersPerMinute || 0), 0) /
        completedAttempts.length,
        2
      ),
      dominantSpeedBand,
    },
    completionEfficiency: {
      averageCompletionRate: roundNumber(completionRateSum / completedAttempts.length, 1),
      averageAccuracyOnAnswered: roundNumber(accuracyOnAnsweredSum / completedAttempts.length, 1),
      averageEfficiencyScore: roundNumber(efficiencyScoreSum / completedAttempts.length, 1),
      quickModeUsageRate: roundNumber((quickModeCount / completedAttempts.length) * 100, 1),
    },
  };
};
