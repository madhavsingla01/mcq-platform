import Quiz from '../models/Quiz.model.js';
import Upload from '../models/Upload.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { readMappedQuestions } from '../services/parser/readMappedQuestions.js';
import { assertUploadAccess } from '../services/upload/authorizeUpload.js';
import { validateQuestionMedia } from '../services/questionMedia.service.js';
import { assertExpectedVersion, normalizeCoverReference, normalizeDifficulty, normalizeQuizSections } from '../services/quiz/authoringInput.js';
import { getQuizQuestionsSorted, replaceDraftQuestions, safeRecordQuizRevision, withDraftWrite } from '../services/quiz/draftPersistence.js';
import { isRecord } from '../utils/requestValues.js';

export const getIntegrationImportQuestions = catchAsync(async (req, res) => {
  const upload = await Upload.findById(req.params.id);
  if (!upload) throw new AppError('Upload not found', 404);
  assertUploadAccess(upload, req);
  if (upload.status !== 'mapped') throw new AppError('Map the source columns before importing', 400);
  const { questions, skipped } = await readMappedQuestions(upload);
  if (!questions.length || questions.length > 100) throw new AppError('Use a file with 1 to 100 valid questions', 400);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { skipped, questions: questions.map(({ questionText, options, correctAnswer, explanation, marks, negativeMarks }) => ({
    questionText, questionType: 'multiple_choice',
    options: options.map(({ label, text, isCorrect }) => ({ label, text, isCorrect })),
    correctAnswer, explanation, marks, negativeMarks,
  })) } });
});

