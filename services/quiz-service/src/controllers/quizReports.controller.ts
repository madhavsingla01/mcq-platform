import mongoose, { type FilterQuery } from 'mongoose';
import Attempt, { type AttemptFields } from '../models/Attempt.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { assertQuizReadAccess, ownsQuiz, resolveQuizDoc } from '../services/quiz/quizAccess.js';
import { buildQuizAnalytics } from '../services/quiz/quizAnalytics.js';
import { getQuizQuestionsSorted } from '../services/quiz/draftPersistence.js';
import { RankingService, type RankedAttempt, type RankedParticipant } from '../domain/services/RankingService.js';
import memoryCache from '../services/cache/cache.service.js';
import env from '../config/env.js';
import { isRecord } from '../utils/requestValues.js';

export const sanitizeAttemptForClient = (attemptDoc: unknown, { isOwner = false, isChallenge = false, deadlinePassed = false, allowReview = true } = {}) => {
  if (!attemptDoc) return null;
  const attempt = attemptDoc instanceof mongoose.Document
    ? attemptDoc.toObject<Record<string, unknown>>()
    : isRecord(attemptDoc) ? { ...attemptDoc } : {};
  delete attempt.questionSnapshot;
  delete attempt.sessionId;
  delete attempt.analyticsSource;
  delete attempt.analyticsStartDevice;
  delete attempt.analyticsPublicBenchmark;
  delete attempt.analyticsFollowerStatus;
  const isCompleted = attempt.status === 'completed';
  const revealChallengeResults = isChallenge && deadlinePassed;
  const canRevealFullAnswers = isChallenge ? revealChallengeResults : isCompleted && (allowReview || isOwner);

  if (Array.isArray(attempt.answers)) {
    attempt.answers = attempt.answers.map((answer: unknown) => {
      const sanitized = isRecord(answer) ? { ...answer } : {};

      if (!canRevealFullAnswers) {
        delete sanitized.correctOptionId;
      }

      if (isChallenge && !deadlinePassed) {
        sanitized.isCorrect = false;
        sanitized.marksAwarded = 0;
      } else if (!canRevealFullAnswers && !(attempt.instantFeedback && !isCompleted && sanitized.isLocked)) {
        sanitized.isCorrect = false;
        sanitized.marksAwarded = 0;
      }

      return sanitized;
    });
  }

  if (isChallenge && !deadlinePassed) {
    attempt.score = null;
    attempt.percentage = null;
    attempt.correctCount = null;
    attempt.wrongCount = null;
    attempt.unansweredCount = null;
    if (attempt.analytics) {
      attempt.analytics = null;
    }
  }

  return attempt;
};

export const getQuizAnalytics = catchAsync(async (req, res, next) => {
  const quiz = await resolveQuizDoc(req.params.id);

  if (!quiz) {
    return next(new AppError('Quiz not found', 404));
  }

  await assertQuizReadAccess(quiz, req);

  if (quiz.isChallenge && !(quiz.deadlineAt && new Date(quiz.deadlineAt) <= new Date())) {
    return next(new AppError('Challenge results are sealed until the deadline', 403));
  }

  const [questions, attempts] = await Promise.all([
    getQuizQuestionsSorted(quiz._id),
    Attempt.find({ quizId: quiz._id, status: 'completed' })
      .select('status score percentage totalTime totalTimeMs isQuickMode answers analytics completedAt createdAt')
      .sort({ createdAt: -1 })
      .limit(1000)
      .lean(),
  ]);
  const analytics = buildQuizAnalytics({ questions, attempts });

  res.json({
    success: true,
    data: {
      quiz,
      analytics,
    },
  });
});

