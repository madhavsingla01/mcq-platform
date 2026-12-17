import Quiz from '../models/Quiz.model.js';
import Question from '../models/Question.model.js';
import Upload from '../models/Upload.model.js';
import QuizRevision from '../models/QuizRevision.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { isRecord } from '../utils/requestValues.js';
import { normalizeCoverReference, getQuizTotalMarks } from '../services/quiz/authoringInput.js';
import { normalizeQuizInput, normalizeQuestionInput, normalizeQuizEditQuestion } from '../services/quiz/publishedAuthoringInput.js';
import { assertQuizManageAccess, resolveQuizDoc } from '../services/quiz/quizAccess.js';
import { safeRecordQuizRevision, syncUserPublicQuizCount } from '../services/quiz/draftPersistence.js';
import { withQuizAuthoringBoundary } from '../services/quiz/authoringBoundary.js';
import { validateQuestionMedia } from '../services/questionMedia.service.js';
import { createQuizPublishedActivity, deleteQuizSocialData } from '../services/social/activity.service.js';
import { UpdateQuizUseCase } from '../application/use-cases/UpdateQuizUseCase.js';
import { DeleteQuizUseCase } from '../application/use-cases/DeleteQuizUseCase.js';
import { MongooseQuizRepository } from '../infrastructure/repositories/MongooseQuizRepository.js';
import { MongooseQuestionRepository } from '../infrastructure/repositories/MongooseQuestionRepository.js';
import { MongooseAttemptRepository } from '../infrastructure/repositories/MongooseAttemptRepository.js';
import { DomainError } from '../domain/errors/DomainError.js';
import memoryCache from '../services/cache/cache.service.js';

const quizRepository = new MongooseQuizRepository();
const questionRepository = new MongooseQuestionRepository();
const attemptRepository = new MongooseAttemptRepository();

const updateQuizUseCase = new UpdateQuizUseCase({
  authoringBoundary: withQuizAuthoringBoundary,
  quizRepository,
  attemptRepository,
  questionRepository,
});

const deleteQuizUseCase = new DeleteQuizUseCase({
  authoringBoundary: withQuizAuthoringBoundary,
  quizRepository,
  attemptRepository,
  questionRepository,
});

export const createQuiz = catchAsync(async (req, res) => {
  if (!req.user) throw new AppError('Not authorized', 401);
  const body = isRecord(req.body) ? req.body : {};
  const questionsInput = Array.isArray(body.questions) ? await validateQuestionMedia(body.questions, req) : [];
  const quizInput = normalizeQuizInput(body);

  if (!questionsInput.length) {
    throw new AppError('questions are required', 400);
  }

  if (quizInput.isChallenge && questionsInput.length > 10) {
    throw new AppError('Challenges cannot have more than 10 questions', 400);
  }

  const questions = questionsInput.map(normalizeQuestionInput);
  const thumbnail = normalizeCoverReference(quizInput.thumbnail);
  const quiz = await Quiz.create({
    ...quizInput,
    thumbnail,
    uploader: req.user._id,
    questionCount: questions.length,
    totalMarks: getQuizTotalMarks(questions),
    isPublic: quizInput.visibility === 'public',
  });

  const createdQuestions = await Question.insertMany(
    questions.map((question) => ({
      ...question,
      quizId: quiz._id,
    }))
  );
  await syncUserPublicQuizCount(quiz.uploader);
  await createQuizPublishedActivity({ quiz, actorId: quiz.uploader });

  res.status(201).json({
    success: true,
    data: {
      quiz,
      questions: createdQuestions,
    },
  });
});

