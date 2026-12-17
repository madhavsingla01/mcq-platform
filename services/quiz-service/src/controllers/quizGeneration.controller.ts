import Quiz from '../models/Quiz.model.js';
import Upload from '../models/Upload.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { readMappedQuestions } from '../services/parser/readMappedQuestions.js';
import { getQuizTotalMarks, normalizeDifficulty, normalizeVisibility } from '../services/quiz/authoringInput.js';
import { syncUserPublicQuizCount, type QuizDocument } from '../services/quiz/draftPersistence.js';
import { persistGeneratedQuestions } from '../services/quiz/persistGeneratedQuestions.js';
import { createQuizPublishedActivity } from '../services/social/activity.service.js';
import { assertUploadAccess } from '../services/upload/authorizeUpload.js';
import { calculateFileHash, findDuplicateQuiz, withGenerationLock } from '../services/upload/fileHash.service.js';
import { logger } from '../utils/logger.js';
import { isRecord } from '../utils/requestValues.js';

function duplicateQuizResponse(quiz: QuizDocument) {
  return {
    success: true,
    isDuplicate: true,
    existingQuizId: quiz._id,
    message: 'A quiz generated from this identical file already exists',
    data: { isDuplicate: true, existingQuizId: quiz._id, quiz },
  };
}

export const generateQuiz = catchAsync(async (req, res) => {
  const body = isRecord(req.body) ? req.body : {};
  if (typeof body.uploadId !== 'string' || !body.uploadId) throw new AppError('uploadId required', 400);
  const upload = await Upload.findById(body.uploadId);
  if (!upload) throw new AppError('Upload not found', 404);
  assertUploadAccess(upload, req);
  if (upload.status !== 'mapped') throw new AppError('Must be mapped first', 400);

  const fileHash = upload.fileHash || await calculateFileHash(upload.filePath);
  if (!upload.fileHash) {
    upload.fileHash = fileHash;
    await upload.save();
  }

  const bypassDuplicate = Boolean(body.forceGenerate || body.allowDuplicate);
  const uploaderId = upload.userId || req.user?._id || null;
  if (!bypassDuplicate) {
    const existingQuiz = await findDuplicateQuiz({ fileHash, uploaderId });
    if (existingQuiz) return res.status(200).json(duplicateQuizResponse(existingQuiz));
  }

  const result = await withGenerationLock(bypassDuplicate ? null : fileHash, async () => {
    const { questions, skipped } = await readMappedQuestions(upload);
    if (!questions.length) throw new AppError('No valid questions extracted', 422);

    const settings = isRecord(body.settings) ? body.settings : {};
    const timerMode = settings.timerMode === 'soft' || settings.timerMode === 'strict' ? settings.timerMode : 'none';
    const tags: readonly unknown[] = Array.isArray(body.tags) ? body.tags : [];
    const quiz = await Quiz.create({
      title: String(body.title || `Quiz from ${upload.originalName}`).trim().slice(0, 70),
      description: body.description || '',
      category: body.category || 'General',
      difficulty: normalizeDifficulty(body.difficulty),
      thumbnail: body.thumbnail || '',
      tags: tags.map(tag => String(tag).trim()).filter(Boolean),
      visibility: normalizeVisibility(body.visibility, body.isPublic ? 'public' : 'private'),
      uploader: uploaderId,
      publishedAt: new Date(),
      questionCount: questions.length,
      totalMarks: getQuizTotalMarks(questions),
      quickModeEnabled: body.quickModeEnabled !== false,
      settings: {
        timeLimit: Math.max(Number(settings.timeLimit ?? 0) || 0, 0),
        timerMode,
        instantFeedback: settings.instantFeedback === true,
        shuffleQuestions: settings.shuffleQuestions === true,
        shuffleOptions: settings.shuffleOptions === true,
        showExplanation: settings.showExplanation !== false,
        allowReview: settings.allowReview !== false,
      },
      sourceFile: { name: upload.originalName, type: upload.fileType, size: upload.fileSize, hash: fileHash },
      fileHash,
      columnMapping: upload.columnMapping,
    });

    await persistGeneratedQuestions(quiz, questions);
    upload.status = 'generated';
    upload.quizId = quiz._id;
    await upload.save();
    await syncUserPublicQuizCount(quiz.uploader);
    await createQuizPublishedActivity({ quiz, actorId: quiz.uploader });
    logger.info(`Quiz: "${quiz.title}" — ${questions.length} questions, ${skipped} skipped [hash: ${fileHash.slice(0, 8)}...]`);
    return { quiz, questionCount: questions.length, skipped };
  }, { uploaderId });

  if (result.isDuplicate) return res.status(200).json(duplicateQuizResponse(result.quiz));
  return res.status(201).json({
    success: true,
    data: { quiz: result.quiz, questionCount: result.questionCount, skipped: result.skipped },
  });
});
