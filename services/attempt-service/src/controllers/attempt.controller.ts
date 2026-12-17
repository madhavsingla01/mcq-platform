import type { Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import type { HydratedDocument, Types } from 'mongoose';
import { fenceAttemptForMutation, withAttemptMutationBoundary } from '../services/quiz/attemptMutationBoundary.js';
import { sanitizeAttemptForClient, sanitizeQuestionsForClient } from '../services/quiz/attemptVisibility.js';
import { attemptEventCreatorId } from '../services/quiz/attemptEventCreator.js';
import { fenceQuizForAttempt, withAttemptStartBoundary } from '../services/quiz/attemptStartBoundary.js';
import { createQuestionSnapshot, questionsForAttempt } from '../services/questionSnapshot.service.js';
import { publiclyListedQuiz } from '../services/quiz/retentionBenchmark.service.js';
import { assertMarketplaceQuizAccess } from '../services/marketplaceAccess.service.js';
import crypto from 'node:crypto';
import Quiz from '../models/Quiz.model.js';
import type { QuizFields } from '../models/Quiz.model.js';
import Attempt from '../models/Attempt.model.js';
import type { AttemptFields } from '../models/Attempt.model.js';
import { isRecord, scalarNumber } from '../utils/requestValues.js';
import { catchAsync, AppError } from '../middleware/error.middleware.js';
import { logger } from '../utils/logger.js';
import { TimerStrategyFactory } from '../services/quiz/timer/TimerStrategyFactory.js';
import {
  assertAttemptReadAccess, assertAttemptWriteAccess, buildAttemptAnalytics, buildAttemptOwnerFilter,
  buildInitialAnswerStates, getRequestSessionId, mergeAttemptTrackingPayload, toObjectIdString,
} from '../services/quiz/attemptTracking.service.js';
import { recordActivity } from '../services/social/activity.service.js';
import { stageOutboxEvent, startOutboxWorker } from '../services/outbox/outbox.service.js';
import { attemptDevice } from '../services/quiz/attemptDevice.js';
import { readAttemptSource } from '../services/quiz/attemptAttribution.js';
import { attemptFollowerStatus } from '../services/quiz/attemptFollowerStatus.js';

export { sanitizeAttemptForClient, sanitizeQuestionsForClient };
export { dismissFromContinue, getInProgressAttempts, getSubmissionCalendar, getUserAttempts } from './attemptHistory.controller.js';

startOutboxWorker();

type AttemptRequest = Request<ParamsDictionary, unknown, unknown>;
type AttemptDocument = HydratedDocument<AttemptFields>;
type QuizDocument = HydratedDocument<QuizFields>;
type ResultQuiz = Pick<QuizFields, 'uploader' | 'settings' | 'isChallenge' | 'deadlineAt'> & { _id: Types.ObjectId };

const resultsSealed = (quiz: Pick<QuizFields, 'isChallenge' | 'deadlineAt'> | null | undefined) =>
  Boolean(quiz?.isChallenge && !(quiz.deadlineAt && new Date(quiz.deadlineAt) <= new Date()));
const requestDevice = (req: AttemptRequest) => attemptDevice(req.get('user-agent'), req.get('sec-ch-ua-mobile'));

function questionActivity(attempt: Pick<AttemptDocument, 'answers'>, questions: readonly unknown[]) {
  const positions = new Map(questions.map((question, index) => [
    isRecord(question) ? toObjectIdString(question._id) : '', index + 1,
  ]));
  const reached: number[] = [];
  const answered: number[] = [];
  for (const answer of attempt.answers) {
    const number = positions.get(String(answer.questionId));
    if (number === undefined) continue;
    const hasAnswer = Boolean(answer.selectedOptionId || String(answer.selectedAnswer ?? '').trim());
    if (hasAnswer || answer.firstVisitedAt || answer.visitedAt) reached.push(number);
    if (hasAnswer) answered.push(number);
  }
  return { reached, answered };
}

const syncQuizAggregateFields = async (quizId: Types.ObjectId) => {
  const [aggregate] = await Attempt.aggregate<{ totalAttempts: number; avgPercentage: number }>([
    {
      $match: {
        quizId,
        status: 'completed',
      },
    },
    {
      $group: {
        _id: null,
        totalAttempts: { $sum: 1 },
        avgPercentage: { $avg: '$percentage' },
      },
    },
  ]);

  await Quiz.findByIdAndUpdate(quizId, {
    totalAttempts: aggregate?.totalAttempts || 0,
    avgScore: aggregate?.avgPercentage ? Math.round(aggregate.avgPercentage * 10) / 10 : 0,
  });
};

const getQuizQuestionsSorted = questionsForAttempt;

const getQuizTotalMarks = (questions: readonly { marks?: number | null }[]) => {
  return questions.reduce((sum, question) => {
    const marks = Number(question.marks);
    return sum + (Number.isFinite(marks) && marks >= 0 ? marks : 1);
  }, 0);
};

const assertQuizReadAccess = async (quiz: QuizDocument, req: AttemptRequest) => {
  await assertMarketplaceQuizAccess(quiz, req.user);
  const isExplicitlyPrivate = quiz.visibility === 'private' ||
    quiz.accessType === 'invite_only' ||
    quiz.isRestricted === true ||
    (quiz.isChallenge && ['draft', 'publishing'].includes(quiz.challengeStatus)) ||
    (isRecord(quiz.metadata) && quiz.metadata.savedAsDraft === true);
  const isPubliclyAccessible = !isExplicitlyPrivate && (quiz.visibility === 'public' || quiz.visibility === 'unlisted' || quiz.isPublic === true);

  if (isPubliclyAccessible) {
    return;
  }

  if (!req.user) {
    throw new AppError('Not authorized to view this quiz', 401);
  }

  const isOwner = toObjectIdString(quiz.uploader?._id || quiz.uploader) === toObjectIdString(req.user._id);
  const isAdmin = req.user.role === 'admin';

  if (!isOwner && !isAdmin) {
    throw new AppError('Not authorized to view this quiz', 403);
  }
};

export const getActiveAttempt = catchAsync(async (req, res, next) => {
  const quiz = await Quiz.findById(req.params.id);

  if (!quiz) {
    return next(new AppError('Quiz not found', 404));
  }

  await assertQuizReadAccess(quiz, req);

  const ownerFilter = buildAttemptOwnerFilter(req);

  if (!ownerFilter) {
    return res.json({
      success: true,
      data: {
        attempt: null,
      },
    });
  }

  const explicitAttemptId = typeof req.query.attemptId === 'string' ? req.query.attemptId : undefined;
  let attempt = null;

  if (explicitAttemptId) {
    attempt = await Attempt.findOne({
      _id: explicitAttemptId,
      quizId: quiz._id,
      status: 'in_progress',
      ...ownerFilter,
    });
  }

  if (!attempt) {
    attempt = await Attempt.findOne({
      quizId: quiz._id,
      status: 'in_progress',
      ...ownerFilter,
    }).sort({ createdAt: -1 });
  }

  const isChallenge = Boolean(quiz.isChallenge);
  const deadlinePassed = quiz.deadlineAt ? new Date() >= new Date(quiz.deadlineAt) : false;

  res.json({
    success: true,
    data: {
      attempt: sanitizeAttemptForClient(attempt, { isChallenge, deadlinePassed }),
    },
  });
});

export const startAttempt = catchAsync(async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const result = await withAttemptStartBoundary(async transactional => {
    const quizId = req.params.id || (typeof body.quizId === 'string' ? body.quizId : undefined);
    const quiz = await Quiz.findById(quizId);

    if (!quiz) {
      throw new AppError('Quiz not found', 404);
    }

    await assertQuizReadAccess(quiz, req);
    await fenceQuizForAttempt(String(quiz._id));
    const outboxOptions = { strict: transactional, deferPublish: transactional };
    const creatorId = attemptEventCreatorId(quiz.uploader?._id || quiz.uploader);

    const ownerFilter = buildAttemptOwnerFilter(req);
    const forceNew = body.forceNew === true;
    const isChallenge = Boolean(quiz.isChallenge);
    const deadlinePassed = quiz.deadlineAt ? new Date() >= new Date(quiz.deadlineAt) : false;
    const isCreator = req.user && toObjectIdString(quiz.uploader?._id || quiz.uploader) === toObjectIdString(req.user._id);

    if (isChallenge) {
      if (!req.user) {
        throw new AppError('Sign in to participate in a competitive challenge.', 401);
      }
      if (quiz.challengeStatus !== 'active' || !quiz.deadlineAt || deadlinePassed) {
        throw new AppError('This challenge has concluded and is no longer accepting attempts.', 400);
      }

      if (!isCreator && ownerFilter) {
        const priorAttempt = await Attempt.findOne({
          quizId: quiz._id,
          ...ownerFilter,
          status: { $in: ['completed', 'abandoned'] },
        });

        if (priorAttempt) {
          throw new AppError('Only one attempt is permitted per participant for this challenge.', 403);
        }
      }
    }

    let existingAttempt = ownerFilter
      ? await Attempt.findOne({
          quizId: quiz._id,
          status: 'in_progress',
          ...ownerFilter,
        }).sort({ createdAt: -1 }).select('+analyticsStartDevice +analyticsFollowerStatus +analyticsSource')
      : null;

    if (existingAttempt && forceNew && !isChallenge) {
      const abandonedAt = new Date();
      const change = await Attempt.updateOne(
        { _id: existingAttempt._id, status: 'in_progress' },
        { $set: { status: 'abandoned', completed: false, syncStatus: 'synced', abandonedAt }, $inc: { __v: 1 } },
      );
      if (change.modifiedCount === 1 && creatorId) {
        await stageOutboxEvent({
          ...outboxOptions,
          eventType: 'quiz.abandoned.v1',
          timestamp: abandonedAt,
          data: {
            attemptId: existingAttempt._id.toString(),
            quizId: quiz._id.toString(),
            creatorId,
            userId: toObjectIdString(existingAttempt.userId) || null,
            reason: 'restart',
            abandonedAt: abandonedAt.toISOString(),
            isPractice: Boolean(existingAttempt.isPractice),
            isChallenge: false,
            totalQuestions: existingAttempt.totalQuestions ?? quiz.questionCount ?? 0,
            ...(existingAttempt.analyticsStartDevice ? { deviceClass: existingAttempt.analyticsStartDevice } : {}),
            ...(existingAttempt.analyticsFollowerStatus ? { followerStatus: existingAttempt.analyticsFollowerStatus } : {}),
            ...(existingAttempt.analyticsSource ? { trafficSource: existingAttempt.analyticsSource } : {}),
          },
        });
      }
      existingAttempt = null;
    }

    if (existingAttempt) {

      if (body.instantFeedback === true && existingAttempt.instantFeedback !== true && !isChallenge) {
        existingAttempt.instantFeedback = true;
        await existingAttempt.save();
      }

      return {
        status: 200,
        data: {
          attempt: sanitizeAttemptForClient(existingAttempt, { isChallenge, deadlinePassed }),
          recovered: true,
        },
      };
    }

    const preferences = isRecord(req.user?.preferences) ? req.user.preferences : {};
    const questions = createQuestionSnapshot(await getQuizQuestionsSorted(quiz._id), {
      shuffleOptions: quiz.settings?.shuffleOptions === true,
      shuffleQuestions: quiz.settings?.shuffleQuestions === true || (!isChallenge && preferences.shuffleQuestions === true),
    });
    const isQuickMode = !isChallenge && quiz.quickModeEnabled !== false && body.isQuickMode === true;
    const instantFeedback = !isChallenge && (quiz.settings?.instantFeedback === true || body.instantFeedback === true || isQuickMode);

    // Timer architecture: compute deadline from quiz settings or attempt request
    const timeLimitMinutes = isChallenge
      ? (quiz.durationMinutes || quiz.settings?.timeLimit || 0)
      : scalarNumber(body.timeLimit !== undefined ? body.timeLimit : (quiz.settings?.timeLimit || 0));
    const rawTimerMode = isChallenge ? 'strict' : (body.timerMode || quiz.settings?.timerMode || 'none');
    const timerMode = rawTimerMode === 'strict' || rawTimerMode === 'soft' ? rawTimerMode : 'none';
    const allowedDurationMs = timeLimitMinutes > 0 ? timeLimitMinutes * 60 * 1000 : 0;
    const viewerId = toObjectIdString(req.user?._id);
    const followerStatus = await attemptFollowerStatus(viewerId, toObjectIdString(quiz.uploader?._id || quiz.uploader));
    const startedAt = new Date();
    let deadlineAt = allowedDurationMs > 0 && timerMode !== 'none'
      ? new Date(startedAt.getTime() + allowedDurationMs)
      : null;

    // For challenges, attempt deadline cannot exceed challenge finalization deadline
    if (isChallenge && quiz.deadlineAt) {
      const challengeDeadline = new Date(quiz.deadlineAt);
      if (!deadlineAt || deadlineAt > challengeDeadline) {
        deadlineAt = challengeDeadline;
      }
    }

    const guestSessionId = req.user?._id ? null : (getRequestSessionId(req) || crypto.randomUUID());
    const analyticsSource = readAttemptSource(
      body.attribution, viewerId, String(quiz._id),
    );
    const deviceClass = requestDevice(req);

    let attempt;
    try {
      attempt = await Attempt.create({
      quizId: quiz._id,
      userId: req.user?._id || null,
      sessionId: guestSessionId,
      ...(analyticsSource ? { analyticsSource } : {}),
      analyticsStartDevice: deviceClass,
      analyticsPublicBenchmark: Boolean(viewerId && !isCreator && publiclyListedQuiz(quiz)),
      analyticsFollowerStatus: followerStatus,
      questionSnapshot: questions,
      answers: buildInitialAnswerStates(questions),
      totalQuestions: quiz.questionCount,
      totalMarks: quiz.totalMarks || getQuizTotalMarks(questions),
      isQuickMode,
      isPractice: Boolean(isChallenge && isCreator),
      challengeAttempt: Boolean(isChallenge && !isCreator),
      instantFeedback,
      timerMode,
      allowedDurationMs,
      deadlineAt,
      startedAt,
      lastServerSyncAt: new Date(),
      syncStatus: 'synced',
      progress: {
        currentQuestionId: questions[0]?._id || null,
        answeredCount: 0,
        markedForReviewCount: 0,
        totalQuestions: questions.length,
        percentage: 0,
        updatedAt: new Date(),
      },
      });
    } catch (error) {
      if (isRecord(error) && error.code === 11000 && isChallenge && !isCreator) {
        throw new AppError('Only one attempt is permitted per participant for this challenge.', 403);
      }
      throw error;
    }

    if (creatorId) await stageOutboxEvent({
      ...outboxOptions,
      eventType: 'quiz.started.v1',
      producer: 'attempt-service',
      data: {
        attemptId: attempt._id.toString(),
        quizId: quiz._id.toString(),
        creatorId,
        userId: req.user?._id ? req.user._id.toString() : null,
        sessionId: guestSessionId || null,
        deviceClass,
        ...(analyticsSource ? { trafficSource: analyticsSource } : {}),
        followerStatus,
        startedAt: attempt.startedAt ? new Date(attempt.startedAt).toISOString() : new Date().toISOString(),
        isPractice: Boolean(attempt.isPractice),
        isChallenge: Boolean(quiz.isChallenge),
        totalQuestions: quiz.questionCount || attempt.totalQuestions || 0,
      },
    });

    if (creatorId && isChallenge && !isCreator && req.user?._id) {
      await stageOutboxEvent({
        ...outboxOptions,
        eventType: 'challenge.participated.v1',
        producer: 'attempt-service',
        data: {
          challengeId: quiz._id.toString(),
          creatorId,
          userId: req.user._id.toString(),
          attemptId: attempt._id.toString(),
          deviceClass,
          ...(analyticsSource ? { trafficSource: analyticsSource } : {}),
          followerStatus,
          joinedAt: new Date().toISOString(),
        },
      });
    }

    return {
      status: 201,
      data: {
        attempt: sanitizeAttemptForClient(attempt, { isChallenge, deadlinePassed }),
        sessionId: guestSessionId,
        recovered: false,
      },
    };
  });
  res.status(result.status).json({ success: true, data: result.data });
});

