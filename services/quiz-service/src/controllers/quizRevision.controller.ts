import mongoose from 'mongoose';
import type { Request } from 'express';
import Quiz, { type QuizFields } from '../models/Quiz.model.js';
import Question from '../models/Question.model.js';
import Attempt from '../models/Attempt.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { DomainError } from '../domain/errors/DomainError.js';
import { resolveQuizDoc } from '../services/quiz/quizAccess.js';
import { isRecord } from '../utils/requestValues.js';
import {
  listQuizRevisions as listQuizRevisionsService,
  getQuizRevision as getQuizRevisionService,
  executeRevisionRestore,
  computeSnapshotTotalMarks,
  type IRevisionQuizSnapshot,
} from '../services/quiz/quizRevision.service.js';

const getAuthContext = (req: Pick<Request, 'user'>) => {
  if (!req.user) throw new AppError('Authentication required', 401);
  return { userId: String(req.user._id), isAdmin: req.user.role === 'admin' };
};

const assertQuizManageOwner = (quiz: Pick<QuizFields, 'uploader'>, userId: string, isAdmin: boolean) => {
  if (!quiz.uploader) throw new AppError('Quiz owner not found', 403);
  const uploaderId = String(quiz.uploader);
  if (!isAdmin && uploaderId !== userId) {
    throw new AppError('Not authorized to access revision history for this quiz', 403);
  }
  return uploaderId;
};

export const listQuizRevisions = catchAsync(async (req, res) => {
  const { userId, isAdmin } = getAuthContext(req);
  const quizIdParam = req.params['id'] ?? '';
  const quiz = await resolveQuizDoc(quizIdParam);
  if (!quiz) {
    throw new AppError('Quiz not found', 404);
  }

  const ownerId = assertQuizManageOwner(quiz, userId, isAdmin);
  const resolvedQuizId = String(quiz._id);
  const limitRaw = Number(req.query['limit'] ?? 25);
  const limit = Number.isFinite(limitRaw) ? limitRaw : 25;

  const revisions = await listQuizRevisionsService({
    quizId: resolvedQuizId,
    ownerId,
    limit,
  });

  res.json({
    success: true,
    data: {
      quizId: resolvedQuizId,
      revisions,
    },
  });
});

export const getQuizRevision = catchAsync(async (req, res) => {
  const { userId, isAdmin } = getAuthContext(req);
  const quizIdParam = req.params['id'] ?? '';
  const revisionId = req.params['revisionId'] ?? '';
  const quiz = await resolveQuizDoc(quizIdParam);
  if (!quiz) {
    throw new AppError('Quiz not found', 404);
  }

  const ownerId = assertQuizManageOwner(quiz, userId, isAdmin);
  const resolvedQuizId = String(quiz._id);
  const revision = await getQuizRevisionService({
    quizId: resolvedQuizId,
    revisionId,
    ownerId,
  });

  if (!revision) {
    throw new AppError('Revision not found', 404);
  }

  res.json({
    success: true,
    data: {
      revision,
    },
  });
});

export const restoreQuizRevision = catchAsync(async (req, res) => {
  const { userId, isAdmin } = getAuthContext(req);
  const quizIdParam = req.params['id'] ?? '';
  const revisionId = req.params['revisionId'] ?? '';
  const quiz = await resolveQuizDoc(quizIdParam);
  if (!quiz) {
    throw new AppError('Quiz not found', 404);
  }

  const ownerId = assertQuizManageOwner(quiz, userId, isAdmin);
  const quizPlain = quiz.toObject();
  const quizObjectId = quiz._id;
  const resolvedQuizId = String(quizObjectId);
  const revisionRecord = await getQuizRevisionService({
    quizId: resolvedQuizId,
    revisionId,
    ownerId,
  });

  if (!revisionRecord) {
    throw new AppError('Revision not found', 404);
  }

  const attemptCount = await Attempt.countDocuments({ quizId: quizObjectId });

  try {
    const result = await executeRevisionRestore({
      quiz: quizPlain,
      revisionRecord,
      ownerId,
      attemptCount,
      applyRestore: async (snapshot: IRevisionQuizSnapshot) => {
        await Question.deleteMany({ quizId: quizObjectId });

        const docsToInsert = snapshot.questions.map((q, idx) => ({
          quizId: quizObjectId,
          questionNumber: idx + 1,
          orderIndex: idx,
          questionText: q.questionText,
          questionType: q.questionType || 'multiple_choice',
          options: q.options.map((opt, optIdx) => ({
            optionId: opt.optionId || `opt_${optIdx + 1}`,
            label: opt.label,
            text: opt.text,
            isCorrect: opt.isCorrect,
            accessibilityMedia: opt.accessibilityMedia ?? [],
          })),
          correctAnswer: q.correctAnswer,
          explanation: q.explanation || '',
          explanationMedia: q.explanationMedia ?? [],
          marks: Math.max(1, q.marks || 1),
          negativeMarks: Math.max(0, q.negativeMarks || 0),
          difficulty: q.difficulty || 'Medium',
          category: q.category || '',
          sectionId: q.sectionId ?? null,
          tags: q.tags ?? [],
          accessibilityMedia: q.accessibilityMedia ?? [],
          ...(q.sourceBankQuestionId && mongoose.isValidObjectId(q.sourceBankQuestionId)
            ? { sourceBankQuestionId: q.sourceBankQuestionId }
            : {}),
        }));

        const savedQuestions = docsToInsert.length > 0 ? await Question.insertMany(docsToInsert) : [];
        const totalMarks = computeSnapshotTotalMarks(snapshot);

        const existingTitle = typeof quizPlain['title'] === 'string' ? quizPlain['title'] : 'Untitled Quiz';
        const existingVisibility = typeof quizPlain['visibility'] === 'string' ? quizPlain['visibility'] : 'private';
        const isChallenge = quizPlain['isChallenge'] === true;

        const updateFields: Record<string, unknown> = {
          title: snapshot.title || existingTitle,
          description: snapshot.description ?? '',
          category: snapshot.category || 'General',
          difficulty: snapshot.difficulty || 'Medium',
          visibility: snapshot.visibility || existingVisibility,
          isPublic: snapshot.visibility === 'public',
          thumbnail: snapshot.thumbnail ?? '',
          tags: snapshot.tags ?? [],
          sections: snapshot.sections ?? [],
          settings: snapshot.settings,
          questionCount: savedQuestions.length,
          totalMarks,
        };

        if (isChallenge) {
          updateFields['durationMinutes'] = snapshot.durationMinutes;
          if (snapshot.deadlineAt) {
            updateFields['deadlineAt'] = new Date(snapshot.deadlineAt);
          }
          if (snapshot.accessType) {
            updateFields['accessType'] = snapshot.accessType;
          }
        }

        const existingMeta = quizPlain.metadata;
        if (isRecord(existingMeta) && existingMeta.savedAsDraft === true) {
          updateFields['metadata'] = {
            ...existingMeta,
            draftData: {
              ...snapshot,
            },
          };
        }

        const updatedQuiz = await Quiz.findByIdAndUpdate(
          quizObjectId,
          { $set: updateFields, $inc: { version: 1 } },
          { new: true }
        );

        return {
          quiz: updatedQuiz || quizPlain,
          questions: savedQuestions,
        };
      },
    });

    res.json({
      success: true,
      data: result,
    });
  } catch (err) {
    if (err instanceof DomainError) {
      throw new AppError(err.message, err.statusCode);
    }
    throw err;
  }
});
