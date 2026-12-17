import type { Request, Response, NextFunction } from 'express';
import type { ZodType } from 'zod';
import { BankQuestionFields, BankQuestionCreateRequest, BankQuestionUpdateRequest, BankQuestionListQuery, BankQuestionCreateQuery, BankQuestionCopyRequest, BankQuestionDeleteRequest } from '@quizfocus/contracts/v1/question-bank.js';
import mongoose from 'mongoose';
import QuestionBank from '../models/QuestionBank.model.js';
import type { IQuestionBankItem } from '../models/QuestionBank.model.js';
import Question from '../models/Question.model.js';
import Quiz from '../models/Quiz.model.js';
import Attempt from '../models/Attempt.model.js';
import { assertQuestionMutationAllowed } from '../domain/services/QuestionMutationPolicy.js';
import { assertPublishedQuestion } from '../domain/services/PublishedQuestionPolicy.js';
import { computeQuestionFingerprint } from '../utils/questionFingerprint.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { fenceQuizForAuthoring, withQuizAuthoringBoundary } from '../services/quiz/authoringBoundary.js';
import { validateQuestionMedia } from '../services/questionMedia.service.js';
import { isRecord } from '../services/questionMediaPolicy.js';
import { storeBankQuestion, findEquivalentBankQuestion } from '../services/questionBank.service.js';

type AuthenticatedRequest = Request<Record<string, string>, unknown, unknown>;

function bankInput<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError('Check the question bank fields', 400,
    result.error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })));
  return result.data;
}

function storedBankFields(item: IQuestionBankItem) {
  return bankInput(BankQuestionFields, {
    questionText: item.questionText, questionType: item.questionType,
    options: item.options.map(option => ({ optionId: option.optionId, label: option.label, text: option.text,
      isCorrect: option.isCorrect, accessibilityMedia: option.accessibilityMedia || [] })),
    correctAnswer: item.correctAnswer, explanation: item.explanation, category: item.category,
    difficulty: item.difficulty, tags: item.tags, accessibilityMedia: item.accessibilityMedia,
  });
}

async function verifiedBankFields(input: BankQuestionFields, req: AuthenticatedRequest, draft = true) {
  const [normalized] = await validateQuestionMedia([input], req, { draft });
  // Quiz explanations can carry media. Bank input is parsed before this normalization.
  const { explanationMedia: _quizOnlyMedia, ...fields } = normalized ?? {};
  return bankInput(BankQuestionFields, fields);
}

function isDraftTarget(quiz: { metadata?: unknown; challengeStatus?: unknown }) {
  return (isRecord(quiz.metadata) && quiz.metadata.savedAsDraft === true) || quiz.challengeStatus === 'draft';
}

/**
 * GET /api/v1/quiz/bank
 * Lists owner-scoped banked questions with search, category, tag, and pagination.
 */
export const listBankQuestions = catchAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const userId = req.user?._id;
  if (!userId) return next(new AppError('Authentication required to access question bank', 401));

  const { page, limit, category, difficulty, tag, search } = bankInput(BankQuestionListQuery, req.query);
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {
    userId: new mongoose.Types.ObjectId(String(userId)),
  };

  if (category) {
    filter.category = category;
  }

  if (difficulty) {
    filter.difficulty = difficulty;
  }

  if (tag) {
    filter.tags = tag;
  }

  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.questionText = { $regex: escaped, $options: 'i' };
  }

  const [items, total] = await Promise.all([
    QuestionBank.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    QuestionBank.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

/**
 * POST /api/v1/quiz/bank
 * Adds a new question to the user's question bank with exact duplicate detection.
 */
export const createBankQuestion = catchAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const userId = req.user?._id;
  if (!userId) return next(new AppError('Authentication required', 401));

  const { force: bodyForce, ...fields } = bankInput(BankQuestionCreateRequest, req.body);
  const query = bankInput(BankQuestionCreateQuery, req.query);
  const verified = await verifiedBankFields(fields, req);
  const force = query.force === 'true' || bodyForce === true;
  const result = await storeBankQuestion(verified, new mongoose.Types.ObjectId(String(userId)), { force });
  if (result.isDuplicate) {
    return res.status(200).json({
      success: true,
      isDuplicate: true,
      warning: 'EXACT_DUPLICATE_EXISTS',
      message: 'This question already exists in your question bank',
      data: result.item,
    });
  }

  res.status(201).json({
    success: true,
    isDuplicate: false,
    data: result.item,
  });
});

/**
 * GET /api/v1/quiz/bank/:id
 * Fetches a single banked question (owner-scoped).
 */