export const syncAttempt = catchAsync(async (req, res) => {
  const payload = await withAttemptMutationBoundary(async () => {
    const attempt = await Attempt.findOne({
      _id: req.params.attemptId,
      quizId: req.params.id,
    });

    if (!attempt) {
      throw new AppError('Attempt not found', 404);
    }

    assertAttemptWriteAccess(attempt, req);
    await assertMarketplaceQuizAccess({ _id: attempt.quizId }, req.user);
    await fenceAttemptForMutation(String(attempt._id));

    if (attempt.status !== 'in_progress') {
      throw new AppError('Attempt is no longer in progress', 400);
    }
    const questions = await getQuizQuestionsSorted(attempt.quizId, attempt);
    const { flags } = mergeAttemptTrackingPayload({
      attempt,
      questions,
      payload: req.body,
      finalizing: false,
    });

    attempt.syncStatus = 'synced';
    await attempt.save();

    const quiz = await Quiz.findById(attempt.quizId).select('isChallenge deadlineAt');
    const isChallenge = Boolean(quiz?.isChallenge);
    const deadlinePassed = quiz?.deadlineAt ? new Date() >= new Date(quiz.deadlineAt) : false;

    return ({
      success: true,
      data: {
        attempt: sanitizeAttemptForClient(attempt, { isChallenge, deadlinePassed }),
        sync: {
          serverTime: new Date().toISOString(),
          deadlineAt: attempt.deadlineAt ? attempt.deadlineAt.toISOString() : null,
          timerMode: attempt.timerMode || 'none',
          suspiciousFlags: flags,
        },
      },
    });
  });
  res.json(payload);
});

