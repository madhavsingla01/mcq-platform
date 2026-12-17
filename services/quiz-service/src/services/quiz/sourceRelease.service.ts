import mongoose from 'mongoose';
import { QuizSourcePayload, QuizSourceReleaseManifest, QuizSourceReleaseRequest } from '@quizfocus/contracts/v1/quiz-source-release.js';
import Quiz from '../../models/Quiz.model.js';
import Question from '../../models/Question.model.js';
import QuizSourceRelease from '../../models/QuizSourceRelease.model.js';
import { AppError } from '../../middleware/error.middleware.js';
import { withQuizAuthoringBoundary } from './authoringBoundary.js';
import { quizSourceHash, quizReleaseId } from './sourceReleaseHash.js';

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new AppError('Invalid quiz source data', 409);
  return value;
}
function identifier(value: unknown): string {
  if (value instanceof mongoose.Types.ObjectId) return value.toHexString();
  if (typeof value === 'string' && /^[a-f\d]{24}$/.test(value)) return value;
  throw new AppError('Invalid quiz source identity', 409);
}
// Reject pathological Mixed fields before recursive Zod validation / canonical hashing.
function checkBoundedJson(value: unknown, depth = 0, budget = { nodes: 0 }): void {
  if (++budget.nodes > 100000 || depth > 20) throw new AppError('Quiz release data exceeds supported limits', 413);
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || value === undefined) return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (Array.isArray(value)) { for (const item of value) checkBoundedJson(item, depth + 1, budget); return; }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new AppError('Invalid quiz release key', 409);
      checkBoundedJson(item, depth + 1, budget);
    }
    return;
  }
  throw new AppError('Quiz release contains unsupported data', 409);
}
function questionPayload(value: unknown) {
  const question = record(value);
  const options = Array.isArray(question.options) ? question.options.map(item => {
    const option = record(item);
    return { optionId: option.optionId ?? identifier(option._id), label: option.label, text: option.text ?? '',
      isCorrect: option.isCorrect, accessibilityMedia: option.accessibilityMedia ?? [] };
  }) : [];
  const grid = question.grid === undefined ? undefined : record(question.grid);
  const cells = (value: unknown) => Array.isArray(value) ? value.map(item => {
    const cell = record(item); return { id: cell.id, text: cell.text };
  }) : [];
  const legacyMedia = question.media === undefined ? undefined : record(question.media);
  return { sourceQuestionId: identifier(question._id), questionNumber: question.questionNumber, orderIndex: question.orderIndex,
    questionText: question.questionText ?? '', questionType: question.questionType, options, correctAnswer: question.correctAnswer,
    explanation: question.explanation ?? '', difficulty: question.difficulty, category: question.category,
    marks: question.marks, negativeMarks: question.negativeMarks, accessibilityMedia: question.accessibilityMedia ?? [],
    ...(legacyMedia ? { media: { type: legacyMedia.type, url: legacyMedia.url } } : {}),
    ...(grid ? { grid: { rows: cells(grid.rows), columns: cells(grid.columns) } } : {}), settings: question.settings ?? {} };
}

function manifest(value: { _id: mongoose.Types.ObjectId; quizId: mongoose.Types.ObjectId; ownerId: mongoose.Types.ObjectId;
  payload: QuizSourcePayload; hash: string; createdAt: Date }): QuizSourceReleaseManifest {
  try {
    checkBoundedJson(value.payload);
    if (Buffer.byteLength(JSON.stringify(value.payload)) > 4 * 1024 * 1024) throw new Error('Invalid release size');
  } catch { throw new AppError('Quiz release integrity check failed', 503); }
  const payload = QuizSourcePayload.safeParse(value.payload);
  if (!payload.success || quizSourceHash(payload.data) !== value.hash || quizReleaseId(value.hash) !== String(value._id) ||
      payload.data.quizId !== String(value.quizId) || payload.data.ownerId !== String(value.ownerId))
    throw new AppError('Quiz release integrity check failed', 503);
  return QuizSourceReleaseManifest.parse({ schemaVersion: 1, id: String(value._id), quizId: String(value.quizId),
    ownerId: String(value.ownerId), hash: value.hash, sourceUpdatedAt: payload.data.sourceUpdatedAt,
    createdAt: value.createdAt.toISOString(), questionCount: payload.data.questionCount, mediaBinding: 'live_media_references' });
}