export const commitImportDraft = catchAsync(async (req, res, next) => {
  if (!req.user?._id) {
    return next(new AppError('Authentication required to commit imported questions', 401));
  }

  const uploader = req.user._id;
  const body = isRecord(req.body) ? req.body : {};
  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  if (!idempotencyKey || idempotencyKey.length < 8) {
    return next(new AppError('A valid idempotencyKey (at least 8 characters) is required for import commits.', 400));
  }

  const existingCommitted = await Quiz.findOne({
    uploader,
    'metadata.importIdempotencyKeys': idempotencyKey,
  });
  if (existingCommitted) {
    return res.status(200).json({
      success: true,
      data: {
        draftId: existingCommitted._id,
        quizId: existingCommitted._id,
        quiz: existingCommitted,
        insertedCount: existingCommitted.questionCount || 0,
        skippedCount: Number(body.skippedCount || 0),
        excludedCount: Number(body.excludedCount || 0),
        idempotentReplay: true,
        version: Number(existingCommitted.version || 1),
      },
    });
  }

  const rawQuestions = Array.isArray(body.questions) ? body.questions : [];
  if (rawQuestions.length === 0) {
    return next(new AppError('Provide at least one validated question to commit.', 400));
  }

  const validatedQuestions = await validateQuestionMedia(rawQuestions, req, { draft: true });
  const targetDraftId = typeof body.targetDraftId === 'string' && body.targetDraftId.trim()
    ? body.targetDraftId.trim()
    : null;

  if (targetDraftId) {
    const existingDraft = await Quiz.findOne({ _id: targetDraftId, uploader });
    if (!existingDraft) {
      return next(new AppError('Target draft not found or unauthorized', 404));
    }
    const metadata = isRecord(existingDraft.metadata) ? existingDraft.metadata : {};
    if (metadata.savedAsDraft !== true) {
      return next(new AppError('Cannot append import commit into an already published quiz.', 409));
    }

    assertExpectedVersion(existingDraft, body.expectedDraftVersion ?? body.expectedVersion);

    const existingQuestions = await getQuizQuestionsSorted(existingDraft._id);
    const mergedQuestions = [...existingQuestions.map(q => q.toObject()), ...validatedQuestions];
    if (existingDraft.isChallenge && mergedQuestions.length > 10) {
      return next(new AppError('Challenges cannot exceed 10 questions.', 400));
    }

    await withDraftWrite(existingDraft, async () => {
      const priorKeys: unknown[] = Array.isArray(metadata.importIdempotencyKeys)
        ? metadata.importIdempotencyKeys.slice(-24)
        : [];
      existingDraft.metadata = {
        ...metadata,
        ...(isRecord(body.metadata) ? body.metadata : {}),
        savedAsDraft: true,
        lastAutosavedAt: new Date(),
        importIdempotencyKeys: [...priorKeys, idempotencyKey],
      };
      if (Array.isArray(body.sections) && body.sections.length > 0) {
        existingDraft.sections = normalizeQuizSections([
          ...(Array.isArray(existingDraft.sections) ? existingDraft.sections : []),
          ...body.sections,
        ]);
      }
      await replaceDraftQuestions(existingDraft, mergedQuestions);
    });

    await safeRecordQuizRevision(existingDraft, null, req, 'manual_draft', `Imported +${validatedQuestions.length} questions`);

    return res.status(200).json({
      success: true,
      data: {
        draftId: existingDraft._id,
        quizId: existingDraft._id,
        quiz: existingDraft,
        insertedCount: validatedQuestions.length,
        skippedCount: Number(body.skippedCount || 0),
        excludedCount: Number(body.excludedCount || 0),
        idempotentReplay: false,
        version: Number(existingDraft.version || 1),
      },
    });
  }

  const rawSettings = isRecord(body.settings) ? body.settings : {};
  const timerMode = rawSettings.timerMode === 'soft' || rawSettings.timerMode === 'strict' ? rawSettings.timerMode : 'none';
  const sections = normalizeQuizSections(body.sections);

  const quiz = new Quiz({
    title: String(body.title || 'Imported Draft Quiz').trim().slice(0, 70) || 'Imported Draft Quiz',
    description: String(body.description || '').trim().slice(0, 1000),
    thumbnail: normalizeCoverReference(body.thumbnail || body.coverUrl),
    tags: Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20) : [],
    sections,
    category: String(body.category || 'General').trim() || 'General',
    difficulty: normalizeDifficulty(body.difficulty),
    visibility: 'private',
    isPublic: false,
    contentKind: 'quiz',
    builderMode: 'quiz',
    version: 1,
    settings: {
      timeLimit: timerMode === 'none' ? 0 : Math.max(Number(rawSettings.timeLimit ?? 0) || 0, 0),
      timerMode,
      instantFeedback: rawSettings.instantFeedback === true,
      shuffleQuestions: rawSettings.shuffleQuestions === true,
      shuffleOptions: rawSettings.shuffleOptions === true,
      showExplanation: rawSettings.showExplanation !== false,
      allowReview: rawSettings.allowReview !== false,
    },
    sourceFile: isRecord(body.sourceFile) ? body.sourceFile : undefined,
    fileHash: typeof body.fileHash === 'string' ? body.fileHash : null,
    metadata: {
      ...(isRecord(body.metadata) ? body.metadata : {}),
      createdWith: 'universal_import',
      savedAsDraft: true,
      importIdempotencyKeys: [idempotencyKey],
    },
    uploader,
    questionCount: validatedQuestions.length,
    totalMarks: validatedQuestions.reduce((acc, q) => acc + (Number(q.marks) || 1), 0),
  });

  await replaceDraftQuestions(quiz, validatedQuestions);
  await safeRecordQuizRevision(quiz, null, req, 'manual_draft', `Created draft from import (${validatedQuestions.length} questions)`);

  res.status(201).json({
    success: true,
    data: {
      draftId: quiz._id,
      quizId: quiz._id,
      quiz,
      insertedCount: validatedQuestions.length,
      skippedCount: Number(body.skippedCount || 0),
      excludedCount: Number(body.excludedCount || 0),
      idempotentReplay: false,
      version: Number(quiz.version || 1),
    },
  });
});