export const submitAttempt = catchAsync(async (req, res) => {
  const payload = await withAttemptMutationBoundary(async transactional => {
    const outboxOptions = { strict: transactional, deferPublish: transactional };
    const attempt = await Attempt.findOne({
      _id: req.params.attemptId,
      quizId: req.params.id,
    }).select('+analyticsSource +analyticsFollowerStatus');

    if (!attempt) {
      throw new AppError('Attempt not found', 404);
    }

    assertAttemptWriteAccess(attempt, req);
    await assertMarketplaceQuizAccess({ _id: attempt.quizId }, req.user);
    await fenceAttemptForMutation(String(attempt._id));
    if (!['in_progress', 'completed'].includes(attempt.status)) throw new AppError('Attempt is no longer in progress', 400);
    const questions = await getQuizQuestionsSorted(attempt.quizId, attempt);

    if (attempt.status === 'completed') {
      if (!attempt.analytics?.responseSpeed) {
        attempt.set('analytics', buildAttemptAnalytics({ attempt, questions }));
        await attempt.save();
      }

      const quiz = await Quiz.findById(attempt.quizId).select('uploader title visibility isPublic isChallenge deadlineAt');
      const isChallenge = Boolean(quiz?.isChallenge);
      const deadlinePassed = quiz?.deadlineAt ? new Date() >= new Date(quiz.deadlineAt) : false;

      return ({
        success: true,
        data: {
          attempt: sanitizeAttemptForClient(attempt, { isChallenge, deadlinePassed }),
          score: isChallenge && !deadlinePassed ? null : attempt.score,
          total: attempt.totalQuestions,
          percentage: isChallenge && !deadlinePassed ? null : attempt.percentage,
          isChallenge,
          deadlinePassed,
        },
      });
    }

    // Deadline validation via extensible TimerStrategyFactory (SOLID OCP & SRP)
    const timerStrategy = TimerStrategyFactory.getStrategy(attempt.timerMode);
    const { isLate, flags: timerFlags } = timerStrategy.validateSubmission({ attempt });

    if (isLate) {
      logger.info(`Late submission flagged for attempt ${attempt._id}`);
    }

    mergeAttemptTrackingPayload({
      attempt,
      questions,
      payload: req.body,
      finalizing: true,
    });

    if (timerFlags.length > 0) {
      attempt.set('suspiciousActivity.flags', [...(attempt.suspiciousActivity?.flags || []), ...timerFlags]);
    }

    await attempt.save();

    await syncQuizAggregateFields(attempt.quizId);
    const quiz = await Quiz.findById(attempt.quizId).select('uploader title visibility isPublic isChallenge deadlineAt');
    if (req.user?._id && quiz && !resultsSealed(quiz) && (quiz.visibility === 'public' || quiz.isPublic === true)) {
      await recordActivity({
        actorId: req.user._id,
        verb: 'quiz_attempted',
        quizId: quiz._id,
        notifyRecipientId: quiz.uploader,
        visibility: 'public',
        metadata: {
          attemptId: attempt._id,
          percentage: attempt.percentage,
          score: attempt.score,
        },
      });
    }

    const isChallenge = Boolean(quiz?.isChallenge);
    const deadlinePassed = quiz?.deadlineAt ? new Date() >= new Date(quiz.deadlineAt) : false;
    const isOwner = req.user && String(req.user._id) === String(quiz?.uploader);

    const creatorId = attemptEventCreatorId(quiz?.uploader?._id || quiz?.uploader);
    if (creatorId) await stageOutboxEvent({
      ...outboxOptions,
      eventType: 'quiz.completed.v1',
      producer: 'attempt-service',
      data: {
        attemptId: attempt._id.toString(),
        quizId: (attempt.quizId?._id || attempt.quizId).toString(),
        creatorId,
        userId: req.user?._id ? req.user._id.toString() : null,
        sessionId: attempt.sessionId || null,
        deviceClass: requestDevice(req),
        ...(attempt.analyticsSource ? { trafficSource: attempt.analyticsSource } : {}),
        ...(attempt.analyticsFollowerStatus ? { followerStatus: attempt.analyticsFollowerStatus } : {}),
        completedAt: attempt.completedAt ? new Date(attempt.completedAt).toISOString() : new Date().toISOString(),
        startedAt: attempt.startedAt ? new Date(attempt.startedAt).toISOString() : undefined,
        score: attempt.score ?? 0,
        totalMarks: attempt.totalMarks ?? 100,
        percentage: attempt.percentage ?? 0,
        totalQuestions: attempt.totalQuestions ?? 0,
        answeredCount: attempt.progress?.answeredCount ?? 0,
        correctCount: attempt.correctCount ?? 0,
        wrongCount: attempt.wrongCount ?? 0,
        unansweredCount: attempt.unansweredCount ?? 0,
        totalTimeSeconds: attempt.totalTime ?? 0,
        totalTimeMs: attempt.totalTimeMs ?? 0,
        isPractice: Boolean(attempt.isPractice),
        isChallenge: Boolean(isChallenge),
        ...(quiz && !isChallenge ? { questionActivity: questionActivity(attempt, questions) } : {}),
      },
    });

    if (creatorId && isChallenge && !isOwner && req.user?._id) {
      await stageOutboxEvent({
      ...outboxOptions,
        eventType: 'challenge.submitted.v1',
        producer: 'attempt-service',
        data: {
          challengeId: (attempt.quizId?._id || attempt.quizId).toString(),
          creatorId,
          userId: req.user._id.toString(),
          attemptId: attempt._id.toString(),
          deviceClass: requestDevice(req),
          ...(attempt.analyticsSource ? { trafficSource: attempt.analyticsSource } : {}),
          ...(attempt.analyticsFollowerStatus ? { followerStatus: attempt.analyticsFollowerStatus } : {}),
          score: attempt.score ?? 0,
          totalMarks: attempt.totalMarks ?? 100,
          percentage: attempt.percentage ?? 0,
          totalQuestions: attempt.totalQuestions ?? 0,
          correctCount: attempt.correctCount ?? 0,
          wrongCount: attempt.wrongCount ?? 0,
          totalTimeMs: attempt.totalTimeMs ?? 0,
          submittedAt: attempt.completedAt ? new Date(attempt.completedAt).toISOString() : new Date().toISOString(),
          quarantined: !deadlinePassed,
        },
      });
    }

    return ({
      success: true,
      data: {
        attempt: sanitizeAttemptForClient(attempt, { isChallenge, deadlinePassed }),
        score: isChallenge && !deadlinePassed ? null : attempt.score,
        total: attempt.totalQuestions,
        percentage: isChallenge && !deadlinePassed ? null : attempt.percentage,
        isChallenge,
        deadlinePassed,
      },
    });
  });
  res.json(payload);
});

