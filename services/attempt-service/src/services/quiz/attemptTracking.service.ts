import mongoose from 'mongoose';
import type { HydratedDocument, Types } from 'mongoose';
import type { Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { AppError } from '../../middleware/error.middleware.js';
import type { AttemptFields } from '../../models/Attempt.model.js';
import { logger } from '../../utils/logger.js';
import { isRecord, scalarNumber } from '../../utils/requestValues.js';
import { QuestionEvaluationRegistry } from './scoring/QuestionEvaluationRegistry.js';
import type { EvaluationInput } from './scoring/BaseQuestionEvaluator.js';
import { getRequestSessionId } from '../../utils/attemptSession.js';

export { getRequestSessionId };

type Id = string | Types.ObjectId;
type AttemptDocument = HydratedDocument<AttemptFields>;
type AttemptAnswer = AttemptFields['answers'][number];
type TrackingRequest = Request<ParamsDictionary, unknown, unknown>;
type AttemptOwnership = Pick<AttemptFields, 'userId' | 'sessionId'>;
type ScoringQuestion = NonNullable<EvaluationInput['question']>;
type ScoringOption = NonNullable<ScoringQuestion['options']>[number];
interface TrackingQuestion extends ScoringQuestion {
  _id: Id;
  questionNumber?: number;
  questionText?: string;
}
interface TrackingFlag {
  code: string;
  message: string;
  createdAt: Date;
}
interface AnswerChange {
  questionId: Id;
  previousAnswer: string | null;
  newAnswer: string | null;
  changedAt: Date;
  stateVersion: number | null;
  metadata: { source: 'sync' | 'submit'; questionNumber?: number };
}
type ReadAnswer = { questionId: Id } &
  Partial<Pick<AttemptAnswer, 'selectedAnswer' | 'isCorrect' | 'timeTaken' | 'timeTakenMs'>>;
interface AnalyticsAttempt extends Partial<Pick<AttemptFields, 'totalTimeMs' | 'totalTime' | 'totalQuestions'>> {
  answers?: readonly ReadAnswer[];
}
type QuizAnalyticsAttempt = AnalyticsAttempt & Partial<Pick<AttemptFields,
  'status' | 'score' | 'isQuickMode' | 'percentage' | 'analytics'>>;

const MAX_ALLOWED_AHEAD_MS = 30_000;
const MAX_ALLOWED_TIME_REGRESSION_MS = 1_500;
const MAX_QUESTION_TIME_OVERFLOW_MS = 20_000;
const MAX_STORED_FLAGS = 60;
const MAX_TRACKABLE_MS = 1000 * 60 * 60 * 24 * 14;

const readId = (value: unknown): Id | undefined =>
  (typeof value === 'string' && value.length > 0) || value instanceof mongoose.Types.ObjectId ? value : undefined;

export const toObjectIdString = (value: unknown): string => String(readId(value) ?? '');

function readStrings(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every(item => typeof item === 'string') ? value : undefined;
}

function readScoringOption(value: unknown): ScoringOption {
  const input = isRecord(value) ? value : {};
  const id = readId(input._id);
  return {
    ...(id === undefined ? {} : { _id: id }),
    ...(typeof input.label === 'string' ? { label: input.label } : {}),
    ...(typeof input.key === 'string' ? { key: input.key } : {}),
    ...(typeof input.isCorrect === 'boolean' ? { isCorrect: input.isCorrect } : {}),
  };
}

/** Snapshots use Mixed storage. Validate the data used for scoring at the read boundary. */
function readTrackingQuestions(questions: readonly unknown[]): TrackingQuestion[] {
  return questions.map(question => {
    const data = isRecord(question) ? question : {};
    const id = readId(data._id);
    if (!id) throw new AppError('Attempt question is missing an identifier', 500);
    const correct = data.correctAnswer;
    const correctAnswer = correct === null || typeof correct === 'string' || typeof correct === 'number' ||
      typeof correct === 'boolean' ? correct : readStrings(correct);
    const acceptableAnswers = readStrings(data.acceptableAnswers);
    return {
      _id: id,
      ...(typeof data.questionNumber === 'number' ? { questionNumber: data.questionNumber } : {}),
      ...(typeof data.questionText === 'string' ? { questionText: data.questionText } : {}),
      ...(typeof data.questionType === 'string' ? { questionType: data.questionType } : {}),
      ...(typeof data.type === 'string' ? { type: data.type } : {}),
      ...(typeof data.marks === 'number' || typeof data.marks === 'string' || data.marks === null ? { marks: data.marks } : {}),
      ...(typeof data.negativeMarks === 'number' || typeof data.negativeMarks === 'string' || data.negativeMarks === null
        ? { negativeMarks: data.negativeMarks } : {}),
      ...(correctAnswer === undefined ? {} : { correctAnswer }),
      ...(acceptableAnswers === undefined ? {} : { acceptableAnswers }),
      ...(typeof data.isCaseSensitive === 'boolean' ? { isCaseSensitive: data.isCaseSensitive } : {}),
      ...(Array.isArray(data.options) ? { options: data.options.map(readScoringOption) } : {}),
    };
  });
}

const parseDateValue = (value: unknown) => {
  if (!value) {
    return null;
  }

  const parsed = value instanceof Date ? value : typeof value === 'string' || typeof value === 'number' ? new Date(value) : null;

  if (!parsed || Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed;
};

const roundNumber = (value: number, digits = 1) => {
  if (!Number.isFinite(value)) {
    return 0;
  }

  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const clampMs = (value: unknown) => {
  const normalized = scalarNumber(value);

  if (!Number.isFinite(normalized) || normalized <= 0) {
    return 0;
  }

  return Math.min(Math.round(normalized), MAX_TRACKABLE_MS);
};

const msToSeconds = (value: number) => Math.max(0, Math.round(clampMs(value) / 1000));

const uniqueSortedDates = (values: readonly unknown[]) => {
  const seen = new Set<string>();
  const parsed: Date[] = [];

  values.forEach((value) => {
    const dateValue = parseDateValue(value);

    if (!dateValue) {
      return;
    }

    const iso = dateValue.toISOString();

    if (seen.has(iso)) {
      return;
    }

    seen.add(iso);
    parsed.push(dateValue);
  });

  parsed.sort((left, right) => left.getTime() - right.getTime());

  return parsed;
};

const getEarliestDate = (values: readonly Date[]) => values[0] || null;
const getLatestDate = (values: readonly Date[]) => values[values.length - 1] || null;

const appendFlag = (flags: TrackingFlag[], code: string, message: string) => {
  flags.push({
    code,
    message,
    createdAt: new Date(),
  });
};

const normalizeSelectedAnswer = (selectedAnswer: unknown, question: TrackingQuestion) => {
  if (typeof selectedAnswer !== 'string') {
    return null;
  }

  const trimmed = selectedAnswer.trim();

  if (!trimmed) {
    return null;
  }

  if (question.questionType === 'short_answer') return trimmed.length <= 1000 ? trimmed : null;
  const validOptions = new Set((question.options || []).map((option) => option.label));
  if (question.questionType === 'checkboxes') {
    const labels = trimmed.split(',').map(label => label.trim());
    if (new Set(labels).size !== labels.length || !labels.every(label => validOptions.has(label))) return null;
    return labels.sort().join(',');
  }
  return validOptions.has(trimmed) ? trimmed : null;
};

const pickLatestByTimestamp = (...candidates: unknown[]): Date | null => {
  let latest: Date | null = null;

  candidates.forEach((candidate) => {
    const parsed = parseDateValue(candidate);

    if (!parsed) {
      return;
    }

    if (!latest || parsed.getTime() > latest.getTime()) {
      latest = parsed;
    }
  });

  return latest;
};

const getQuestionTimeMs = (answer?: ReadAnswer) => {
  if (Number.isFinite(Number(answer?.timeTakenMs))) {
    return clampMs(answer?.timeTakenMs);
  }

  return clampMs((answer?.timeTaken || 0) * 1000);
};

const getQuestionMarks = (question: TrackingQuestion) => {
  const marks = Number(question?.marks);
  return Number.isFinite(marks) && marks >= 0 ? marks : 1;
};

const getQuestionNegativeMarks = (question: TrackingQuestion) => {
  const marks = Number(question?.negativeMarks);
  return Number.isFinite(marks) && marks >= 0 ? marks : 0;
};

const getOptionByLabel = (question: TrackingQuestion, label: unknown) => {
  return (question.options || []).find((option) => option.label === label) || null;
};

const ensureAnswerEntry = (attempt: AttemptDocument, question: TrackingQuestion): AttemptAnswer => {
  const questionId = toObjectIdString(question._id);
  let answer = attempt.answers.find((entry) => toObjectIdString(entry.questionId) === questionId);

  if (!answer) {
    answer = attempt.answers.create({
      questionId: question._id,
      selectedAnswer: null,
      selectedOptionId: null,
      correctOptionId: getOptionByLabel(question, question.correctAnswer)?._id || null,
      isCorrect: false,
      marksAwarded: 0,
      isLocked: false,
      lockSource: null,
      timeTaken: 0,
      timeTakenMs: 0,
      visitedAt: null,
      firstVisitedAt: null,
      lastVisitedAt: null,
      visitTimestamps: [],
      submittedAt: null,
      answeredAt: null,
      submissionTimestamps: [],
      lockedAt: null,
      lastClientUpdatedAt: null,
      isSkipped: true,
    });

    attempt.answers.push(answer);
  }

  return answer;
};

const normalizeQuestionStates = (questionStates: unknown = []) => {
  if (!Array.isArray(questionStates)) {
    return [];
  }

  return questionStates
    .map((input: unknown) => {
      const state = isRecord(input) ? input : {};
      const questionId = toObjectIdString(state.questionId);

      if (!questionId) {
        return null;
      }

      const visitTimestamps = uniqueSortedDates([
        state.visitedAt,
        ...(Array.isArray(state.visitTimestamps) ? state.visitTimestamps : []),
      ]);
      const submissionTimestamps = uniqueSortedDates([
        state.submittedAt,
        ...(Array.isArray(state.submissionTimestamps) ? state.submissionTimestamps : []),
      ]);
      const legacySeconds = scalarNumber(state.timeTaken);
      const version = scalarNumber(state.stateVersion);

      return {
        questionId,
        selectedAnswer: typeof state.selectedAnswer === 'string' ? state.selectedAnswer.trim()
          : state.selectedAnswer === null ? null : undefined,
        timeSpentMs: clampMs(
          state.timeSpentMs ??
          state.timeTakenMs ??
          (Number.isFinite(legacySeconds) ? legacySeconds * 1000 : 0)
        ),
        visitTimestamps,
        submissionTimestamps,
        visitedAt: parseDateValue(state.visitedAt),
        submittedAt: parseDateValue(state.submittedAt),
        lockedAt: parseDateValue(state.lockedAt),
        lastClientUpdatedAt: parseDateValue(state.lastClientUpdatedAt),
        isLocked: state.isLocked === true,
        stateVersion: Number.isFinite(version) ? version : null,
      };
    })
    .filter(state => state !== null);
};

type QuestionState = ReturnType<typeof normalizeQuestionStates>[number];

const buildQuestionLookup = (questions: readonly TrackingQuestion[]) => {
  const questionMap = new Map<string, TrackingQuestion>();
  questions.forEach((question) => {
    questionMap.set(toObjectIdString(question._id), question);
  });
  return questionMap;
};

const normalizeQuestionIdList = (questionIds: unknown = []) => {
  if (!Array.isArray(questionIds)) {
    return [];
  }

  return [...new Set(questionIds.map(toObjectIdString).filter(Boolean))];
};

const calculateValidatedTotalTimeMs = ({ attempt, incomingTotalTimeMs, serverElapsedMs, flags }: {
  attempt: AttemptDocument;
  incomingTotalTimeMs: number;
  serverElapsedMs: number;
  flags: TrackingFlag[];
}) => {
  const currentStoredMs = clampMs(attempt.totalTimeMs || (attempt.totalTime || 0) * 1000 || 0);

  if (!Number.isFinite(incomingTotalTimeMs)) {
    return currentStoredMs;
  }

  if (incomingTotalTimeMs + MAX_ALLOWED_TIME_REGRESSION_MS < currentStoredMs) {
    appendFlag(
      flags,
      'time_regression_detected',
      `Incoming elapsed time ${incomingTotalTimeMs}ms is behind stored ${currentStoredMs}ms.`
    );
  }

  const allowedUpperBound = serverElapsedMs + MAX_ALLOWED_AHEAD_MS;

  if (incomingTotalTimeMs > allowedUpperBound) {
    appendFlag(
      flags,
      'time_ahead_of_server',
      `Incoming elapsed time ${incomingTotalTimeMs}ms exceeds server window ${allowedUpperBound}ms.`
    );
  }

  return Math.max(currentStoredMs, Math.min(incomingTotalTimeMs, allowedUpperBound));
};

const mergeAnswerState = ({
  attempt,
  answer,
  question,
  incomingState,
  flags,
  now,
  finalizing,
  answerChanges,
  stateVersion,
}: {
  attempt: AttemptDocument;
  answer: AttemptAnswer;
  question: TrackingQuestion;
  incomingState: QuestionState;
  flags: TrackingFlag[];
  now: Date;
  finalizing: boolean;
  answerChanges: AnswerChange[];
  stateVersion: number | null;
}) => {
  const visitTimestamps = uniqueSortedDates([
    ...(Array.isArray(answer.visitTimestamps) ? answer.visitTimestamps : []),
    ...incomingState.visitTimestamps,
    incomingState.visitedAt,
  ]);

  if (visitTimestamps.length > 0) {
    answer.set('visitTimestamps', visitTimestamps);
    answer.firstVisitedAt = getEarliestDate(visitTimestamps);
    answer.lastVisitedAt = getLatestDate(visitTimestamps);
    answer.visitedAt = answer.firstVisitedAt;
  }

  if (incomingState.timeSpentMs > getQuestionTimeMs(answer)) {
    answer.timeTakenMs = incomingState.timeSpentMs;
    answer.timeTaken = msToSeconds(incomingState.timeSpentMs);
  } else {
    answer.timeTakenMs = getQuestionTimeMs(answer);
    answer.timeTaken = msToSeconds(answer.timeTakenMs);
  }

  const previousSubmittedAt = parseDateValue(answer.submittedAt);
  const submissionTimestamps = uniqueSortedDates([
    ...(Array.isArray(answer.submissionTimestamps) ? answer.submissionTimestamps : []),
    ...incomingState.submissionTimestamps,
    incomingState.submittedAt,
  ]);

  if (submissionTimestamps.length > 0) {
    answer.set('submissionTimestamps', submissionTimestamps);
    answer.submittedAt = getLatestDate(submissionTimestamps);
  }

  const clearWrittenAnswer = question.questionType === 'short_answer' &&
    (incomingState.selectedAnswer === '' || incomingState.selectedAnswer === null) &&
    Boolean(incomingState.submittedAt) && !answer.isLocked;
  if (incomingState.selectedAnswer || clearWrittenAnswer) {
    const normalizedSelectedAnswer = normalizeSelectedAnswer(incomingState.selectedAnswer, question);

    if (!normalizedSelectedAnswer && !clearWrittenAnswer) {
      appendFlag(
        flags,
        'invalid_answer_option',
        `Question ${question.questionNumber} received an invalid answer.`
      );
    } else if (
      answer.isLocked &&
      answer.selectedAnswer &&
      normalizedSelectedAnswer !== answer.selectedAnswer
    ) {
      appendFlag(
        flags,
        'answer_edit_rejected',
        `Attempt tried to change locked answer for question ${question.questionNumber}.`
      );
    } else {
      const incomingSubmittedAt = pickLatestByTimestamp(
        incomingState.submittedAt,
        incomingState.lastClientUpdatedAt,
        getLatestDate(incomingState.submissionTimestamps)
      );

      const shouldReplaceSelection =
        !previousSubmittedAt ||
        !incomingSubmittedAt ||
        incomingSubmittedAt.getTime() >= previousSubmittedAt.getTime();

      if (shouldReplaceSelection) {
        const previousAnswer = answer.selectedAnswer || null;
        answer.selectedAnswer = normalizedSelectedAnswer;

        if (previousAnswer !== normalizedSelectedAnswer) {
          answerChanges.push({
            questionId: question._id,
            previousAnswer,
            newAnswer: normalizedSelectedAnswer,
            changedAt: incomingSubmittedAt || incomingState.submittedAt || now,
            stateVersion: incomingState.stateVersion ?? stateVersion,
            metadata: {
              source: finalizing ? 'submit' : 'sync',
              ...(question.questionNumber === undefined ? {} : { questionNumber: question.questionNumber }),
            },
          });
        }
      }
    }
  }

  const shouldLockAnswer =
    (
      incomingState.isLocked ||
      (attempt.isQuickMode && Boolean(answer.selectedAnswer)) ||
      (attempt.instantFeedback && Boolean(answer.selectedAnswer)) ||
      finalizing
    ) &&
    Boolean(answer.selectedAnswer);

  if (shouldLockAnswer && !answer.isLocked) {
    answer.isLocked = true;
    answer.lockSource = attempt.isQuickMode
      ? 'quick_mode'
      : attempt.instantFeedback && !finalizing
        ? 'instant_feedback'
        : finalizing
          ? 'submit'
          : 'sync';
    answer.lockedAt = pickLatestByTimestamp(
      incomingState.lockedAt,
      answer.submittedAt,
      incomingState.lastClientUpdatedAt,
      now
    );
  }

  answer.isCorrect = Boolean(answer.selectedAnswer) && answer.selectedAnswer === question.correctAnswer;
  answer.set('selectedOptionId', getOptionByLabel(question, answer.selectedAnswer)?._id || null);
  answer.set('correctOptionId', getOptionByLabel(question, question.correctAnswer)?._id || null);
  answer.marksAwarded = answer.isCorrect
    ? getQuestionMarks(question)
    : answer.selectedAnswer
      ? -getQuestionNegativeMarks(question)
      : 0;
  answer.answeredAt = answer.submittedAt || answer.answeredAt || null;
  answer.isSkipped = !answer.selectedAnswer;
  answer.lastClientUpdatedAt = pickLatestByTimestamp(
    answer.lastClientUpdatedAt,
    incomingState.lastClientUpdatedAt,
    incomingState.submittedAt,
    incomingState.visitedAt
  );
};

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

function attemptAnalyticsFor(attempt: AnalyticsAttempt, questions: readonly TrackingQuestion[]) {
  const questionLookup = buildQuestionLookup(questions);
  const answers = (attempt.answers || []).map((answer) => ({
    ...answer,
    timeTakenMs: getQuestionTimeMs(answer),
  }));

  const answeredAnswers = answers.filter((answer) => Boolean(answer.selectedAnswer));
  const correctAnswers = answeredAnswers.filter((answer) => answer.isCorrect);
  const wrongAnswers = answeredAnswers.filter((answer) => !answer.isCorrect);

  const totalQuestions = questions.length || attempt.totalQuestions || 0;
  const totalTimeMs = clampMs(attempt.totalTimeMs || (attempt.totalTime || 0) * 1000 || 0);
  const answeredCount = answeredAnswers.length;
  const correctCount = correctAnswers.length;
  const wrongCount = wrongAnswers.length;
  const skippedCount = Math.max(totalQuestions - answeredCount, 0);
  const timeSpentCorrectMs = correctAnswers.reduce((sum, answer) => sum + answer.timeTakenMs, 0);
  const timeSpentWrongMs = wrongAnswers.reduce((sum, answer) => sum + answer.timeTakenMs, 0);
  const averageTimePerQuestionMs = totalQuestions > 0 ? totalTimeMs / totalQuestions : 0;
  const averageAnsweredQuestionMs = answeredCount > 0
    ? answeredAnswers.reduce((sum, answer) => sum + answer.timeTakenMs, 0) / answeredCount
    : 0;
  const averageCorrectAnswerMs = correctCount > 0 ? timeSpentCorrectMs / correctCount : 0;
  const averageWrongAnswerMs = wrongCount > 0 ? timeSpentWrongMs / wrongCount : 0;
  const totalMinutes = Math.max(totalTimeMs / 60_000, 1 / 60);
  const completionRate = totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0;
  const accuracyOnAnswered = answeredCount > 0 ? (correctCount / answeredCount) * 100 : 0;
  const paceScore = Math.max(
    0,
    Math.min(
      100,
      100 - (((averageTimePerQuestionMs || 0) - 30_000) / 30_000) * 40
    )
  );
  const accuracyScore = totalQuestions > 0 ? (correctCount / totalQuestions) * 100 : 0;
  const efficiencyScore = roundNumber((accuracyScore * 0.7) + (paceScore * 0.3), 1);

  const solvedByTime = correctAnswers
    .filter((answer) => answer.timeTakenMs > 0)
    .sort((left, right) => left.timeTakenMs - right.timeTakenMs);

  const fastestSolved = solvedByTime[0] || null;
  const slowestSolved = solvedByTime[solvedByTime.length - 1] || null;

  return {
    answeredCount,
    correctCount,
    wrongCount,
    skippedCount,
    averageTimePerQuestionMs: Math.round(averageTimePerQuestionMs),
    timeSpentCorrectMs,
    timeSpentWrongMs,
    fastestSolvedQuestionId: fastestSolved ? fastestSolved.questionId : null,
    fastestSolvedTimeMs: fastestSolved ? fastestSolved.timeTakenMs : 0,
    slowestSolvedQuestionId: slowestSolved ? slowestSolved.questionId : null,
    slowestSolvedTimeMs: slowestSolved ? slowestSolved.timeTakenMs : 0,
    responseSpeed: {
      averageAnsweredQuestionMs: Math.round(averageAnsweredQuestionMs),
      averageCorrectAnswerMs: Math.round(averageCorrectAnswerMs),
      averageWrongAnswerMs: Math.round(averageWrongAnswerMs),
      answersPerMinute: roundNumber(answeredCount / totalMinutes, 2),
      correctAnswersPerMinute: roundNumber(correctCount / totalMinutes, 2),
      speedBand: classifySpeedBand(averageAnsweredQuestionMs),
    },
    completionEfficiency: {
      completionRate: roundNumber(completionRate, 1),
      accuracyOnAnswered: roundNumber(accuracyOnAnswered, 1),
      efficiencyScore,
      answeredPerMinute: roundNumber(answeredCount / totalMinutes, 2),
    },
    fastestSolvedQuestion: fastestSolved
      ? {
          questionId: fastestSolved.questionId,
          questionNumber: questionLookup.get(toObjectIdString(fastestSolved.questionId))?.questionNumber || null,
          questionText: questionLookup.get(toObjectIdString(fastestSolved.questionId))?.questionText || '',
          timeMs: fastestSolved.timeTakenMs,
        }
      : null,
    slowestSolvedQuestion: slowestSolved
      ? {
          questionId: slowestSolved.questionId,
          questionNumber: questionLookup.get(toObjectIdString(slowestSolved.questionId))?.questionNumber || null,
          questionText: questionLookup.get(toObjectIdString(slowestSolved.questionId))?.questionText || '',
          timeMs: slowestSolved.timeTakenMs,
        }
      : null,
  };
}

export function buildAttemptAnalytics({ attempt, questions }: { attempt: AnalyticsAttempt; questions: readonly unknown[] }) {
  return attemptAnalyticsFor(attempt, readTrackingQuestions(questions));
}

const applySuspiciousFlags = (attempt: AttemptDocument, flags: TrackingFlag[]) => {
  if (!flags.length) {
    return;
  }

  const existingFlags = Array.isArray(attempt.suspiciousActivity?.flags)
    ? attempt.suspiciousActivity.flags
    : [];
  const mergedFlags = [...existingFlags, ...flags].slice(-MAX_STORED_FLAGS);
  const timeFlagCount = flags.filter((flag) => flag.code.startsWith('time_') || flag.code === 'question_time_exceeds_total').length;
  const editRejectedCount = flags.filter((flag) => flag.code === 'answer_edit_rejected').length;

  attempt.set('suspiciousActivity.timeMismatchCount', (attempt.suspiciousActivity?.timeMismatchCount || 0) + timeFlagCount);
  attempt.set('suspiciousActivity.answerEditRejectedCount', (attempt.suspiciousActivity?.answerEditRejectedCount || 0) + editRejectedCount);
  attempt.set('suspiciousActivity.flags', mergedFlags);

  logger.warn(
    `Suspicious tracking flags recorded for attempt ${attempt._id.toHexString()}:`,
    flags.map((flag) => flag.code).join(', ')
  );
};

export const buildInitialAnswerStates = (questions: readonly unknown[]) => {
  return readTrackingQuestions(questions).map((question) => ({
    questionId: question._id,
    selectedAnswer: null,
    selectedOptionId: null,
    correctOptionId: null,
    isCorrect: false,
    marksAwarded: 0,
    isLocked: false,
    lockSource: null,
    timeTaken: 0,
    timeTakenMs: 0,
    visitedAt: null,
    firstVisitedAt: null,
    lastVisitedAt: null,
    visitTimestamps: [],
    submittedAt: null,
    answeredAt: null,
    submissionTimestamps: [],
    lockedAt: null,
    lastClientUpdatedAt: null,
    isSkipped: true,
  }));
};

export const buildAttemptOwnerFilter = (req: TrackingRequest) => {
  if (req.user?._id) {
    return {
      userId: req.user._id,
    };
  }

  const sessionId = getRequestSessionId(req);

  if (sessionId) {
    return {
      userId: null,
      sessionId,
    };
  }

  return null;
};

export const assertAttemptWriteAccess = (attempt: AttemptOwnership, req: TrackingRequest) => {
  if (attempt.userId) {
    if (!req.user || toObjectIdString(req.user._id) !== toObjectIdString(attempt.userId)) {
      throw new AppError('Not authorized to modify this attempt', 403);
    }

    return;
  }

  const sessionId = getRequestSessionId(req);

  if (!sessionId || sessionId !== attempt.sessionId) {
    throw new AppError('Attempt session mismatch', 403);
  }
};

export const assertAttemptReadAccess = ({ attempt, req, allowUploader = false, quizUploaderId = null }: {
  attempt: AttemptOwnership;
  req: TrackingRequest;
  allowUploader?: boolean;
  quizUploaderId?: Id | null | undefined;
}) => {
  const isOwner = attempt.userId && req.user &&
    toObjectIdString(req.user._id) === toObjectIdString(attempt.userId);
  const isUploader = allowUploader && quizUploaderId && req.user &&
    toObjectIdString(req.user._id) === toObjectIdString(quizUploaderId);

  if (isOwner || isUploader) return;

  if (!attempt.userId) {
    const sessionId = getRequestSessionId(req);
    if (sessionId && sessionId === attempt.sessionId) return;
    throw new AppError('Not authorized to view this attempt', 403);
  }

  throw new AppError('Not authorized to view this attempt', req.user ? 403 : 401);
};

export const mergeAttemptTrackingPayload = ({ attempt, questions: storedQuestions, payload: input, finalizing = false }: {
  attempt: AttemptDocument;
  questions: readonly unknown[];
  payload?: unknown;
  finalizing?: boolean;
}) => {
  const questions = readTrackingQuestions(storedQuestions);
  const payload = isRecord(input) ? input : {};
  const now = new Date();
  const questionLookup = buildQuestionLookup(questions);
  const flags: TrackingFlag[] = [];
  const answerChanges: AnswerChange[] = [];
  const normalizedQuestionStates = normalizeQuestionStates(
    payload.questionStates || payload.answers || []
  );
  const version = scalarNumber(payload.stateVersion);
  const stateVersion = Number.isFinite(version) ? version : null;
  const legacySeconds = scalarNumber(payload.totalTime);
  const serverElapsedMs = Math.max(0, now.getTime() - new Date(attempt.startedAt).getTime());
  const incomingTotalTimeMs = clampMs(
    payload.totalElapsedMs ??
    payload.totalTimeMs ??
    (Number.isFinite(legacySeconds) ? legacySeconds * 1000 : 0)
  );

  questions.forEach((question) => {
    ensureAnswerEntry(attempt, question);
  });

  attempt.totalTimeMs = calculateValidatedTotalTimeMs({
    attempt,
    incomingTotalTimeMs,
    serverElapsedMs,
    flags,
  });
  attempt.totalTime = msToSeconds(attempt.totalTimeMs);
  attempt.lastClientSyncAt = parseDateValue(payload.clientTimestamp) || now;
  attempt.lastServerSyncAt = now;

  if (payload.instantFeedback === true && attempt.instantFeedback !== true) {
    attempt.instantFeedback = true;
  }

  const currentQuestion = questionLookup.get(toObjectIdString(payload.currentQuestionId));
  if (currentQuestion) attempt.set('lastActiveQuestionId', currentQuestion._id);

  if (stateVersion !== null) {
    attempt.syncVersion = Math.max(attempt.syncVersion || 0, stateVersion);
  }

  if (Array.isArray(payload.markedForReview)) {
    const activeMarkedQuestionIds = normalizeQuestionIdList(payload.markedForReview);
    const activeMarkedSet = new Set(activeMarkedQuestionIds);
    const existingByQuestionId = new Map(
      (attempt.markedForReview || []).map((item) => [toObjectIdString(item.questionId), item])
    );

    activeMarkedQuestionIds.forEach((questionId) => {
      if (!questionLookup.has(questionId)) {
        return;
      }

      const existing = existingByQuestionId.get(questionId);
      if (existing) {
        existing.isActive = true;
        existing.unmarkedAt = null;
        existing.markedAt = existing.markedAt || now;
      } else {
        attempt.markedForReview.push({
          questionId,
          markedAt: now,
          unmarkedAt: null,
          isActive: true,
        });
      }
    });

    (attempt.markedForReview || []).forEach((item) => {
      const questionId = toObjectIdString(item.questionId);
      if (!activeMarkedSet.has(questionId) && item.isActive) {
        item.isActive = false;
        item.unmarkedAt = now;
      }
    });
  }

  normalizedQuestionStates.forEach((incomingState) => {
    const question = questionLookup.get(incomingState.questionId);

    if (!question) {
      appendFlag(flags, 'unknown_question_reference', `Attempt synced unknown question ${incomingState.questionId}.`);
      return;
    }

    const answer = ensureAnswerEntry(attempt, question);
    mergeAnswerState({
      attempt,
      answer,
      question,
      incomingState,
      flags,
      now,
      finalizing,
      answerChanges,
      stateVersion,
    });
  });

  const updatedAnswers = questions.map((question) => {
    const answer = ensureAnswerEntry(attempt, question);
    answer.timeTakenMs = getQuestionTimeMs(answer);
    answer.timeTaken = msToSeconds(answer.timeTakenMs);
    const evalResult = QuestionEvaluationRegistry.evaluate({
      question,
      userResponse: answer.selectedAnswer,
      options: {
        negativeMarking: Boolean(getQuestionNegativeMarks(question)),
        negativeMarkValue: getQuestionNegativeMarks(question),
        allowPartialCredit: false,
      },
    });

    answer.isCorrect = evalResult.isCorrect;
    answer.set('selectedOptionId', evalResult.selectedOptionId || getOptionByLabel(question, answer.selectedAnswer)?._id || null);
    answer.set('correctOptionId', finalizing ? (evalResult.correctOptionId || getOptionByLabel(question, question.correctAnswer)?._id || null) : null);
    answer.marksAwarded = evalResult.marksAwarded;
    answer.answeredAt = answer.submittedAt || answer.answeredAt || null;
    answer.isSkipped = evalResult.isSkipped;

    if (finalizing && answer.selectedAnswer && !answer.isLocked) {
      answer.isLocked = true;
      answer.lockSource = attempt.isQuickMode
        ? 'quick_mode'
        : attempt.instantFeedback
          ? 'instant_feedback'
          : 'submit';
      answer.lockedAt = pickLatestByTimestamp(answer.lockedAt, answer.submittedAt, now);
    }

    return answer;
  });
  attempt.set('answers', updatedAnswers);

  const accumulatedQuestionTimeMs = attempt.answers.reduce(
    (sum, answer) => sum + getQuestionTimeMs(answer),
    0
  );

  if (accumulatedQuestionTimeMs > attempt.totalTimeMs + MAX_QUESTION_TIME_OVERFLOW_MS) {
    appendFlag(
      flags,
      'question_time_exceeds_total',
      `Question time ${accumulatedQuestionTimeMs}ms exceeds total time ${attempt.totalTimeMs}ms.`
    );
  }

  const answeredCount = attempt.answers.filter((answer) => Boolean(answer.selectedAnswer)).length;
  const markedForReviewCount = (attempt.markedForReview || []).filter((item) => item.isActive).length;
  const totalQuestions = questions.length || attempt.totalQuestions || 0;

  attempt.progress = {
    currentQuestionId: attempt.lastActiveQuestionId || null,
    answeredCount,
    markedForReviewCount,
    totalQuestions,
    percentage: totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0,
    updatedAt: now,
  };

  if (finalizing) {
    attempt.totalTimeMs = Math.max(attempt.totalTimeMs, serverElapsedMs);
    attempt.totalTime = msToSeconds(attempt.totalTimeMs);
    attempt.completedAt = now;
    attempt.status = 'completed';
    attempt.completed = true;
    attempt.syncStatus = 'synced';

    const totalMarks = questions.reduce((sum, question) => sum + getQuestionMarks(question), 0);
    const correctCount = attempt.answers.filter((answer) => answer.isCorrect).length;
    const wrongCount = attempt.answers.filter((answer) => answer.selectedAnswer && !answer.isCorrect).length;
    const unansweredCount = attempt.answers.filter((answer) => !answer.selectedAnswer).length;
    const score = attempt.answers.reduce((sum, answer) => sum + Number(answer.marksAwarded || 0), 0);

    attempt.score = Math.max(0, roundNumber(score, 2));
    attempt.totalMarks = totalMarks;
    attempt.correctCount = correctCount;
    attempt.wrongCount = wrongCount;
    attempt.unansweredCount = unansweredCount;
    attempt.percentage = totalMarks > 0
      ? Math.max(0, Math.round((attempt.score / totalMarks) * 100))
      : 0;
    attempt.set('analytics', attemptAnalyticsFor(attempt, questions));
  }

  applySuspiciousFlags(attempt, flags);

  return {
    flags,
    serverElapsedMs,
    answerChanges,
  };
};

export const buildQuizAnalytics = ({ questions: storedQuestions, attempts }: {
  quiz?: unknown;
  questions: readonly unknown[];
  attempts: readonly QuizAnalyticsAttempt[];
}) => {
  const questions = readTrackingQuestions(storedQuestions);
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
      toObjectIdString(question._id),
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
      : attemptAnalyticsFor(attempt, questions);
    const { responseSpeed, completionEfficiency } = analytics;

    scoreTotal += attempt.score || 0;
    highestScore = Math.max(highestScore, attempt.score || 0);
    lowestScore = Math.min(lowestScore, attempt.score || 0);
    totalQuizTimeMs += clampMs(attempt.totalTimeMs || (attempt.totalTime || 0) * 1000 || 0);
    totalAnsweredQuestionMs += (responseSpeed?.averageAnsweredQuestionMs ?? 0) * analytics.answeredCount;
    totalCorrectQuestionMs += (responseSpeed?.averageCorrectAnswerMs ?? 0) * analytics.correctCount;
    totalWrongQuestionMs += (responseSpeed?.averageWrongAnswerMs ?? 0) * analytics.wrongCount;
    totalAnsweredCount += analytics.answeredCount;
    totalCorrectCount += analytics.correctCount;
    totalWrongCount += analytics.wrongCount;
    completionRateSum += completionEfficiency?.completionRate ?? 0;
    accuracyOnAnsweredSum += completionEfficiency?.accuracyOnAnswered ?? 0;
    efficiencyScoreSum += completionEfficiency?.efficiencyScore ?? 0;
    quickModeCount += attempt.isQuickMode ? 1 : 0;
    passCount += (attempt.percentage || 0) >= 50 ? 1 : 0;

    const speedBand = responseSpeed?.speedBand || 'unclassified';
    speedBandCounts.set(speedBand, (speedBandCounts.get(speedBand) || 0) + 1);

    (attempt.answers || []).forEach((answer) => {
      const questionId = toObjectIdString(answer.questionId);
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
      [toObjectIdString(question.questionId), question.wrongAnswerFrequency])),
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