export const getBankQuestionById = catchAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const userId = req.user?._id;
  if (!userId) return next(new AppError('Authentication required', 401));

  const item = await QuestionBank.findOne({
    _id: req.params.id,
    userId: new mongoose.Types.ObjectId(String(userId)),
  });

  if (!item) {
    return next(new AppError('Question not found in your question bank', 404));
  }

  res.json({
    success: true,
    data: item,
  });
});

/**
 * PUT /api/v1/quiz/bank/:id
 * Updates an owned banked question (versioned, does NOT mutate copied quiz questions).
 */
export const updateBankQuestion = catchAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const userId = req.user?._id;
  if (!userId) return next(new AppError('Authentication required', 401));
  const { version, ...patch } = bankInput(BankQuestionUpdateRequest, req.body);

  const item = await QuestionBank.findOne({
    _id: req.params.id,
    userId: new mongoose.Types.ObjectId(String(userId)),
  });

  if (!item) {
    return next(new AppError('Question not found in your question bank', 404));
  }

  const currentVersion = item.version || 1;
  if (version !== undefined && version !== currentVersion) throw new AppError('Question changed. Reload it before saving again.', 409);
  const verified = await verifiedBankFields(bankInput(BankQuestionFields, { ...storedBankFields(item), ...patch }), req);
  const options = verified.options.map((option, index) => ({ ...option,
    optionId: option.optionId || new mongoose.Types.ObjectId().toHexString(), label: option.label || String.fromCharCode(65 + index) }));
  if (item.deduplicated && await findEquivalentBankQuestion({ ...verified, options }, item.userId, String(item._id)))
    throw new AppError('An equivalent question already exists in your bank', 409);
  const versionFilter = currentVersion === 1 ? { $or: [{ version: 1 }, { version: { $exists: false } }] } : { version: currentVersion };
  await QuestionBank.init();
  const updated = await QuestionBank.findOneAndUpdate({ _id: item._id, userId: item.userId, ...versionFilter }, {
    $set: { ...verified, options, fingerprint: computeQuestionFingerprint({ ...verified, options }), version: currentVersion + 1 },
  }, { new: true, runValidators: true }).catch((error: unknown) => {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000)
      throw new AppError('An equivalent question already exists in your bank', 409);
    throw error;
  });
  if (!updated) throw new AppError('Question changed or was removed. Reload it before saving again.', 409);

  res.json({
    success: true,
    data: updated,
  });
});

/**
 * DELETE /api/v1/quiz/bank/:id
 * Removes a question from the user's question bank.
 */
export const deleteBankQuestion = catchAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const userId = req.user?._id;
  if (!userId) return next(new AppError('Authentication required', 401));

  const { version } = bankInput(BankQuestionDeleteRequest, req.body ?? {});
  const result = await QuestionBank.deleteOne({
    _id: req.params.id,
    userId: new mongoose.Types.ObjectId(String(userId)),
    ...(version === undefined ? {} : version === 1 ? { $or: [{ version: 1 }, { version: { $exists: false } }] } : { version }),
  });

  if (result.deletedCount === 0) {
    if (version !== undefined && await QuestionBank.exists({ _id: req.params.id, userId }))
      throw new AppError('Question changed. Reload it before deleting.', 409);
    return next(new AppError('Question not found in your question bank', 404));
  }

  res.json({
    success: true,
    message: 'Question removed from question bank',
  });
});

/**
 * POST /api/v1/quiz/bank/from-quiz/:quizId
 * Saves questions from an owned quiz into the user's question bank with deduplication.
 */
export const saveQuestionsFromQuiz = catchAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const userId = req.user?._id;
  if (!userId) return next(new AppError('Authentication required', 401));

  const quiz = await Quiz.findById(req.params.quizId);
  if (!quiz) return next(new AppError('Quiz not found', 404));

  if (!quiz.uploader || String(quiz.uploader) !== String(userId)) {
    return next(new AppError('You do not own this quiz', 403));
  }

  const questions = await Question.find({ quizId: quiz._id }).sort({ orderIndex: 1, questionNumber: 1 });
  if (!questions.length) {
    return res.json({ success: true, message: 'No questions in this quiz to save', addedCount: 0, duplicateCount: 0 });
  }

  let addedCount = 0;
  let duplicateCount = 0;
  const verifiedQuestions: BankQuestionFields[] = [];
  for (const q of questions) {
    const fields = bankInput(BankQuestionFields, {
      questionText: q.questionText || '',
      questionType: q.questionType,
      options: (q.options || []).map(opt => ({
        optionId: new mongoose.Types.ObjectId().toHexString(),
        label: opt.label,
        text: opt.text ?? '',
        isCorrect: Boolean(opt.isCorrect),
        accessibilityMedia: Array.isArray(opt.accessibilityMedia) ? opt.accessibilityMedia : [],
      })),
      correctAnswer: q.correctAnswer,
      explanation: q.explanation || '',
      category: quiz.category || 'General',
      difficulty: q.difficulty || quiz.difficulty || 'All Levels',
      tags: quiz.tags || [],
      accessibilityMedia: q.accessibilityMedia || [],
    });
    verifiedQuestions.push(await verifiedBankFields(fields, req));
  }
  for (const fields of verifiedQuestions) {
    const result = await storeBankQuestion(fields, new mongoose.Types.ObjectId(String(userId)), { sourceQuizId: quiz._id });
    if (result.isDuplicate) duplicateCount += 1;
    else addedCount += 1;
  }

  res.json({
    success: true,
    data: {
      addedCount,
      duplicateCount,
      totalExamined: questions.length,
    },
  });
});