const getAttemptResultPayload = async ({ attemptId, req }: { attemptId: string | undefined; req: AttemptRequest }) => {
  const attempt = await Attempt.findById(attemptId)
    .populate<{ quizId: ResultQuiz | null }>({
      path: 'quizId',
      select: 'title uploader questionCount settings isChallenge deadlineAt',
    });

  if (!attempt) {
    throw new AppError('Attempt not found', 404);
  }

  if (!attempt.quizId) throw new AppError('Quiz not found', 404);
  assertAttemptReadAccess({
    attempt,
    req,
    allowUploader: !resultsSealed(attempt.quizId),
    quizUploaderId: attempt.quizId?.uploader,
  });
  await assertMarketplaceQuizAccess(attempt.quizId, req.user);

  const questions = await getQuizQuestionsSorted(attempt.quizId._id, attempt);

  if (attempt.status === 'completed' && !attempt.analytics?.responseSpeed) {
    attempt.set('analytics', buildAttemptAnalytics({ attempt, questions }));
  }

  const isOwner = Boolean(req.user && String(req.user._id) === String(attempt.quizId.uploader));
  const isChallenge = Boolean(attempt.quizId?.isChallenge);
  const deadlinePassed = attempt.quizId?.deadlineAt ? new Date() >= new Date(attempt.quizId.deadlineAt) : false;

  const canReviewAnswers = isChallenge
    ? deadlinePassed && attempt.status === 'completed'
    : (attempt.status === 'completed' && (attempt.quizId?.settings?.allowReview !== false || isOwner));

  const contest = isChallenge ? {
    deadlineAt: attempt.quizId.deadlineAt || null,
    submissionCount: await Attempt.countDocuments({
      quizId: attempt.quizId._id, status: 'completed', userId: { $ne: null }, isPractice: { $ne: true },
    }),
  } : undefined;

  const hideExplanations = isChallenge
    ? !deadlinePassed
    : (attempt.quizId?.settings?.showExplanation === false && !isOwner);

  const sanitizedQuestions = canReviewAnswers
    ? sanitizeQuestionsForClient(questions, { revealAnswers: true, hideExplanations }) : [];

  const sanitizedAttempt = sanitizeAttemptForClient(attempt, {
    isChallenge,
    deadlinePassed,
    revealAnswers: canReviewAnswers,
  });

  return {
    attempt: sanitizedAttempt,
    questions: sanitizedQuestions,
    allowReview: canReviewAnswers,
    showExplanation: !hideExplanations,
    isChallenge,
    deadlinePassed,
    ...(contest ? { contest } : {}),
  };
};

