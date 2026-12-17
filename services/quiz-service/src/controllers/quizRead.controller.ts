import type { FilterQuery, Types } from 'mongoose';
import Quiz, { type QuizFields } from '../models/Quiz.model.js';
import Attempt from '../models/Attempt.model.js';
import User from '../models/User.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { resolveQuizDoc, assertQuizReadAccess, canManageQuiz } from '../services/quiz/quizAccess.js';
import { getQuizQuestionsSorted } from '../services/quiz/draftPersistence.js';
import { sanitizeQuestionsForClient } from '../services/quiz/quizQuestionView.js';
import { clampPagination, normalizeDifficulty } from '../services/quiz/authoringInput.js';
import { decorateQuizzesForViewer } from '../services/social/activity.service.js';
import { buildMyQuizzesFilter, getMyQuizzesSort } from '../domain/services/MyQuizzesQuery.js';

export const getQuizByCode = catchAsync(async (req, res, next) => {
  const code = req.params.quizCode;
  const quiz = await resolveQuizDoc(code, { populateUploader: true });

  if (!quiz) {
    return next(new AppError('Quiz not found for the specified code', 404));
  }

  await assertQuizReadAccess(quiz, req);

  const [decorated] = await decorateQuizzesForViewer([quiz], req.user?._id);
  const finalQuiz = decorated || quiz;

  res.json({
    success: true,
    data: {
      quiz: finalQuiz,
    },
  });
});

export const getQuiz = catchAsync(async (req, res, next) => {
  const quizId = req.params.id;
  // Re-read policy on every detail request. Admin changes bypass this cache.
  const quiz = await resolveQuizDoc(quizId, { populateUploader: true });

  if (!quiz) {
    return next(new AppError('Quiz not found', 404));
  }

  await assertQuizReadAccess(quiz, req);

  const [decorated] = await decorateQuizzesForViewer([quiz], req.user?._id);
  const attemptCount = canManageQuiz(quiz, req.user) ? await Attempt.countDocuments({ quizId: quiz._id }) : undefined;
  const finalQuiz = attemptCount === undefined ? decorated || quiz : {
    ...(decorated || quiz.toObject()),
    attemptCount,
    editableQuestions: attemptCount === 0,
  };

  res.json({
    success: true,
    data: {
      quiz: finalQuiz,
    },
  });
});

const integrationQuizFields = 'title description category difficulty tags questionCount visibility updatedAt';
const ownedIntegrationQuiz = (userId: Types.ObjectId): FilterQuery<QuizFields> => ({
  uploader: userId, isChallenge: { $ne: true }, isRestricted: { $ne: true },
  'metadata.savedAsDraft': { $ne: true }, contentKind: { $in: ['quiz', null] },
});

export const getIntegrationQuiz = catchAsync(async (req, res) => {
  if (!req.user) throw new AppError('Not authorized', 401);
  const quiz = await Quiz.findOne({ _id: req.params.id, ...ownedIntegrationQuiz(req.user._id) }).select(integrationQuizFields).lean();
  if (!quiz) throw new AppError('Quiz not found', 404);
  res.json({ success: true, data: { quiz } });
});

export const getQuizQuestions = catchAsync(async (req, res, next) => {
  const quiz = await resolveQuizDoc(req.params.id);

  if (!quiz) {
    return next(new AppError('Quiz not found', 404));
  }

  await assertQuizReadAccess(quiz, req);

  const rawQuestions = await getQuizQuestionsSorted(quiz._id);

  const isOwner = canManageQuiz(quiz, req.user);
  const isChallenge = Boolean(quiz.isChallenge);
  const deadlinePassed = quiz.deadlineAt ? new Date() >= new Date(quiz.deadlineAt) : false;

  const questions = sanitizeQuestionsForClient(rawQuestions, {
    isOwner,
    isChallenge,
    deadlinePassed,
  });

  res.json({
    success: true,
    data: {
      questions,
      total: quiz.questionCount,
    },
  });
});