export const getQuizAttempts = catchAsync(async (req, res, next) => {
  const quizId = req.params.id;
  const page = Number.parseInt(String(req.query.page), 10) || 1;
  const limit = Number.parseInt(String(req.query.limit), 10) || 10;
  const skip = (page - 1) * limit;

  if (!req.user) {
    return next(new AppError('Not authorized', 401));
  }

  const quiz = await resolveQuizDoc(quizId);

  if (!quiz) {
    return next(new AppError('Quiz not found', 404));
  }

  await assertQuizReadAccess(quiz, req);
  const deadlinePassed = quiz.deadlineAt ? new Date() >= quiz.deadlineAt : false;
  if (quiz.isChallenge && !deadlinePassed) {
    return res.json({
      success: true,
      data: { attempts: [], pagination: { total: 0, page, limit, pages: 0 }, quarantined: true },
    });
  }

  const matchCondition: FilterQuery<AttemptFields> = {
    quizId: quiz._id,
    status: 'completed',
  };

  const isOwner = ownsQuiz(quiz, req.user);
  if (!isOwner) {
    matchCondition.userId = req.user._id;
  }

  const sortOption: Record<string, 1 | -1> = {};
  const { sortBy } = req.query;

  if (sortBy === 'highest') {
    sortOption.score = -1;
  } else if (sortBy === 'lowest') {
    sortOption.score = 1;
  } else {
    sortOption.createdAt = -1;
  }

  const attempts = await Attempt.find(matchCondition)
    .sort(sortOption)
    .skip(skip)
    .limit(limit);

  const total = await Attempt.countDocuments(matchCondition);
  res.json({
    success: true,
    data: {
      attempts: attempts.map(attempt => sanitizeAttemptForClient(attempt, {
        isChallenge: quiz.isChallenge, deadlinePassed, allowReview: quiz.settings?.allowReview !== false,
        isOwner,
      })),
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    },
  });
});

export const calculateDenseLeaderboard = (attempts: readonly RankedAttempt[]) => {
  return RankingService.calculateRankings(attempts, 'competition');
};

export const getChallengeLeaderboard = catchAsync(async (req, res, next) => {
  const quiz = await resolveQuizDoc(req.params.id);

  if (!quiz) {
    return next(new AppError('Quiz not found', 404));
  }

  await assertQuizReadAccess(quiz, req);

  const isChallenge = Boolean(quiz.isChallenge);
  const now = new Date();
  const deadlinePassed = quiz.deadlineAt ? now >= new Date(quiz.deadlineAt) : false;

  const participantCount = await Attempt.countDocuments({
    quizId: quiz._id,
    isPractice: { $ne: true },
  });

  // Before deadline, display ONLY participant count; hide identities, scores, and ranks
  if (isChallenge && !deadlinePassed) {
    return res.json({
      success: true,
      data: {
        isChallenge: true,
        deadlinePassed: false,
        deadlineAt: quiz.deadlineAt,
        participantCount,
        leaderboard: [],
        message: 'Leaderboard and ranks are quarantined until the finalization deadline.',
      },
    });
  }

  const cacheKey = `leaderboard:${quiz._id}`;
  const cached = memoryCache.get(cacheKey);
  if (cached) {
    return res.json({
      success: true,
      data: cached,
    });
  }

  const completedAttempts = await Attempt.find({
    quizId: quiz._id,
    status: 'completed',
    isPractice: { $ne: true },
  })
    .select('userId score totalMarks totalTime totalTimeMs percentage completedAt updatedAt isPractice')
    .sort({ score: -1, totalTimeMs: 1, completedAt: 1 })
    .limit(100)
    .populate<{ userId: RankedParticipant | null }>('userId', 'name username avatar')
    .lean();

  const rankedLeaderboard = calculateDenseLeaderboard(completedAttempts);

  const payload = {
    isChallenge,
    deadlinePassed: isChallenge ? true : null,
    deadlineAt: quiz.deadlineAt || null,
    participantCount,
    leaderboard: rankedLeaderboard,
  };

  // Cache leaderboard for 15s to withstand heavy concurrent contest traffic
  memoryCache.set(cacheKey, payload, env.CACHE_SHORT_TTL_MS);

  res.json({
    success: true,
    data: payload,
  });
});