export const getResult = catchAsync(async (req, res) => {
  const data = await getAttemptResultPayload({
    attemptId: req.params.attemptId || req.params.id,
    req,
  });

  res.json({
    success: true,
    data,
  });
});

export const getResultByAttemptId = getResult;

export const answerAttempt = catchAsync(async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const payload = await withAttemptMutationBoundary(async () => {
    const attempt = await Attempt.findById(req.params.id);

    if (!attempt) {
      throw new AppError('Attempt not found', 404);
    }

    assertAttemptWriteAccess(attempt, req);
    await assertMarketplaceQuizAccess({ _id: attempt.quizId }, req.user);
    await fenceAttemptForMutation(String(attempt._id));

    if (attempt.status !== 'in_progress') {
      throw new AppError('Attempt is no longer in progress', 400);
    }

    const questionId = body.questionId;

    if (typeof questionId !== 'string' || !questionId) {
      throw new AppError('questionId is required', 400);
    }

    const questions = await getQuizQuestionsSorted(attempt.quizId, attempt);
    const question = questions.find(item => isRecord(item) && toObjectIdString(item._id) === questionId);

    if (!isRecord(question)) {
      throw new AppError('Question not found for this attempt', 404);
    }

    const existingAnswer = attempt.answers.find(
      (answer) => toObjectIdString(answer.questionId) === questionId
    );

    const quiz = await Quiz.findById(attempt.quizId).select('isChallenge deadlineAt');
    const isChallenge = Boolean(quiz?.isChallenge);
    const deadlinePassed = quiz?.deadlineAt ? new Date() >= new Date(quiz.deadlineAt) : false;

    if (isChallenge && deadlinePassed) {
      throw new AppError('This challenge has concluded and can no longer be answered.', 400);
    }

    if (
      !isChallenge &&
      existingAnswer?.isLocked &&
      existingAnswer.selectedAnswer &&
      body.selectedAnswer &&
      existingAnswer.selectedAnswer !== body.selectedAnswer
    ) {
      throw new AppError('Locked answers cannot be changed', 409);
    }

    const { flags } = mergeAttemptTrackingPayload({
      attempt,
      questions,
      payload: {
        sessionId: body.sessionId,
        totalElapsedMs: body.totalElapsedMs,
        totalTimeMs: body.totalTimeMs,
        totalTime: body.totalTime,
        currentQuestionId: questionId,
        clientTimestamp: body.clientTimestamp || new Date().toISOString(),
        questionStates: [{
          questionId,
          selectedAnswer: body.selectedAnswer,
          timeSpentMs: body.timeSpentMs ?? body.time_spent,
          visitTimestamps: body.visitTimestamps,
          submittedAt: body.answeredAt || body.answered_at || new Date().toISOString(),
          submissionTimestamps: body.submissionTimestamps,
          isLocked: !isChallenge && (attempt.isQuickMode || attempt.instantFeedback || body.locked === true),
          lockedAt: body.lockedAt || body.locked_at,
          lastClientUpdatedAt: body.clientTimestamp || new Date().toISOString(),
        }],
      },
      finalizing: false,
    });

    attempt.syncStatus = 'synced';
    await attempt.save();

    return ({
      success: true,
      data: {
        attempt: sanitizeAttemptForClient(attempt, { isChallenge, deadlinePassed }),
        sync: {
          serverTime: new Date().toISOString(),
          suspiciousFlags: flags,
        },
      },
    });
  });
  res.json(payload);
});