export const getMyQuizzes = catchAsync(async (req, res) => {
  if (!req.user) {
    return res.json({
      success: true,
      data: {
        quizzes: [],
        pagination: {
          total: 0,
          page: 1,
          limit: 50,
          pages: 1,
          hasMore: false,
          hasNext: false,
          hasPrev: false,
        },
      },
    });
  }

  const { page, limit, skip } = clampPagination(req.query);
  const includeDrafts = req.query.includeDrafts === 'true';
  const search = String(req.query.search || req.query.q || '').trim().slice(0, 100);
  const requestedVisibility = String(req.query.visibility || '');
  const visibility = requestedVisibility === 'public' || requestedVisibility === 'private' || requestedVisibility === 'unlisted'
    ? requestedVisibility : undefined;
  if (requestedVisibility && !visibility) throw new AppError('Invalid quiz visibility filter', 400);
  const filter = buildMyQuizzesFilter(
    req.user._id,
    includeDrafts,
    search,
    visibility
  );
  const sort = getMyQuizzesSort(String(req.query.sortBy || 'newest'));

  if (req.query.scope === 'integration') {
    const owned = ownedIntegrationQuiz(req.user._id);
    const [quizzes, total] = await Promise.all([
      Quiz.find(owned).select(integrationQuizFields).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      Quiz.countDocuments(owned),
    ]);
    return res.json({ success: true, data: {
      quizzes, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    } });
  }

  if (req.query.scope === 'studio') {
    const published = {
      uploader: req.user._id,
      'metadata.savedAsDraft': { $ne: true },
      challengeStatus: { $nin: ['draft', 'publishing'] },
    };
    const [quizzes, total] = await Promise.all([
      Quiz.find(published).select('_id title category isChallenge contentKind likeCount commentCount shareCount publishedAt')
        .sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      Quiz.countDocuments(published),
    ]);
    return res.set('Cache-Control', 'private, no-store').json({ success: true, data: {
      quizzes, pagination: { pages: Math.max(1, Math.ceil(total / limit)) },
    } });
  }

  const [rawQuizzes, total, draftsCount] = await Promise.all([
    Quiz.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('uploader', 'name username avatar bio followersCount quizCount')
      .lean(),
    Quiz.countDocuments(filter),
    Quiz.countDocuments({ uploader: req.user._id, 'metadata.savedAsDraft': true }),
  ]);

  const quizzes = await decorateQuizzesForViewer(rawQuizzes, req.user._id);
  const totalPages = Math.ceil(total / limit) || 1;

  res.set('Cache-Control', 'private, no-store').json({
    success: true,
    data: {
      quizzes,
      draftsCount,
      pagination: {
        total,
        page,
        limit,
        pages: totalPages,
        hasMore: page < totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    },
  });
});

export const listQuizzes = catchAsync(async (req, res) => {
  const { page, limit, skip } = clampPagination(req.query);
  const publicOnly = req.query.publicOnly === 'true' || req.query.scope === 'public';
  const mineOnly = req.query.mine === 'true' || req.query.scope === 'mine' || req.query.scope === 'my';
  const canonicalPublic = {
    visibility: { $ne: 'private' },
    $or: [{ visibility: 'public' }, { isPublic: true }],
    accessType: { $ne: 'invite_only' },
    $nor: [{ isChallenge: true, challengeStatus: { $in: ['draft', 'publishing'] } }],
    'metadata.savedAsDraft': { $ne: true },
    isRestricted: { $ne: true },
  };

  let visibilityFilter: FilterQuery<QuizFields>;
  if (mineOnly) {
    if (!req.user) {
      throw new AppError('Authentication required to view your quizzes', 401);
    }
    visibilityFilter = { uploader: req.user._id };
  } else if (publicOnly || !req.user) {
    visibilityFilter = canonicalPublic;
  } else {
    visibilityFilter = { $or: [canonicalPublic, { uploader: req.user._id }] };
  }

  const andFilters = [visibilityFilter];
  const search = String(req.query.search || req.query.q || '').trim();
  const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  if (search) {
    const searchRegex = new RegExp(escapedSearch, 'i');
    const matchingUsers = await User.find({
      $or: [
        { username: searchRegex },
        { name: searchRegex },
      ],
    })
      .select('_id')
      .limit(50)
      .lean();

    andFilters.push({
      $or: [
        { title: searchRegex },
        { description: searchRegex },
        { category: searchRegex },
        { tags: searchRegex },
        { uploader: { $in: matchingUsers.map((user) => user._id) } },
      ],
    });
  }

  if (req.query.category && String(req.query.category).trim().toLowerCase() !== 'all') {
    andFilters.push({ category: String(req.query.category).trim() });
  }

  if (req.query.difficulty) {
    const rawDiff = String(req.query.difficulty).trim().toLowerCase();
    if (rawDiff !== 'all' && rawDiff !== 'all levels') {
      andFilters.push({ difficulty: normalizeDifficulty(req.query.difficulty) });
    }
  }

  const filter = andFilters.length === 1 ? visibilityFilter : { $and: andFilters };

  let sort: Record<string, 1 | -1> = { createdAt: -1 };
  const sortKey = String(req.query.sort || '').trim().toLowerCase();
  if (sortKey === 'popular') {
    sort = { likeCount: -1, totalAttempts: -1, avgScore: -1, createdAt: -1 };
  } else if (sortKey === 'top' || sortKey === 'rating') {
    sort = { avgScore: -1, totalAttempts: -1, likeCount: -1, createdAt: -1 };
  } else if (sortKey === 'newest' || sortKey === 'recent') {
    sort = { createdAt: -1 };
  } else if (sortKey === 'oldest') {
    sort = { createdAt: 1 };
  } else if (sortKey === 'questions') {
    sort = { questionCount: -1, createdAt: -1 };
  } else if (sortKey === 'title' || sortKey === 'alphabetical') {
    sort = { title: 1, createdAt: -1 };
  } else if (sortKey === 'active') {
    sort = { lastSocialActivityAt: -1, createdAt: -1 };
  }

  const uploader = { path: 'uploader', select: 'name username avatar bio followersCount quizCount', options: { lean: true } };
  const pageQuery = sort.avgScore
    ? Quiz.aggregate<QuizFields & { _id: Types.ObjectId }>([
      { $match: filter },
      { $set: { avgScore: { $cond: [
        { $and: [{ $eq: ['$isChallenge', true] }, { $or: [
          { $ne: [{ $type: '$deadlineAt' }, 'date'] }, { $gt: ['$deadlineAt', '$$NOW'] },
        ] }] },
        0,
        '$avgScore',
      ] } } },
      { $sort: sort }, { $skip: skip }, { $limit: limit },
    ]).then(rows => Quiz.populate(rows, uploader))
    : Quiz.find(filter).sort(sort).skip(skip).limit(limit).populate(uploader).lean();
  const [quizzes, total] = await Promise.all([pageQuery, Quiz.countDocuments(filter)]);

  const decoratedQuizzes = await decorateQuizzesForViewer(quizzes, req.user?._id);
  const totalPages = Math.ceil(total / limit) || 1;

  res.json({
    success: true,
    data: {
      quizzes: decoratedQuizzes,
      pagination: {
        total,
        page,
        limit,
        pages: totalPages,
        hasMore: page < totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    },
  });
});
