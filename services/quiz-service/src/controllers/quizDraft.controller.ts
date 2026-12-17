import type { Request } from 'express';
import type { FilterQuery, SortOrder, Types } from 'mongoose';
import { assertPublishedQuestion } from '../domain/services/PublishedQuestionPolicy.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import Question from '../models/Question.model.js';
import Quiz, { type QuizFields } from '../models/Quiz.model.js';
import {
  assertExpectedVersion,
  clampPagination,
  getDraftReadiness,
  getQuizTotalMarks,
  normalizeCoverReference,
  normalizeDifficulty,
  normalizeManualQuestion,
  normalizeQuizSections,
  normalizeVisibility,
} from '../services/quiz/authoringInput.js';
import {
  replaceDraftQuestions,
  safeRecordQuizRevision,
  syncUserPublicQuizCount,
  withDraftWrite,
  type QuizDocument,
} from '../services/quiz/draftPersistence.js';
import { validateQuestionMedia } from '../services/questionMedia.service.js';
import { createQuizPublishedActivity } from '../services/social/activity.service.js';
import { isRecord } from '../utils/requestValues.js';

type StoredDraft = QuizFields & { _id: Types.ObjectId; draftData?: unknown; challengeCode?: unknown };

function draftOwner(req: Pick<Request, 'user'>) {
  if (!req.user) throw new AppError('Authentication required', 401);
  return req.user._id;
}

function draftBody(body: unknown): Record<string, unknown> {
  return isRecord(body) ? body : {};
}

function draftDeadline(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date || typeof value === 'number' || typeof value === 'string') return new Date(value);
  return new Date(Number(value));
}

function isSavedDraft(quiz: Pick<QuizFields, 'metadata' | 'challengeStatus'>) {
  return (isRecord(quiz.metadata) && quiz.metadata.savedAsDraft === true) || quiz.challengeStatus === 'draft';
}

// Keep this predicate consistent for integration reads and conditional writes.
const integrationDraftState: FilterQuery<QuizFields> = {
  isRestricted: { $ne: true },
  isPublic: { $ne: true },
  $or: [
    { isChallenge: { $ne: true }, visibility: 'private', 'metadata.savedAsDraft': true, contentKind: { $in: ['quiz', null] } },
    { isChallenge: true, challengeStatus: 'draft' },
    { isChallenge: true, challengeStatus: { $in: [null, 'active'] }, 'metadata.savedAsDraft': true },
  ],
};

function integrationDraftFilter(req: Pick<Request, 'query'>): FilterQuery<QuizFields> {
  if (req.query.scope !== 'integration') return {};
  return {
    ...integrationDraftState,
    ...(req.query.kind === 'quiz' ? { isChallenge: { $ne: true } }
      : req.query.kind === 'challenge' ? { isChallenge: true } : {}),
  };
}

const quizDraftState: FilterQuery<QuizFields> = {
  isChallenge: { $ne: true }, isPublic: { $ne: true }, 'metadata.savedAsDraft': true,
};