export const syncAttemptTime = catchAsync(async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  const payload = await withAttemptMutationBoundary(async () => {
    const attempt = await Attempt.findById(req.params.id);

    if (!attempt) {
      throw new AppError('Attempt not found', 404);
    }

    assertAttemptWriteAccess(attempt, req);
    await assertMarketplaceQuizAccess({ _id: attempt.quizId }, req.user);
    await fenceAttemptForMutation(String(attempt._id));

    if (attempt.status !== 'in_progress') {
      throw new AppError('Attempt is no longer in progress', 400);
    }

    const questions = await getQuizQuestionsSorted(attempt.quizId, attempt);
    const { flags } = mergeAttemptTrackingPayload({
      attempt,
      questions,
      payload: {
        sessionId: body.sessionId,
        totalElapsedMs: body.totalElapsedMs,
        totalTimeMs: body.totalTimeMs,
        totalTime: body.totalTime,
        currentQuestionId: body.currentQuestionId,
        clientTimestamp: body.clientTimestamp || new Date().toISOString(),
        questionStates: body.questionStates || [],
      },
      finalizing: false,
    });

    attempt.syncStatus = 'synced';
    await attempt.save();

    const quiz = await Quiz.findById(attempt.quizId).select('isChallenge deadlineAt');
    const isChallenge = Boolean(quiz?.isChallenge);
    const deadlinePassed = quiz?.deadlineAt ? new Date() >= new Date(quiz.deadlineAt) : false;

    return ({
      success: true,
      data: {
        attempt: sanitizeAttemptForClient(attempt, { isChallenge, deadlinePassed }),
        sync: {
          serverTime: new Date().toISOString(),
          suspiciousFlags: flags,
        },
      },
    });
  });
  res.json(payload);
});

