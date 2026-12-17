import { randomUUID } from 'node:crypto';
import type { FilterQuery, HydratedDocument } from 'mongoose';
import Quiz, { type QuizFields } from '../../models/Quiz.model.js';
import Question from '../../models/Question.model.js';
import User from '../../models/User.model.js';
import type { RevisionSource } from '../../models/QuizRevision.model.js';
import type { QuizId } from '../../domain/repositories/IQuizRepository.js';
import { AppError } from '../../middleware/error.middleware.js';
import { logger } from '../../utils/logger.js';
import { isRecord } from '../../utils/requestValues.js';
import { getQuizTotalMarks, normalizeManualQuestion } from './authoringInput.js';
import { recordQuizRevision } from './quizRevision.service.js';

export type QuizDocument = HydratedDocument<QuizFields>;

export const getQuizQuestionsSorted = (quizId: QuizId) => {
  return Question.find({ quizId })
    .select('-metadata -createdAt -updatedAt -__v')
    .sort({ orderIndex: 1, questionNumber: 1 });
};

const publicQuizCountFilterFor = (userId: QuizId): FilterQuery<QuizFields> => ({
  uploader: userId,
  $or: [{ visibility: 'public' }, { isPublic: true }],
});

export const syncUserPublicQuizCount = async (userId?: QuizId | null) => {
  if (!userId) return null;

  const quizCount = await Quiz.countDocuments(publicQuizCountFilterFor(userId));
  await User.findByIdAndUpdate(userId, { quizCount });
  return quizCount;
};

export const safeRecordQuizRevision = async (
  quiz: { _id?: QuizId; uploader?: unknown } | null,
  questions: unknown[] | null,
  req: { user?: { _id: QuizId } },
  source: RevisionSource,
  summary = '',
) => {
  try {
    const uploader = quiz?.uploader;
    const ownerId = String((isRecord(uploader) && uploader._id) || uploader || req.user?._id || '');
    if (!quiz?._id || !ownerId) return;
    const resolvedQuestions = Array.isArray(questions)
      ? questions
      : await getQuizQuestionsSorted(quiz._id);
    await recordQuizRevision({
      quiz,
      questions: resolvedQuestions,
      ownerId,
      source,
      ...(summary ? { summary } : {}),
    });
  } catch (err) {
    logger.warn(`Failed to record quiz revision for ${quiz?._id}: ${err instanceof Error ? err.message : String(err)}`);
  }
};

const draftWriteAvailable = () => ({
  $or: [{ draftWriteToken: { $exists: false } }, { draftWriteExpiresAt: { $lte: new Date() } }],
});
export async function withDraftWrite<Result>(
  quiz: QuizDocument, operation: () => Promise<Result>, state: FilterQuery<QuizFields> = {},
): Promise<Result> {
  const draftWriteToken = randomUUID();
  const filter = {
    _id: quiz._id, uploader: quiz.uploader, updatedAt: quiz.updatedAt, $and: [state, draftWriteAvailable()],
  };
  const draftWriteExpiresAt = new Date(Date.now() + 120000);
  const claim = await Quiz.updateOne(filter, { $set: { draftWriteToken, draftWriteExpiresAt } }, { timestamps: false });
  if (!claim.matchedCount) throw new AppError('The draft changed. Reload it and try again.', 409);
  quiz.$where = { draftWriteToken, updatedAt: quiz.updatedAt, ...state };
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Error && error.name === 'DocumentNotFoundError') throw new AppError('The draft changed. Reload it and try again.', 409);
    throw error;
  } finally {
    await Quiz.updateOne({ _id: quiz._id, draftWriteToken }, { $unset: { draftWriteToken: 1, draftWriteExpiresAt: 1 } }, { timestamps: false });
  }
}

export async function replaceDraftQuestions(quiz: QuizDocument, questions: readonly unknown[]) {
  const documents = questions.map((question, index) => new Question({
    ...normalizeManualQuestion(question, index), quizId: quiz._id,
  }));
  // Validate both sets of changes before deleting any saved questions.
  quiz.questionCount = documents.length;
  quiz.totalMarks = getQuizTotalMarks(documents);
  quiz.version = (Number(quiz.version) || 1) + 1;
  await quiz.validate();
  await Promise.all(documents.map(document => document.validate()));
  const previous = await Question.find({ quizId: quiz._id }).select('_id').lean();
  const insertedIds = documents.map(document => document._id);
  try {
    if (documents.length) await Question.insertMany(documents);
    await quiz.save();
  } catch (error) {
    if (insertedIds.length) await Question.deleteMany({ _id: { $in: insertedIds }, quizId: quiz._id });
    throw error;
  }
  if (previous.length) await Question.deleteMany({ _id: { $in: previous.map(document => document._id) }, quizId: quiz._id });
}