export const getDrafts = catchAsync(async (req, res) => {
  if (!req.user) {
    return res.json({
      success: true,
      data: { drafts: [], pagination: { total: 0, page: 1, limit: 50, pages: 1 } },
    });
  }

  const { page, limit, skip } = clampPagination(req.query);
  const search = String(req.query.search || req.query.q || '').trim();
  const sortBy = req.query.sortBy || 'newest';

  const filter: FilterQuery<QuizFields> = {
    uploader: req.user._id,
    $or: [{ 'metadata.savedAsDraft': true }, { isChallenge: true, challengeStatus: 'draft' }],
    ...integrationDraftFilter(req),
  };

  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$and = [{ $or: [
      { title: regex },
      { category: regex },
      { tags: regex },
      { description: regex },
    ] }];
  }

  let sort: Record<string, SortOrder> = { updatedAt: -1, createdAt: -1, _id: -1 };
  if (sortBy === 'oldest') sort = { createdAt: 1 };
  else if (sortBy === 'title') sort = { title: 1 };
  else if (sortBy === 'questions') sort = { questionCount: -1 };

  const [rawDrafts, total] = await Promise.all([
    Quiz.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean<StoredDraft[]>(),
    Quiz.countDocuments(filter),
  ]);

  const drafts = rawDrafts.map(({ draftData, ...draft }) => {
    const legacyQuestions = isRecord(draftData) && Array.isArray(draftData.questions) ? draftData.questions : undefined;
    const questionCount = legacyQuestions?.length ?? draft.questionCount ?? 0;
    return {
      ...draft,
      questionCount,
      isDraft: true,
      readiness: getDraftReadiness({ ...draft, questionCount }),
      isReadyToPublish: questionCount >= 1 && Boolean(draft.title),
    };
  });

  const totalPages = Math.ceil(total / limit) || 1;

  res.json({
    success: true,
    data: {
      drafts,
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

export const getDraftById = catchAsync(async (req, res, next) => {
  const quiz = await Quiz.findOne({
    _id: req.params.id,
    uploader: draftOwner(req),
    ...integrationDraftFilter(req),
  }).lean<StoredDraft | null>();

  if (!quiz) {
    return next(new AppError('Draft not found or unauthorized', 404));
  }

  if (req.query.scope === 'integration' && req.query.summary === 'true') {
    const { draftData, ...draft } = quiz;
    const legacyQuestions = isRecord(draftData) && Array.isArray(draftData.questions) ? draftData.questions : undefined;
    return res.json({ success: true, data: { draft: {
      ...draft,
      questionCount: legacyQuestions?.length ?? draft.questionCount,
    } } });
  }

  const { draftData, ...draft } = quiz;
  const challengeDraft = draft.isChallenge && draft.challengeStatus === 'draft' && isRecord(draftData) ? draftData : null;
  const legacyQuestions = Array.isArray(challengeDraft?.questions) ? challengeDraft.questions : undefined;
  const questions = legacyQuestions ?? await Question.find({ quizId: quiz._id })
    .sort({ orderIndex: 1, questionNumber: 1 })
    .lean();

  res.json({
    success: true,
    data: {
      draft: {
        ...draft,
        ...challengeDraft,
        questions,
      },
    },
  });
});

export const updateDraft = catchAsync(async (req, res, next) => {
  const quiz = await Quiz.findOne({
    _id: req.params.id,
    uploader: draftOwner(req),
    ...integrationDraftFilter(req),
  });

  if (!quiz) {
    return next(new AppError('Draft not found or unauthorized', 404));
  }

  const body = draftBody(req.body);
  assertExpectedVersion(quiz, body.expectedVersion);

  if (req.query.scope === 'integration' && quiz.isChallenge) {
    throw new AppError('Use the competition draft operation for this challenge', 400);
  }

  const questions = Array.isArray(body.questions) ? await validateQuestionMedia(body.questions, req, { draft: true }) : undefined;

  const {
    title,
    description,
    category,
    difficulty,
    thumbnail,
    tags,
    settings,
    builderMode,
    contentKind,
    isChallenge,
    durationMinutes,
    deadlineAt,
    accessType,
    inviteAccessType,
    metadata,
  } = body;

  if (title !== undefined) quiz.title = String(title).trim().slice(0, 70);
  if (description !== undefined) quiz.description = String(description).trim();
  if (category !== undefined) quiz.category = String(category).trim() || 'General';
  if (difficulty !== undefined) quiz.difficulty = normalizeDifficulty(difficulty);
  if (thumbnail !== undefined) {
    const thumbStr = typeof thumbnail === 'string' ? thumbnail.trim() : isRecord(thumbnail) ? thumbnail.url : '';
    if (thumbStr && thumbStr !== '[object Object]') {
      quiz.set('thumbnail', thumbStr);
    } else if (thumbnail === '') {
      quiz.thumbnail = '';
    }
  }
  if (Array.isArray(tags)) quiz.tags = tags.map((t) => String(t).trim()).filter(Boolean);
  if (Array.isArray(body.sections)) quiz.sections = normalizeQuizSections(body.sections);
  if (builderMode) quiz.set('builderMode', builderMode);
  if (contentKind) quiz.set('contentKind', contentKind);
  if (typeof isChallenge === 'boolean') quiz.isChallenge = isChallenge;
  if (durationMinutes !== undefined) quiz.durationMinutes = Number(durationMinutes) || 0;
  if (deadlineAt !== undefined) quiz.deadlineAt = draftDeadline(deadlineAt);
  if (accessType !== undefined) quiz.accessType = accessType === 'invite_only' ? 'invite_only' : 'public';
  if (inviteAccessType !== undefined) {
    quiz.inviteAccessType = inviteAccessType === 'invitation' || inviteAccessType === 'approval' ? inviteAccessType : null;
  }
  if (quiz.isChallenge) {
    if ((questions?.length ?? quiz.questionCount) > 10) {
      return next(new AppError('Challenges cannot have more than 10 questions.', 400));
    }
    quiz.visibility = 'private';
    quiz.isPublic = false;
    quiz.challengeStatus = 'draft';
  }

  if (isRecord(settings)) {
    quiz.set('settings', {
      ...quiz.toObject().settings,
      ...settings,
    });
  }

  quiz.metadata = {
    ...draftBody(quiz.metadata),
    ...draftBody(metadata),
    savedAsDraft: true,
    lastAutosavedAt: new Date(),
  };

  await withDraftWrite(
    quiz,
    async () => {
      if (questions) await replaceDraftQuestions(quiz, questions);
      else await quiz.save();
    },
    req.query.scope === 'integration' ? { ...quizDraftState, ...integrationDraftFilter(req) } : {},
  );

  await safeRecordQuizRevision(
    quiz,
    null,
    req,
    body.isAutosave === true ? 'autosave' : 'manual_draft'
  );

  res.json({
    success: true,
    message: 'Draft updated successfully',
    data: {
      draft: quiz,
    },
  });
});

async function validateQuizPublication(quiz: QuizDocument, req: Parameters<typeof validateQuestionMedia>[1]) {
  const questions = await Question.find({ quizId: quiz._id }).sort({ orderIndex: 1, questionNumber: 1 });
  if (!questions || questions.length === 0) {
    throw new AppError('Cannot publish an empty draft. Please add at least 1 question.', 400);
  }

  if (quiz.isChallenge) {
    if (questions.length > 10) {
      throw new AppError('Challenges cannot have more than 10 questions.', 400);
    }
    if (!Number.isFinite(Number(quiz.durationMinutes)) || Number(quiz.durationMinutes) <= 0) {
      throw new AppError('Challenges require a valid duration in minutes.', 400);
    }
    if (!quiz.deadlineAt || Number.isNaN(new Date(quiz.deadlineAt).getTime()) || new Date(quiz.deadlineAt) <= new Date()) {
      throw new AppError('Challenges require a valid future deadline.', 400);
    }
  }

  for (const q of questions) {
    assertPublishedQuestion(q);
  }

  await validateQuestionMedia(questions.map(q => q.toObject()), req);
}

export const validateIntegrationQuizDraft = catchAsync(async (req, res) => {
  const quiz = await Quiz.findOne({
    _id: req.params.id, uploader: draftOwner(req), ...integrationDraftState, isChallenge: { $ne: true },
  });
  if (!quiz) throw new AppError('Draft not found', 404);

  await validateQuizPublication(quiz, req);
  res.json({ success: true, data: { valid: true } });
});

export const appendIntegrationQuizQuestions = catchAsync(async (req, res) => {
  const quiz = await Quiz.findOne({
    _id: req.params.id, uploader: draftOwner(req), ...integrationDraftState, isChallenge: { $ne: true },
  });
  if (!quiz) throw new AppError('Draft not found', 404);
  const input = draftBody(req.body).questions;
  if (!Array.isArray(input) || !input.length || input.length > 10) {
    throw new AppError('Provide 1 to 10 questions', 400);
  }

  const questions = await validateQuestionMedia(input, req, { draft: true });
  await withDraftWrite(quiz, async () => {
    const existing = await Question.find({ quizId: quiz._id }).select('questionNumber orderIndex marks').lean();
    if (existing.length + questions.length > 100) throw new AppError('A quiz draft supports at most 100 questions through the integration', 400);

    const highestNumber = existing.reduce((max, entry) => Math.max(max, entry.questionNumber || 0), 0);
    const highestOrder = existing.reduce((max, entry) => Math.max(max, entry.orderIndex ?? 0), -1);
    const additions = questions.map((question, index) => new Question({
      ...normalizeManualQuestion(question, index),
      quizId: quiz._id,
      questionNumber: highestNumber + index + 1,
      orderIndex: highestOrder + index + 1,
    }));
    quiz.questionCount = existing.length + additions.length;
    quiz.totalMarks = getQuizTotalMarks([...existing, ...additions]);
    quiz.metadata = { ...draftBody(quiz.metadata), lastAutosavedAt: new Date() };
    await quiz.validate();
    await Promise.all(additions.map(question => question.validate()));
    try {
      await Question.insertMany(additions);
      await quiz.save();
    } catch (error) {
      await Question.deleteMany({ _id: { $in: additions.map(question => question._id) }, quizId: quiz._id });
      throw error;
    }
  }, { ...integrationDraftState, isChallenge: { $ne: true } });
  res.json({ success: true, data: { draft: quiz } });
});

export const publishDraft = catchAsync(async (req, res) => {
  const quiz = await Quiz.findOne({
    _id: req.params.id,
    uploader: draftOwner(req),
  });

  if (!quiz) {
    throw new AppError('Draft not found or unauthorized', 404);
  }

  await withDraftWrite(quiz, async () => {
    await validateQuizPublication(quiz, req);

    const wasDraft = isSavedDraft(quiz);
    const now = new Date();
    if (wasDraft) quiz.publishedAt ??= now;
    const visibility = quiz.isChallenge
      ? quiz.accessType === 'invite_only' ? 'private' : 'public'
      : draftBody(req.body).visibility === 'private' ? 'private' : 'public';
    quiz.visibility = visibility;
    quiz.isPublic = visibility === 'public';
    if (quiz.isChallenge) quiz.challengeStatus = 'active';
    quiz.metadata = {
      ...draftBody(quiz.metadata),
      savedAsDraft: false,
      publishedAt: now,
    };

    await quiz.save();
  });

  await safeRecordQuizRevision(quiz, null, req, 'publish');

  if (quiz.visibility === 'public') {
    await syncUserPublicQuizCount(quiz.uploader);
    await createQuizPublishedActivity({ quiz, actorId: quiz.uploader });
  }

  res.json({
    success: true,
    message: 'Quiz published successfully!',
    data: {
      quiz,
    },
  });
});

export const duplicateDraft = catchAsync(async (req, res, next) => {
  const uploader = draftOwner(req);
  const original = await Quiz.findOne({
    _id: req.params.id,
    uploader,
  }).lean<StoredDraft | null>();

  if (!original) {
    return next(new AppError('Quiz or draft not found or unauthorized', 404));
  }

  const originalQuestions = await Question.find({ quizId: original._id }).lean();

  const { _id, createdAt, updatedAt, publishedAt, quizCode, challengeCode, totalAttempts, avgScore, ...rest } = original;

  const newQuiz = await Quiz.create({
    ...rest,
    title: `${original.title || 'Untitled'} (Copy)`.slice(0, 70),
    visibility: 'private',
    isPublic: false,
    totalAttempts: 0,
    avgScore: 0,
    metadata: {
      ...draftBody(original.metadata),
      savedAsDraft: true,
      duplicatedFrom: original._id,
      duplicatedAt: new Date(),
    },
    uploader,
  });

  if (originalQuestions.length > 0) {
    const clonedQuestions = originalQuestions.map((q) => {
      const { _id: qId, createdAt: qC, updatedAt: qU, ...qRest } = q;
      return {
        ...qRest,
        quizId: newQuiz._id,
      };
    });
    await Question.insertMany(clonedQuestions);
  }

  res.status(201).json({
    success: true,
    message: 'Draft duplicated successfully',
    data: {
      draft: newQuiz,
    },
  });
});

export const deleteDraft = catchAsync(async (req, res, next) => {
  const quiz = await Quiz.findOne({
    _id: req.params.id,
    uploader: draftOwner(req),
  });

  if (!quiz) {
    return next(new AppError('Draft not found or unauthorized', 404));
  }

  await Question.deleteMany({ quizId: quiz._id });
  await Quiz.findByIdAndDelete(quiz._id);

  res.json({
    success: true,
    message: 'Draft discarded successfully',
    data: null,
  });
});

export const saveManualDraft = catchAsync(async (req, res, next) => {
  const body = draftBody(req.body);
  const questions = Array.isArray(body.questions)
    ? await validateQuestionMedia(body.questions, req, { draft: body.isDraft === true })
    : undefined;
  const { title, description, isDraft, builderMode = 'exam', contentKind = 'quiz', metadata } = body;
  const rawSettings = draftBody(body.settings);
  const allowedContentKinds: readonly QuizFields['contentKind'][] = ['quiz', 'form', 'coding', 'upload', 'rating', 'survey', 'universal'];
  const normalizedContentKind = allowedContentKinds.find(kind => kind === contentKind) ?? 'quiz';
  const effectiveDraft = normalizedContentKind === 'quiz' ? Boolean(isDraft) : true;
  const isChallenge = Boolean(body.isChallenge);

  if (!title) {
    return next(new AppError('title is required', 400));
  }
  
  if (!questions) {
    return next(new AppError('questions array is required', 400));
  }

  if (isChallenge && questions.length > 10) {
    return next(new AppError('Challenges cannot have more than 10 questions.', 400));
  }

  const durationMinutes = Number(body.durationMinutes ?? rawSettings.timeLimit ?? 0);
  const deadlineAt = draftDeadline(body.deadlineAt);
  const accessType = body.accessType === 'invite_only' ? 'invite_only' : 'public';
  const inviteAccessType = body.inviteAccessType === 'invitation' || body.inviteAccessType === 'approval'
    ? body.inviteAccessType
    : null;

  if (isChallenge && (!Number.isFinite(durationMinutes) || (body.durationMinutes !== undefined && durationMinutes < 0))) {
    return next(new AppError('Challenge duration must be a valid non-negative number.', 400));
  }
  if (isChallenge && body.deadlineAt && Number.isNaN(deadlineAt?.getTime())) {
    return next(new AppError('Challenge deadline must be a valid date.', 400));
  }

  if (isChallenge && !effectiveDraft) {
    if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
      return next(new AppError('Challenges require a valid duration in minutes.', 400));
    }
    if (!deadlineAt || Number.isNaN(deadlineAt.getTime()) || deadlineAt <= new Date()) {
      return next(new AppError('Challenges require a valid future deadline.', 400));
    }
    const invalidQuestion = questions.find((question) => {
      const questionType = question.questionType || question.type || 'multiple_choice';
      if (questionType === 'short_answer') return !String(question.correctAnswer || '').trim();
      const options = Array.isArray(question.options) ? question.options : [];
      const answer = Array.isArray(question.correctAnswer)
        ? question.correctAnswer.length > 0
        : Boolean(String(question.correctAnswer || '').trim());
      return options.length < 2 || !answer && !options.some(option => isRecord(option) && option.isCorrect === true);
    });
    if (invalidQuestion) {
      return next(new AppError('Every published challenge question needs valid options and a correct answer.', 400));
    }
  }

  if (!effectiveDraft && !isChallenge) {
    const unsupportedIndex = questions.findIndex((q) => {
      const questionType = q.questionType || q.type || 'multiple_choice';
      return typeof questionType !== 'string' || !['multiple_choice', 'dropdown', 'checkboxes', 'short_answer'].includes(questionType);
    });

    if (unsupportedIndex !== -1) {
      return next(new AppError(`Question ${unsupportedIndex + 1}: choose a supported quiz question type.`, 400));
    }

    for (const [index, input] of questions.entries()) {
      const question = normalizeManualQuestion(input, index);
      if (question.questionType === 'short_answer') {
        if (typeof question.correctAnswer !== 'string' || !question.correctAnswer.trim()) {
          return next(new AppError(`Question ${index + 1}: enter the expected answer.`, 400));
        }
        continue;
      }
      if (question.options.length < 2) {
        return next(new AppError(`Question ${index + 1}: add at least two answer choices.`, 400));
      }
      const answers = Array.isArray(question.correctAnswer) ? question.correctAnswer : [question.correctAnswer];
      const labels = new Set(question.options.map(option => option.label.toUpperCase()));
      if (!answers.length || answers.some(answer => typeof answer !== 'string' || !labels.has(answer.trim().toUpperCase()))) {
        return next(new AppError(`Question ${index + 1}: mark the correct answer.`, 400));
      }
    }
  }

  if (!effectiveDraft) {
    for (const [index, question] of questions.entries()) assertPublishedQuestion(normalizeManualQuestion(question, index));
  }

  const visibility = effectiveDraft
    ? 'private'
    : isChallenge && accessType === 'invite_only'
      ? 'private'
      : normalizeVisibility(body.visibility, 'public');
  const uploader = draftOwner(req);

  // Support in-place draft update if draftId is supplied
  if (body.draftId) {
    const existingDraft = await Quiz.findOne({ _id: body.draftId, uploader });
    if (existingDraft) {
      assertExpectedVersion(existingDraft, body.expectedVersion);
      await withDraftWrite(existingDraft, async () => {
        const wasDraft = isSavedDraft(existingDraft);
        if (wasDraft && !effectiveDraft) existingDraft.publishedAt ??= new Date();
        existingDraft.title = String(title || 'Untitled Quiz').trim().slice(0, 70);
        existingDraft.set('description', description || '');
        if (body.thumbnail !== undefined || body.coverUrl !== undefined) {
          existingDraft.thumbnail = normalizeCoverReference(body.thumbnail || body.coverUrl);
        }
        existingDraft.tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : [];
        if (Array.isArray(body.sections)) existingDraft.sections = normalizeQuizSections(body.sections);
        existingDraft.category = String(body.category || 'General').trim() || 'General';
        existingDraft.difficulty = normalizeDifficulty(body.difficulty);
        existingDraft.isChallenge = isChallenge;
        existingDraft.deadlineAt = isChallenge ? deadlineAt : null;
        existingDraft.durationMinutes = isChallenge ? durationMinutes : 0;
        existingDraft.accessType = isChallenge ? accessType : 'public';
        existingDraft.inviteAccessType = isChallenge ? inviteAccessType : null;
        existingDraft.challengeStatus = isChallenge
          ? (effectiveDraft ? 'draft' : 'active')
          : 'active';
        existingDraft.set('settings', {
          ...existingDraft.toObject().settings,
          ...rawSettings,
        });
        existingDraft.visibility = visibility;
        existingDraft.isPublic = visibility === 'public';
        existingDraft.metadata = {
          ...draftBody(existingDraft.metadata),
          ...draftBody(metadata),
          savedAsDraft: effectiveDraft,
          lastAutosavedAt: new Date(),
        };
        await replaceDraftQuestions(existingDraft, questions);
      });

      await safeRecordQuizRevision(
        existingDraft,
        null,
        req,
        effectiveDraft ? (body.isAutosave === true ? 'autosave' : 'manual_draft') : 'publish'
      );

      await syncUserPublicQuizCount(uploader);
      if (!effectiveDraft && existingDraft.visibility === 'public') {
        await createQuizPublishedActivity({ quiz: existingDraft, actorId: uploader });
      }

      return res.status(200).json({
        success: true,
        data: {
          quizId: existingDraft._id,
          quiz: existingDraft,
        },
      });
    }
  }

  const requestedTimer = rawSettings.timerMode;
  const timerMode = requestedTimer === 'soft' || requestedTimer === 'strict' ? requestedTimer : 'none';

  const requestedThumbnail = normalizeCoverReference(body.thumbnail || body.coverUrl);

  const quiz = new Quiz({
    title: String(title || 'Untitled Quiz').trim().slice(0, 70),
    description: description || '',
    thumbnail: requestedThumbnail,
    tags: Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : [],
    category: String(body.category || 'General').trim() || 'General',
    difficulty: normalizeDifficulty(body.difficulty),
    visibility,
    isPublic: visibility === 'public',
    isChallenge,
    deadlineAt: isChallenge ? deadlineAt : null,
    durationMinutes: isChallenge ? durationMinutes : 0,
    accessType: isChallenge ? accessType : 'public',
    inviteAccessType: isChallenge ? inviteAccessType : null,
    challengeStatus: isChallenge && effectiveDraft ? 'draft' : 'active',
    publishedAt: effectiveDraft ? undefined : new Date(),
    contentKind: effectiveDraft ? normalizedContentKind : 'quiz',
    builderMode: String(builderMode || 'exam').trim() || 'exam',
    settings: {
      timeLimit: isChallenge
        ? durationMinutes
        : (timerMode === 'none'
          ? 0
          : Math.max(Number(rawSettings.timeLimit ?? body.timeLimit ?? durationMinutes ?? 0) || 0, 0)),
      timerMode: isChallenge ? 'strict' : timerMode,
      instantFeedback: isChallenge ? false : rawSettings.instantFeedback === true,
      shuffleQuestions: rawSettings.shuffleQuestions === true,
      shuffleOptions: rawSettings.shuffleOptions === true,
      showExplanation: rawSettings.showExplanation !== false,
      allowReview: isChallenge ? false : rawSettings.allowReview !== false,
    },
    metadata: {
      ...draftBody(metadata),
      createdWith: 'universal_builder',
      savedAsDraft: effectiveDraft,
    },
    uploader,
    questionCount: questions.length,
    totalMarks: questions.reduce((acc, question) => acc + (Number(question.marks) || 1), 0),
  });

  await replaceDraftQuestions(quiz, questions);

  await safeRecordQuizRevision(
    quiz,
    null,
    req,
    effectiveDraft ? (body.isAutosave === true ? 'autosave' : 'manual_draft') : 'publish'
  );

  if (!effectiveDraft && quiz.visibility === 'public') {
    await syncUserPublicQuizCount(uploader);
    await createQuizPublishedActivity({ quiz, actorId: uploader });
  }

  res.status(201).json({
    success: true,
    data: {
      quizId: quiz._id,
      quiz,
    }
  });
});

export const createChallenge: typeof saveManualDraft = (req, res, next) => {
  req.body = {
    ...draftBody(req.body),
    isDraft: false,
    isChallenge: true,
    contentKind: 'quiz',
    builderMode: 'challenge',
  };
  return saveManualDraft(req, res, next);
};