export const submitAttemptById = catchAsync(async (req, res) => {
  const payload = await withAttemptMutationBoundary(async transactional => {
    const outboxOptions = { strict: transactional, deferPublish: transactional };
    const attempt = await Attempt.findById(req.params.id).select('+analyticsSource +analyticsFollowerStatus');

    if (!attempt) {
      throw new AppError('Attempt not found', 404);
    }

    assertAttemptWriteAccess(attempt, req);
    await assertMarketplaceQuizAccess({ _id: attempt.quizId }, req.user);
    await fenceAttemptForMutation(String(attempt._id));
    if (!['in_progress', 'completed'].includes(attempt.status)) throw new AppError('Attempt is no longer in progress', 400);
    const questions = await getQuizQuestionsSorted(attempt.quizId, attempt);

    let quiz = null;
    const finalizing = attempt.status !== 'completed';
    if (finalizing) {
      mergeAttemptTrackingPayload({
        attempt,
        questions,
        payload: req.body,
        finalizing: true,
      });

      await attempt.save();

      await syncQuizAggregateFields(attempt.quizId);
      quiz = await Quiz.findById(attempt.quizId).select('uploader visibility isPublic isChallenge deadlineAt');
      if (req.user?._id && quiz && !resultsSealed(quiz) && (quiz.visibility === 'public' || quiz.isPublic === true)) {
        await recordActivity({
          actorId: req.user._id,
          verb: 'quiz_attempted',
          quizId: quiz._id,
          notifyRecipientId: quiz.uploader,
          visibility: 'public',
          metadata: {
            attemptId: attempt._id,
            percentage: attempt.percentage,
            score: attempt.score,
          },
        });
      }
    }

    if (!quiz) {
      quiz = await Quiz.findById(attempt.quizId).select('uploader visibility isPublic isChallenge deadlineAt');
    }

    const isChallenge = Boolean(quiz?.isChallenge);
    const deadlinePassed = quiz?.deadlineAt ? new Date() >= new Date(quiz.deadlineAt) : false;
    const isOwner = req.user && String(req.user._id) === String(quiz?.uploader);

    const creatorId = attemptEventCreatorId(quiz?.uploader?._id || quiz?.uploader);
    if (finalizing && creatorId) await stageOutboxEvent({
      ...outboxOptions,
      eventType: 'quiz.completed.v1',
      producer: 'attempt-service',
      data: {
        attemptId: attempt._id.toString(),
        quizId: (attempt.quizId?._id || attempt.quizId).toString(),
        creatorId,
        userId: req.user?._id ? req.user._id.toString() : null,
        sessionId: attempt.sessionId || null,
        deviceClass: requestDevice(req),
        ...(attempt.analyticsSource ? { trafficSource: attempt.analyticsSource } : {}),
        ...(attempt.analyticsFollowerStatus ? { followerStatus: attempt.analyticsFollowerStatus } : {}),
        completedAt: attempt.completedAt ? new Date(attempt.completedAt).toISOString() : new Date().toISOString(),
        startedAt: attempt.startedAt ? new Date(attempt.startedAt).toISOString() : undefined,
        score: attempt.score ?? 0,
        totalMarks: attempt.totalMarks ?? 100,
        percentage: attempt.percentage ?? 0,
        totalQuestions: attempt.totalQuestions ?? 0,
        answeredCount: attempt.progress?.answeredCount ?? 0,
        correctCount: attempt.correctCount ?? 0,
        wrongCount: attempt.wrongCount ?? 0,
        unansweredCount: attempt.unansweredCount ?? 0,
        totalTimeSeconds: attempt.totalTime ?? 0,
        totalTimeMs: attempt.totalTimeMs ?? 0,
        isPractice: Boolean(attempt.isPractice),
        isChallenge: Boolean(isChallenge),
        ...(!isChallenge ? { questionActivity: questionActivity(attempt, questions) } : {}),
      },
    });

    if (finalizing && creatorId && isChallenge && !isOwner && req.user?._id) {
      await stageOutboxEvent({
      ...outboxOptions,
        eventType: 'challenge.submitted.v1',
        producer: 'attempt-service',
        data: {
          challengeId: (attempt.quizId?._id || attempt.quizId).toString(),
          creatorId,
          userId: req.user._id.toString(),
          attemptId: attempt._id.toString(),
          deviceClass: requestDevice(req),
          ...(attempt.analyticsSource ? { trafficSource: attempt.analyticsSource } : {}),
          ...(attempt.analyticsFollowerStatus ? { followerStatus: attempt.analyticsFollowerStatus } : {}),
          score: attempt.score ?? 0,
          totalMarks: attempt.totalMarks ?? 100,
          percentage: attempt.percentage ?? 0,
          totalQuestions: attempt.totalQuestions ?? 0,
          correctCount: attempt.correctCount ?? 0,
          wrongCount: attempt.wrongCount ?? 0,
          totalTimeMs: attempt.totalTimeMs ?? 0,
          submittedAt: attempt.completedAt ? new Date(attempt.completedAt).toISOString() : new Date().toISOString(),
          quarantined: !deadlinePassed,
        },
      });
    }

    return ({
      success: true,
      data: {
        attempt: sanitizeAttemptForClient(attempt, { isChallenge, deadlinePassed }),
        score: isChallenge && !deadlinePassed ? null : attempt.score,
        total: attempt.totalQuestions,
        percentage: isChallenge && !deadlinePassed ? null : attempt.percentage,
        isChallenge,
        deadlinePassed,
      },
    });
  });
  res.json(payload);
});