export async function captureQuizSourceRelease(quizId: string, ownerId: string, input: unknown): Promise<QuizSourceReleaseManifest> {
  const request = QuizSourceReleaseRequest.safeParse(input);
  if (!request.success) throw new AppError('Invalid quiz release request', 400);
  if (!/^[a-f\d]{24}$/.test(quizId) || !/^[a-f\d]{24}$/.test(ownerId)) throw new AppError('Invalid quiz release identity', 400);
  return withQuizAuthoringBoundary(async () => {
    const raw: unknown = await Quiz.findOne({ _id: quizId, uploader: ownerId }).select('+draftWriteToken +draftWriteExpiresAt +sourceReleaseWindow +sourceReleaseCount').lean();
    if (!raw) throw new AppError('Quiz not found', 404);
    const quiz = record(raw), metadata = quiz.metadata ? record(quiz.metadata) : {};
    if (quiz.isChallenge === true || metadata.savedAsDraft === true) throw new AppError('Publish a non-competition source before creating a release', 409);
    if (!(quiz.updatedAt instanceof Date) || quiz.updatedAt.toISOString() !== request.data.expectedUpdatedAt)
      throw new AppError('Quiz changed. Reload before creating a release.', 409);
    if (quiz.draftWriteToken && (!(quiz.draftWriteExpiresAt instanceof Date) || quiz.draftWriteExpiresAt > new Date()))
      throw new AppError('Quiz is being edited. Retry after saving.', 409);
    // A real parent write conflicts with concurrent metadata edits and multi-record authoring.
    await Quiz.updateOne({ _id: quizId, uploader: ownerId, updatedAt: quiz.updatedAt }, { $inc: { sourceReleaseFence: 1 } }, { timestamps: false });
    const size = await Question.aggregate<{ bytes: number }>([
      { $match: { quizId: new mongoose.Types.ObjectId(quizId) } }, { $group: { _id: null, bytes: { $sum: { $bsonSize: '$$ROOT' } } } },
    ]).option({ maxTimeMS: 5000 });
    if ((size[0]?.bytes ?? 0) > 4 * 1024 * 1024) throw new AppError('Quiz release exceeds four MiB', 413);
    const rows = await Question.find({ quizId }).sort({ orderIndex: 1, questionNumber: 1, _id: 1 }).limit(1001).maxTimeMS(5000);
    const questions: unknown[] = [];
    for (const question of rows) {
      // Reuse the existing persistence validators instead of introducing alternative quiz rules.
      try { await question.validate(); }
      catch { throw new AppError('Quiz source validation failed. Review it in the builder.', 409); }
      questions.push(questionPayload(question.toObject()));
    }
    const candidate = { schemaVersion: 1, quizId, ownerId, sourceUpdatedAt: quiz.updatedAt.toISOString(),
      title: quiz.title, description: quiz.description ?? '', category: quiz.category, difficulty: quiz.difficulty,
      contentKind: quiz.contentKind, builderMode: quiz.builderMode, quickModeEnabled: quiz.quickModeEnabled,
      settings: quiz.settings, questionCount: quiz.questionCount, totalMarks: quiz.totalMarks, questions };
    checkBoundedJson(candidate);
    if (Buffer.byteLength(JSON.stringify(candidate)) > 4 * 1024 * 1024) throw new AppError('Quiz release exceeds four MiB', 413);
    const result = QuizSourcePayload.safeParse(candidate);
    if (!result.success) throw new AppError('Quiz source is incomplete or unsupported. Review it in the builder.', 409);
    const payload = result.data, hash = quizSourceHash(payload), id = quizReleaseId(hash);
    const previous = await QuizSourceRelease.findById(id).select('+payload');
    if (previous) {
      if (previous.hash !== hash || String(previous.ownerId) !== ownerId || String(previous.quizId) !== quizId)
        throw new AppError('Quiz release integrity check failed', 503);
      return manifest(previous);
    }
    const now = new Date(), window = quiz.sourceReleaseWindow;
    const inWindow = window instanceof Date && now.getTime() - window.getTime() < 60000;
    const count = inWindow && typeof quiz.sourceReleaseCount === 'number' ? quiz.sourceReleaseCount : 0;
    if (count >= 20) throw new AppError('Quiz release limit reached. Retry in one minute.', 429);
    await Quiz.updateOne({ _id: quizId }, { $set: { sourceReleaseWindow: inWindow ? window : now, sourceReleaseCount: count + 1 } }, { timestamps: false });
    const saved = new QuizSourceRelease({ _id: new mongoose.Types.ObjectId(id), quizId, ownerId, hash, payload });
    await saved.save();
    return manifest(saved);
  }, true);
}

export async function readQuizSourceRelease(quizId: string, releaseId: string, ownerId: string): Promise<QuizSourceReleaseManifest> {
  if (![quizId, releaseId, ownerId].every(value => /^[a-f\d]{24}$/.test(value))) throw new AppError('Invalid quiz release identity', 400);
  const value = await QuizSourceRelease.findOne({ _id: releaseId, quizId, ownerId }).select('+payload');
  if (!value) throw new AppError('Quiz release not found', 404);
  return manifest(value);
}
