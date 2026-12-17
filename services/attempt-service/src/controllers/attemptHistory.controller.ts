import type { FilterQuery } from 'mongoose';
import Attempt from '../models/Attempt.model.js';
import type { AttemptFields } from '../models/Attempt.model.js';
import type { QuizFields } from '../models/Quiz.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { requireAttemptActor } from '../middleware/auth.middleware.js';
import { sanitizeAttemptForClient } from '../services/quiz/attemptVisibility.js';
import { getRequestSessionId } from '../utils/attemptSession.js';
import { cookiesFrom } from '../utils/requestValues.js';

type HistoryQuiz = Pick<QuizFields, 'title' | 'thumbnail' | 'questionCount' | 'settings' | 'isChallenge' | 'deadlineAt'>;

function pageNumber(value: unknown, fallback: number): number {
  return typeof value === 'string' ? Number.parseInt(value, 10) || fallback : fallback;
}

/** GET /api/v1/attempts/in-progress */
export const getInProgressAttempts = catchAsync(async (req, res) => {
  const { _id: userId } = requireAttemptActor(req);
  const limit = Math.min(pageNumber(req.query.limit, 10), 50);
  const attempts = await Attempt.find({
    userId,
    completed: false,
    status: 'in_progress',
    dismissedFromContinueAt: null,
  })
    .sort({ updatedAt: -1 })
    .limit(limit)
    .populate<{ quizId: HistoryQuiz | null }>('quizId', 'title thumbnail questionCount settings isChallenge deadlineAt')
    .lean();

  res.status(200).json({
    success: true,
    data: {
      attempts: attempts.flatMap(attempt => attempt.quizId
        ? [sanitizeAttemptForClient(attempt, { isChallenge: attempt.quizId.isChallenge })] : []),
    },
  });
});

/** Hide an owned attempt from Continue Solving without changing its progress. */
export const dismissFromContinue = catchAsync(async (req, res) => {
  const attemptId = req.params.id;
  if (!attemptId) throw new AppError('Invalid id', 400);
  const { _id: userId } = requireAttemptActor(req);
  const result = await Attempt.updateOne(
    { _id: attemptId, userId, completed: false, status: 'in_progress' },
    { $set: { dismissedFromContinueAt: new Date() } },
  );
  if (!result.matchedCount) throw new AppError('In-progress attempt not found', 404);
  res.status(200).json({ success: true, data: { attemptId, dismissedFromContinue: true } });
});

/** GET /api/v1/attempts */
export const getUserAttempts = catchAsync(async (req, res) => {
  const page = Math.max(1, pageNumber(req.query.page, 1));
  const limit = Math.min(100, Math.max(1, pageNumber(req.query.limit, 20)));
  const skip = (page - 1) * limit;
  const filter: FilterQuery<AttemptFields> = {};

  if (req.user) {
    filter.userId = req.user._id;
  } else {
    const cookie = cookiesFrom(req).guestSessionId;
    const guestSessionId = getRequestSessionId(req) || (typeof cookie === 'string' ? cookie : null);
    if (!guestSessionId) {
      return res.status(200).json({ success: true, data: [], pagination: { total: 0, page, pages: 0, limit } });
    }
    filter.sessionId = guestSessionId;
    filter.userId = null;
  }

  const [total, attempts] = await Promise.all([
    Attempt.countDocuments(filter),
    Attempt.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate<{ quizId: HistoryQuiz | null }>('quizId', 'title questionCount settings isChallenge deadlineAt')
      .lean(),
  ]);

  res.status(200).json({
    success: true,
    data: attempts.map(attempt => sanitizeAttemptForClient(attempt, {
      isChallenge: !attempt.quizId || attempt.quizId.isChallenge,
      deadlinePassed: attempt.quizId?.deadlineAt ? Date.now() >= new Date(attempt.quizId.deadlineAt).getTime() : false,
    })),
    pagination: { total, page, pages: Math.ceil(total / limit), limit },
  });
});

export const getSubmissionCalendar = catchAsync(async (req, res) => {
  const { _id: userId } = requireAttemptActor(req);
  const end = new Date();
  end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 363);
  const days = await Attempt.aggregate<{ _id: string; count: number }>([
    { $match: { userId, status: 'completed', completedAt: { $gte: start, $lte: new Date() } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$completedAt', timezone: 'UTC' } }, count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ]);
  res.set('Cache-Control', 'private, no-store').json({
    success: true,
    data: {
      start: start.toISOString().slice(0, 10),
      end: end.toISOString().slice(0, 10),
      days: days.map(({ _id, count }) => ({ date: _id, count })),
    },
  });
});