export const getAttemptById = catchAsync(async (req, res) => {
  const attempt = await Attempt.findById(req.params.id)
    .populate<{ quizId: ResultQuiz | null }>({
      path: 'quizId',
      select: 'title uploader questionCount totalMarks settings isChallenge deadlineAt',
    });

  if (!attempt) {
    throw new AppError('Attempt not found', 404);
  }

  if (!attempt.quizId) throw new AppError('Quiz not found', 404);
  assertAttemptReadAccess({
    attempt,
    req,
    allowUploader: !resultsSealed(attempt.quizId),
    quizUploaderId: attempt.quizId?.uploader,
  });
  await assertMarketplaceQuizAccess(attempt.quizId, req.user);

  const isChallenge = Boolean(attempt.quizId?.isChallenge);
  const deadlinePassed = attempt.quizId?.deadlineAt ? new Date() >= new Date(attempt.quizId.deadlineAt) : false;

  res.json({
    success: true,
    data: {
      attempt: sanitizeAttemptForClient(attempt, { isChallenge, deadlinePassed }),
    },
  });
});

export const getAttemptReview = catchAsync(async (req, res) => {
  const data = await getAttemptResultPayload({
    attemptId: req.params.id,
    req,
  });

  res.json({
    success: true,
    data,
  });
});

export const getAttemptQuestions = catchAsync(async (req, res) => {
  const attempt = await Attempt.findById(req.params.id);
  if (!attempt) throw new AppError('Attempt not found', 404);
  assertAttemptReadAccess({ attempt, req, allowUploader: false });
  const quiz = await Quiz.findById(attempt.quizId);
  if (!quiz) throw new AppError('Quiz not found', 404);
  await assertMarketplaceQuizAccess(quiz, req.user);
  if (quiz.isRestricted && String(quiz.uploader) !== String(req.user?._id)) throw new AppError('Quiz is restricted', 403);
  const questions = await questionsForAttempt(attempt.quizId, attempt);
  res.json({ success: true, data: { questions: sanitizeQuestionsForClient(questions), contentRevision: attempt.contentRevision || 1 } });
});