export const updateQuiz = catchAsync(async (req, res, next) => {
  const body = isRecord(req.body) ? req.body : {};
  const questionsInput = Array.isArray(body.questions) ? await validateQuestionMedia(body.questions, req) : undefined;
  const quiz = await resolveQuizDoc(req.params.id);

  if (!quiz) {
    throw new AppError('Quiz not found', 404);
  }

  assertQuizManageAccess(quiz, req);
  const originalUploaderId = quiz.uploader;
  const wasPublic = quiz.visibility === 'public' || quiz.isPublic === true;

  try {
    const normalizedQuestions = questionsInput?.map(normalizeQuizEditQuestion);

    const quizInput = normalizeQuizInput({
      ...quiz.toObject(),
      ...body,
      title: body.title ?? quiz.title,
    });

    const expectedVersion = body.expectedVersion;
    if (expectedVersion != null && typeof expectedVersion !== 'number' && typeof expectedVersion !== 'string') {
      throw new AppError('Invalid quiz version', 400);
    }
    const updatePayload = {
      ...quizInput,
      ...(expectedVersion !== undefined ? { expectedVersion } : {}),
      ...(normalizedQuestions ? { questions: normalizedQuestions } : {}),
      totalMarks: normalizedQuestions
        ? (quiz.isChallenge ? normalizedQuestions.length : getQuizTotalMarks(normalizedQuestions))
        : quiz.totalMarks,
    };

    const updatedQuiz = await updateQuizUseCase.execute({
      quizId: quiz._id,
      updatePayload,
      userId: req.user?._id ?? null,
      isAdmin: req.user?.role === 'admin',
    });
    if (!updatedQuiz) throw new AppError('Quiz not found', 404);

    await safeRecordQuizRevision(updatedQuiz, normalizedQuestions || null, req, 'edit');

    await syncUserPublicQuizCount(originalUploaderId);
    if (!wasPublic && (updatedQuiz.visibility === 'public' || updatedQuiz.isPublic === true)) {
      await createQuizPublishedActivity({ quiz: updatedQuiz, actorId: updatedQuiz.uploader });
    }

    memoryCache.del(`quiz:public:${quiz._id}`);
    if (quiz.quizCode) {
      memoryCache.del(`quiz:public:${quiz.quizCode}`);
    }
    memoryCache.del(`leaderboard:${quiz._id}`);

    res.json({
      success: true,
      data: {
        quiz: updatedQuiz,
      },
    });
  } catch (err) {
    if (err instanceof DomainError) return next(new AppError(err.message, err.statusCode));
    if (err instanceof Error && /immutable|cannot|Cannot/.test(err.message)) {
      return next(new AppError(err.message, 409));
    }
    next(err);
  }
});

export const deleteQuiz = catchAsync(async (req, res, next) => {
  const quiz = await resolveQuizDoc(req.params.id);

  if (!quiz) {
    throw new AppError('Quiz not found', 404);
  }

  assertQuizManageAccess(quiz, req);

  try {
    await deleteQuizUseCase.execute({
      quizId: quiz._id,
      userId: req.user?._id ?? null,
      isAdmin: req.user?.role === 'admin',
    });

    await Promise.all([
      deleteQuizSocialData(quiz._id),
      Upload.updateMany({ quizId: quiz._id }, { $set: { quizId: null } }).catch(() => {}),
      QuizRevision.deleteMany({ quizId: quiz._id }).catch(() => {}),
      syncUserPublicQuizCount(quiz.uploader),
    ]);

    memoryCache.del(`quiz:public:${quiz._id}`);
    memoryCache.del(`leaderboard:${quiz._id}`);

    res.json({
      success: true,
      data: null,
    });
  } catch (err) {
    if (err instanceof DomainError) return next(new AppError(err.message, err.statusCode));
    if (err instanceof Error && /Cannot delete|cannot/.test(err.message)) {
      return next(new AppError(err.message, 409));
    }
    next(err);
  }
});

export const uploadQuizCover = catchAsync(async (req, res) => {
  const quiz = await resolveQuizDoc(req.params.id);
  if (!quiz) {
    throw new AppError('Quiz not found', 404);
  }

  assertQuizManageAccess(quiz, req);

  const coverUrl = normalizeCoverReference(isRecord(req.body) ? req.body.imageUrl : undefined);
  if (!coverUrl.startsWith('/media/assets/')) {
    throw new AppError('Quiz covers must be uploaded through the media service', 400);
  }

  quiz.thumbnail = coverUrl;
  await quiz.save();

  res.json({
    success: true,
    data: {
      quizId: quiz._id,
      thumbnail: quiz.thumbnail,
      quiz,
    },
  });
});

export const removeQuizCover = catchAsync(async (req, res) => {
  const quiz = await resolveQuizDoc(req.params.id);
  if (!quiz) {
    throw new AppError('Quiz not found', 404);
  }

  assertQuizManageAccess(quiz, req);

  quiz.thumbnail = '';
  await quiz.save();

  res.json({
    success: true,
    data: {
      quizId: quiz._id,
      thumbnail: '',
      quiz,
    },
  });
});