/**
 * POST /api/v1/quiz/bank/use/:id
 * SAFE COPY-ON-USE: Copies a banked question into a target quiz without shared mutations.
 */
export const copyBankQuestionToQuiz = catchAsync(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const userId = req.user?._id;
  if (!userId) return next(new AppError('Authentication required', 401));

  const { targetQuizId } = bankInput(BankQuestionCopyRequest, req.body);
  const snapshot = await QuestionBank.findOne({ _id: req.params.id, userId: new mongoose.Types.ObjectId(String(userId)) });
  if (!snapshot) throw new AppError('Bank question not found or access denied', 404);
  const target = await Quiz.findById(targetQuizId);
  if (!target) throw new AppError('Target quiz not found', 404);
  if (!target.uploader || String(target.uploader) !== String(userId)) throw new AppError('You do not have permission to edit this quiz', 403);
  const draftTarget = isDraftTarget(target);
  const verified = await verifiedBankFields(storedBankFields(snapshot), req, draftTarget);
  if (!draftTarget) assertPublishedQuestion(verified);

  const newQuestion = await withQuizAuthoringBoundary(async () => {
    const bankItem = await QuestionBank.findOne({
      _id: req.params.id,
      userId: new mongoose.Types.ObjectId(String(userId)),
    });
    const quiz = await Quiz.findById(targetQuizId);

    if (!bankItem) throw new AppError('Bank question not found or access denied', 404);
    if (!quiz) throw new AppError('Target quiz not found', 404);

    if (!quiz.uploader || String(quiz.uploader) !== String(userId)) {
      throw new AppError('You do not have permission to edit this quiz', 403);
    }
    if (bankItem.version !== snapshot.version || bankItem.updatedAt.getTime() !== snapshot.updatedAt.getTime()
        || draftTarget !== isDraftTarget(quiz)) {
      throw new AppError('Question or quiz changed. Reload before copying again.', 409);
    }

    await fenceQuizForAuthoring(String(quiz._id));
    const currentCount = await Question.countDocuments({ quizId: quiz._id });
    const attemptCount = await Attempt.countDocuments({ quizId: quiz._id });
    assertQuestionMutationAllowed(quiz.isChallenge === true, attemptCount, currentCount + 1);

    // Get current highest question number and order index
    const lastQuestion = await Question.findOne({ quizId: quiz._id })
      .sort({ orderIndex: -1, questionNumber: -1 })
      .select('orderIndex questionNumber')
      .lean();

    const nextOrderIndex = lastQuestion ? (lastQuestion.orderIndex ?? 0) + 1 : 0;
    const nextQuestionNumber = lastQuestion ? (lastQuestion.questionNumber ?? 0) + 1 : 1;

    // Perform clean, independent copy (copy-on-use)
    const newQuestion = await Question.create({
      quizId: quiz._id,
      questionNumber: nextQuestionNumber,
      orderIndex: nextOrderIndex,
      questionText: verified.questionText,
      questionType: verified.questionType,
      options: verified.options.map((opt, idx) => ({
        optionId: new mongoose.Types.ObjectId().toHexString(),
        label: opt.label || String.fromCharCode(65 + idx),
        text: opt.text || '',
        isCorrect: Boolean(opt.isCorrect),
        accessibilityMedia: Array.isArray(opt.accessibilityMedia) ? opt.accessibilityMedia : [],
      })),
      correctAnswer: verified.correctAnswer,
      explanation: verified.explanation,
      category: verified.category,
      difficulty: verified.difficulty,
      accessibilityMedia: verified.accessibilityMedia,
      marks: 1,
      negativeMarks: 0,
    });

    // Update quiz metadata question count
    quiz.set('questionCount', currentCount + 1);
    quiz.set('totalMarks', (Number(quiz.get('totalMarks')) || 0) + 1);
    await quiz.save();
    return newQuestion;
  });

  res.status(201).json({
    success: true,
    message: 'Question copied from bank to quiz successfully',
    data: newQuestion,
  });
});
