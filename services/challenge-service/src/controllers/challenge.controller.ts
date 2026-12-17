import { validateChallengeMedia } from '../services/mediaValidation.service.js';
import { fenceChallengeForAuthoring, withChallengeAuthoringBoundary } from '../services/authoringBoundary.js';
import mongoose from 'mongoose';
import type { FilterQuery, Types } from 'mongoose';
import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import Challenge, { generateChallengeCode } from '../models/Challenge.model.js';
import type { ChallengeDocument, ChallengeFields } from '../models/Challenge.model.js';
import Question from '../models/Question.model.js';
import type { QuestionFields } from '../models/Question.model.js';
import Attempt from '../models/Attempt.model.js';
import env from '../config/env.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { buildClosestSearch } from '../services/closestSearch.js';
import { stageOutboxEvent, startOutboxWorker } from '../services/outbox/outbox.service.js';
import { sanitizeQuestionsForContest } from '../services/contestVisibility.js';
import { isRecord } from '../utils/requestValues.js';

export { sanitizeQuestionsForContest };

startOutboxWorker();

type ChallengeRequest = Request<ParamsDictionary, unknown, unknown>;
type Body = Record<string, unknown>;
type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced' | 'All Levels';
interface DraftOption { label: string; text: string; isCorrect: boolean; optionId?: string; accessibilityMedia?: unknown[] }
type ChallengeListItem = { _id: Types.ObjectId; deadlineAt?: Date | null; avgScore?: number };

const isDifficulty = (value: unknown): value is Difficulty =>
  value === 'Beginner' || value === 'Intermediate' || value === 'Advanced' || value === 'All Levels';
const isString = (value: unknown): value is string => typeof value === 'string';
const isTag = (value: unknown): value is string => isString(value) && value.length <= 40;
const isInviteMode = (value: unknown): value is 'invitation' | 'approval' => value === 'invitation' || value === 'approval';
const deadlinePassedFor = (challenge: { deadlineAt?: Date | string | number | null }) => {
  const deadline = parseDate(challenge.deadlineAt);
  return Boolean(deadline && deadline <= new Date());
};

function parseDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  return (typeof value === 'number' || typeof value === 'string') && value ? new Date(value) : null;
}

function durationFrom(value: unknown): number {
  return typeof value === 'string' || typeof value === 'number' || value === true ? Number(value) : Number.NaN;
}

function challengeBody(value: unknown): Body {
  if (!isRecord(value)) throw new AppError('Request body must be an object.', 400);
  return value;
}

function challengeActor(req: ChallengeRequest) {
  if (!req.user) throw new AppError('Authentication required. Please log in.', 401);
  return req.user;
}

function idFrom(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value !== 'string' || !mongoose.Types.ObjectId.isValid(value)) {
    throw new AppError('Invalid identifier or value.', 400);
  }
  return value;
}

function resolveChallengeFilter(idOrCode: string | undefined, includeQuizCode = false): FilterQuery<ChallengeFields> {
  if (!idOrCode) throw new AppError('Challenge not found', 404);
  if (mongoose.Types.ObjectId.isValid(idOrCode)) {
    return { _id: new mongoose.Types.ObjectId(idOrCode), isChallenge: true };
  }
  const challengeCode = idOrCode.toUpperCase();
  return includeQuizCode
    ? { $or: [{ challengeCode }, { quizCode: challengeCode }], isChallenge: true }
    : { challengeCode, isChallenge: true };
}
const editableDraft = {
  $or: [
    { challengeStatus: 'draft' },
    { challengeStatus: { $in: [null, 'active'] }, 'metadata.savedAsDraft': true, isPublic: { $ne: true } },
  ],
};

const draftWriteAvailable = () => ({
  $or: [{ draftWriteToken: { $exists: false } }, { draftWriteExpiresAt: { $lte: new Date() } }],
});

/**
 * Normalizes question inputs whether coming from UI ManualBuilder or raw REST payload
 */
export const normalizeChallengeQuestionInput = (q: unknown, index: number) => {
  if (!isRecord(q)) throw new AppError(`Question #${index + 1} must be an object.`, 400);
  const rawText = q.questionText ?? q.text;
  if (typeof rawText !== 'string') {
    throw new AppError(`Question #${index + 1} text must be a string.`, 400);
  }
  const text = rawText.trim();
  const rawOptions: unknown[] = Array.isArray(q.options) ? q.options : [];
  const questionType = q.questionType === 'true_false' ? 'multiple_choice' : q.questionType || 'multiple_choice';
  if (questionType !== 'multiple_choice' && questionType !== 'dropdown' && questionType !== 'checkboxes' && questionType !== 'short_answer') {
    throw new AppError(`Question #${index + 1} uses an unsupported question type.`, 400);
  }

  let optionsForDoc: DraftOption[] = [];
  let optionStrings: string[] = [];
  let correctOptionIndex = -1;
  let correctAnswer: string | string[] | null = null;

  if (questionType === 'short_answer') {
    if (typeof q.correctAnswer !== 'string' || !q.correctAnswer.trim() || q.correctAnswer.trim().length > 1000 || rawOptions.length) {
      throw new AppError(`Question #${index + 1} needs a text answer of 1 to 1000 characters and no options.`, 400);
    }
    correctAnswer = q.correctAnswer.trim();
  } else if (rawOptions.length > 0 && typeof rawOptions[0] === 'object' && rawOptions[0] !== null) {
    // UI ManualBuilder format: [{ label: 'A', text: '...', isCorrect: true }]
    optionsForDoc = rawOptions.map((opt, optIdx) => {
      const label = String.fromCharCode(65 + optIdx);
      const rawOptionText = isRecord(opt) ? opt.text ?? opt.optionText : undefined;
      if (!isRecord(opt) || typeof rawOptionText !== 'string') {
        throw new AppError(`Question #${index + 1} option #${optIdx + 1} text must be a string.`, 400);
      }
      const optText = rawOptionText.trim();
      const isCorrect = opt.isCorrect === true;
      if (isCorrect && correctOptionIndex === -1) {
        correctOptionIndex = optIdx;
      }
      return { label, text: optText, isCorrect,
        ...(typeof opt.optionId === 'string' ? { optionId: opt.optionId } : {}),
        accessibilityMedia: Array.isArray(opt.accessibilityMedia) ? opt.accessibilityMedia : [],
      };
    });
    optionStrings = optionsForDoc.map((o) => o.text);
    if (questionType === 'checkboxes') {
      correctAnswer = optionsForDoc.filter(option => option.isCorrect).map(option => option.label);
      if (!correctAnswer.length) throw new AppError(`Question #${index + 1} must mark at least one correct option.`, 400);
      correctOptionIndex = -1;
    } else if (q.correctOption !== undefined) {
      if (!['number', 'string'].includes(typeof q.correctOption) || q.correctOption === '') {
        throw new AppError(`Question #${index + 1} has an invalid correct option index.`, 400);
      }
      const explicitCorrectOption = Number(q.correctOption);
      if (!Number.isInteger(explicitCorrectOption) || explicitCorrectOption < 0 || explicitCorrectOption >= optionsForDoc.length) {
        throw new AppError(`Question #${index + 1} has an invalid correct option index.`, 400);
      }
      correctOptionIndex = explicitCorrectOption;
      optionsForDoc.forEach((o, idx) => {
        o.isCorrect = idx === correctOptionIndex;
      });
    } else if (optionsForDoc.filter((option) => option.isCorrect).length !== 1) {
      throw new AppError(`Question #${index + 1} must mark exactly one correct option.`, 400);
    }
    if (questionType !== 'checkboxes' && correctOptionIndex >= 0 && correctOptionIndex < optionsForDoc.length) {
      correctAnswer = optionsForDoc[correctOptionIndex]?.label ?? null;
    }
  } else {
    if (questionType === 'checkboxes') throw new AppError(`Question #${index + 1} needs option objects with correct choices marked.`, 400);
    // Array of strings format: ['Opt1', 'Opt2']
    if (!rawOptions.every(isString)) {
      throw new AppError(`Question #${index + 1} options must be strings or option objects.`, 400);
    }
    optionStrings = rawOptions.map((opt) => opt.trim());
    if (q.correctOption === undefined || !['number', 'string'].includes(typeof q.correctOption) || q.correctOption === '') {
      throw new AppError(`Question #${index + 1} must select one correct option.`, 400);
    }
    correctOptionIndex = Number(q.correctOption);
    if (!Number.isInteger(correctOptionIndex) || correctOptionIndex < 0 || correctOptionIndex >= optionStrings.length) {
      throw new AppError(`Question #${index + 1} has an invalid correct option index.`, 400);
    }
    optionsForDoc = optionStrings.map((txt, optIdx) => ({
      label: String.fromCharCode(65 + optIdx),
      text: txt,
      isCorrect: optIdx === correctOptionIndex,
    }));
    if (correctOptionIndex >= 0 && correctOptionIndex < optionsForDoc.length) {
      correctAnswer = optionsForDoc[correctOptionIndex]?.label ?? null;
    }
  }

  if (q.marks !== undefined && !['number', 'string'].includes(typeof q.marks)) {
    throw new AppError(`Question #${index + 1} marks must be numeric.`, 400);
  }
  const marks = q.marks === undefined ? 1 : Number(q.marks);
  if (!Number.isFinite(marks) || marks <= 0) {
    throw new AppError(`Question #${index + 1} marks must be a positive number.`, 400);
  }
  const explanation = String(q.explanation || '').trim();

  return {
    questionText: text,
    questionType,
    accessibilityMedia: Array.isArray(q.accessibilityMedia) ? q.accessibilityMedia : [],
    optionsForDoc,
    optionStrings,
    correctOption: correctOptionIndex,
    correctAnswer,
    explanation,
    marks,
    orderIndex: index,
  };
};

const saveChallengeDraft = async (req: ChallengeRequest, res: Response<unknown>, body: Body) => {
  const actor = challengeActor(req);
  if (typeof body.description === 'string' && body.description.length > 2000) throw new AppError('Description cannot exceed 2000 characters.', 400);
  if (typeof body.category === 'string' && body.category.length > 100) throw new AppError('Category cannot exceed 100 characters.', 400);
  if (typeof body.title === 'string' && body.title.length > 120) throw new AppError('Title cannot exceed 120 characters.', 400);
  if (Array.isArray(body.questions) && body.questions.length > 10) throw new AppError('Challenges are capped at 10 questions.', 400);
  if (Array.isArray(body.tags) && (body.tags.length > 8 || !body.tags.every(isTag))) {
    throw new AppError('Tags must contain at most 8 strings of 40 characters or fewer.', 400);
  }
  const title = typeof body.title === 'string' && body.title.trim().length >= 3
    ? body.title.trim()
    : 'Untitled Challenge';
  const duration = durationFrom(body.durationMinutes);
  const validDuration = Number.isInteger(duration) && duration >= 1 && duration <= 180;
  const deadline = parseDate(body.deadlineAt);
  const validDeadline = deadline && Number.isFinite(deadline.getTime()) && deadline > new Date();
  if (req.query.scope === 'integration' && body.deadlineAt && !validDeadline) throw new AppError('Choose a future deadline.', 400);
  const accessType = body.accessType === 'invite_only' ? 'invite_only' : 'public';
  const inviteAccessType = isInviteMode(body.inviteAccessType) ? body.inviteAccessType : null;
  if (accessType === 'invite_only' && !inviteAccessType) {
    throw new AppError('Private challenges require an invitation or approval access mode.', 400);
  }

  const draftData = {
    title,
    description: typeof body.description === 'string' ? body.description : '',
    thumbnail: typeof body.thumbnail === 'string' ? body.thumbnail : null,
    category: typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'General',
    difficulty: isDifficulty(body.difficulty) ? body.difficulty : 'Intermediate',
    durationMinutes: validDuration ? duration : null,
    deadlineAt: validDeadline ? deadline.toISOString() : null,
    accessType,
    inviteAccessType: accessType === 'invite_only' ? inviteAccessType : null,
    tags: Array.isArray(body.tags) ? body.tags.filter(isString).slice(0, 8) : [],
    settings: isRecord(body.settings) ? body.settings : {},
    questions: Array.isArray(body.questions) ? body.questions : [],
  };

  const draftId = idFrom(body.draftId);
  let challenge;
  if (draftId) {
    challenge = await Challenge.findOne({
      _id: draftId,
      uploader: actor._id,
      isChallenge: true,
      ...editableDraft,
      ...(req.query.scope === 'integration' ? { isRestricted: { $ne: true } } : {}),
    }).select('+draftData');
    if (!challenge) throw new AppError('Challenge draft not found.', 404);
    if (req.query.scope === 'integration' && challenge.updatedAt?.toISOString() !== body.expectedUpdatedAt) {
      throw new AppError('The challenge draft changed. Reload it and try again.', 409);
    }
    challenge.$where = {
      updatedAt: challenge.updatedAt,
      $and: [editableDraft, draftWriteAvailable()],
      ...(req.query.scope === 'integration' ? { isRestricted: { $ne: true } } : {}),
    };
  } else {
    challenge = new Challenge({
      title,
      uploader: actor._id,
      isChallenge: true,
      challengeStatus: 'draft',
      durationMinutes: validDuration ? duration : undefined,
      deadlineAt: validDeadline ? deadline : undefined,
    });
  }

  Object.assign(challenge, {
    title,
    description: draftData.description,
    thumbnail: draftData.thumbnail,
    category: draftData.category,
    difficulty: draftData.difficulty,
    durationMinutes: validDuration ? duration : undefined,
    deadlineAt: validDeadline ? deadline : undefined,
    accessType,
    inviteAccessType: draftData.inviteAccessType,
    visibility: body.visibility === 'private' || accessType === 'invite_only' ? 'private' : 'public',
    isPublic: false,
    challengeStatus: 'draft',
    questions: [],
  });
  challenge.set('draftData', draftData);
  try {
    await challenge.save();
  } catch (error) {
    if (error instanceof mongoose.Error.DocumentNotFoundError) throw new AppError('This challenge draft changed while saving. Reopen it from Dashboard.', 409);
    throw error;
  }

  res.status(draftId ? 200 : 201).json({
    success: true,
    message: 'Challenge draft saved.',
    data: {
      challengeId: challenge._id,
      challenge: {
        _id: challenge._id, title: challenge.title, challengeStatus: challenge.challengeStatus, updatedAt: challenge.updatedAt,
        ...(req.query.scope === 'integration' ? {
          description: draftData.description, category: draftData.category, difficulty: draftData.difficulty,
          tags: draftData.tags, isChallenge: true, questionCount: draftData.questions.length,
          deadlineAt: draftData.deadlineAt, durationMinutes: draftData.durationMinutes,
        } : {}),
      },
    },
  });
};

export function validateChallengePublicationInput(body: Body) {
  const {
    title,
    description = '',
    category = 'General',
    difficulty = 'Intermediate',
    thumbnail = null,
    durationMinutes,
    deadlineAt,
    accessType = 'public',
    inviteAccessType = null,
    questions = [],
    tags = [],
  } = body;

  if (typeof title !== 'string' || !title.trim()) {
    throw new AppError('Challenge title is required.', 400);
  }
  if (typeof description !== 'string' || typeof category !== 'string') {
    throw new AppError('Description and category must be strings.', 400);
  }
  if (title.trim().length > 120 || description.length > 2000 || category.trim().length > 100) {
    throw new AppError('Title, description, or category exceeds its maximum length.', 400);
  }
  if (thumbnail !== null && thumbnail !== undefined && typeof thumbnail !== 'string') {
    throw new AppError('Thumbnail must be a string or null.', 400);
  }
  if (!isDifficulty(difficulty)) {
    throw new AppError('Difficulty must be Beginner, Intermediate, Advanced, or All Levels.', 400);
  }
  if (!Array.isArray(tags) || tags.length > 8 || !tags.every(isTag)) {
    throw new AppError('Tags must contain at most 8 strings of 40 characters or fewer.', 400);
  }
  if (accessType !== 'public' && accessType !== 'invite_only') {
    throw new AppError('accessType must be public or invite_only.', 400);
  }
  const inviteMode = isInviteMode(inviteAccessType) ? inviteAccessType : null;
  if (accessType === 'invite_only' && !inviteMode) {
    throw new AppError('Private challenges require an invitation or approval access mode.', 400);
  }

  const duration = durationFrom(durationMinutes);
  if (!Number.isInteger(duration) || duration < 1 || duration > 180) {
    throw new AppError('Challenges require a valid duration in minutes (1–180).', 400);
  }

  if (!deadlineAt) {
    throw new AppError('Challenges require a future finalization deadline (deadlineAt).', 400);
  }

  const deadlineDate = parseDate(deadlineAt);
  if (!deadlineDate || isNaN(deadlineDate.getTime()) || deadlineDate <= new Date()) {
    throw new AppError('The deadline must be a valid timestamp in the future.', 400);
  }

  if (!Array.isArray(questions) || questions.length === 0) {
    throw new AppError('At least 1 question is required to create a challenge.', 400);
  }

  if (questions.length > 10) {
    throw new AppError('Competitive challenges are strictly capped at a maximum of 10 questions.', 400);
  }

  // Normalize questions for both embedded challenge document and shared questions collection
  const normalizedList = questions.map((q, idx) => normalizeChallengeQuestionInput(q, idx));

  for (const [i, nq] of normalizedList.entries()) {
    if (!nq.questionText && !nq.accessibilityMedia?.length) {
      throw new AppError(`Question #${i + 1} is missing questionText.`, 400);
    }
    if (nq.questionType === 'short_answer') continue;
    if (nq.optionsForDoc.length < 2 || nq.optionsForDoc.length > 8) {
      throw new AppError(`Question #${i + 1} must have between 2 and 8 options.`, 400);
    }
    if (nq.optionsForDoc.some((option) => !option.text && !option.accessibilityMedia?.length)) {
      throw new AppError(`Question #${i + 1} options cannot be empty.`, 400);
    }
    if (nq.questionType !== 'checkboxes' && (!Number.isInteger(nq.correctOption) || nq.correctOption < 0 || nq.correctOption >= nq.optionsForDoc.length)) {
      throw new AppError(`Question #${i + 1} has an invalid correctOption selection.`, 400);
    }
  }

  const totalMarks = normalizedList.reduce((sum, question) => sum + question.marks, 0);
  if (!Number.isFinite(totalMarks)) throw new AppError('Total challenge marks exceed the supported range.', 400);
  return { title, description, category, difficulty, thumbnail, duration, deadlineDate, accessType, inviteAccessType: inviteMode, tags, normalizedList, totalMarks };
}

async function validateChallengePublication(req: ChallengeRequest, body: Body) {
  return validateChallengePublicationInput({ ...body, questions: await validateChallengeMedia(req, body.questions, false) });
}

export const validateIntegrationChallengeDraft = catchAsync(async (req, res) => {
  const actor = challengeActor(req);
  const draft = await Challenge.findOne({
    _id: req.params.id, uploader: actor._id, isChallenge: true, isRestricted: { $ne: true }, ...editableDraft,
  }).select('+draftData').lean();
  if (!draft) throw new AppError('Challenge draft not found.', 404);

  const draftData = isRecord(draft.draftData) ? draft.draftData : {};
  const questions = draftData.questions ??
    await Question.find({ quizId: draft._id }).sort({ orderIndex: 1, questionNumber: 1 }).lean();
  await validateChallengePublication(req, { ...draft, ...draftData, questions });
  res.json({ success: true, data: { valid: true } });
});

/**
 * POST /api/v1/challenges
 * Create a new competitive challenge (strictly <= 10 questions).
 */
export const createChallenge = catchAsync(async (req, res) => {
  const actor = challengeActor(req);
  let body = challengeBody(req.body);
  const requestedDraftId = idFrom(body.draftId);

  if (body.isDraft === true) {
    if (req.query.scope === 'integration' && requestedDraftId) {
      const current = await Challenge.findOne({
        _id: requestedDraftId, uploader: actor._id, isChallenge: true,
        isRestricted: { $ne: true }, ...editableDraft,
      }).select('+draftData').lean();
      if (!current) throw new AppError('Challenge draft not found.', 404);
      const previous = isRecord(current.draftData) ? current.draftData : {
        title: current.title, description: current.description, thumbnail: current.thumbnail,
        category: current.category, difficulty: current.difficulty, tags: current.tags,
        durationMinutes: current.durationMinutes || null,
        deadlineAt: current.deadlineAt || null, accessType: current.accessType, inviteAccessType: current.inviteAccessType,
        questions: await Question.find({ quizId: current._id }).sort({ orderIndex: 1, questionNumber: 1 }).lean(),
      };
      const { appendQuestions, ...incoming } = body;
      const previousQuestions: unknown[] = Array.isArray(previous.questions) ? previous.questions : [];
      if (appendQuestions !== undefined) {
        if (!Array.isArray(appendQuestions) || appendQuestions.length < 1 || appendQuestions.length > 10 || incoming.questions !== undefined) {
          throw new AppError('Provide 1 to 10 questions to append.', 400);
        }
        incoming.questions = [...previousQuestions, ...appendQuestions];
      }
      body = {
        ...previous, ...incoming, visibility: 'private',
        expectedUpdatedAt: current.updatedAt?.toISOString(),
      };
    }
    await saveChallengeDraft(req, res, { ...body, questions: await validateChallengeMedia(req, body.questions, true) });
    return;
  }

  let existingDraft: ChallengeDocument | null = null;
  if (requestedDraftId) {
    existingDraft = await Challenge.findOne({
      _id: requestedDraftId,
      uploader: actor._id,
      isChallenge: true,
    }).select('+draftData');
    if (!existingDraft) throw new AppError('Challenge draft not found.', 404);
    if (existingDraft.challengeStatus === 'publishing') {
      throw new AppError('Challenge publication is already in progress.', 409);
    }
    const legacyDraft = [undefined, null, 'active'].includes(existingDraft.challengeStatus)
      && isRecord(existingDraft.metadata) && existingDraft.metadata.savedAsDraft === true && !existingDraft.isPublic;
    if (existingDraft.challengeStatus !== 'draft' && !legacyDraft) {
      res.json({
        success: true,
        message: 'Challenge was already published.',
        data: { challengeId: existingDraft._id, quizId: existingDraft._id, challenge: existingDraft },
      });
      return;
    }
    if (isRecord(existingDraft.draftData)) body = { ...existingDraft.draftData, ...body };
  }

  const { title, description, category, difficulty, thumbnail, duration, deadlineDate, accessType, inviteAccessType, tags, normalizedList, totalMarks } = await validateChallengePublication(req, body);

  const expectedDraftUpdatedAt = existingDraft?.updatedAt;
  const draftId = existingDraft?._id;
  const publication = await withChallengeAuthoringBoundary(async transactional => {
    const currentDraft = draftId ? await Challenge.findOne({ _id: draftId, uploader: actor._id, isChallenge: true }).select('+draftData') : null;
    if (draftId && !currentDraft) throw new AppError('Challenge draft not found.', 404);
    if (currentDraft && ['active', 'ended'].includes(currentDraft.challengeStatus) &&
        !(isRecord(currentDraft.metadata) && currentDraft.metadata.savedAsDraft === true))
      return { challenge: currentDraft, alreadyPublished: true };
    if (currentDraft?.challengeStatus === 'publishing') throw new AppError('Challenge publication is already in progress.', 409);
    if (currentDraft && currentDraft.updatedAt?.getTime() !== expectedDraftUpdatedAt?.getTime())
      throw new AppError('The challenge draft changed. Reload it before publishing.', 409);
    if (deadlineDate <= new Date()) throw new AppError('The deadline must remain in the future when publishing.', 400);
    if (currentDraft) await fenceChallengeForAuthoring(String(currentDraft._id));
    const challengeCode = generateChallengeCode();
    // Embedded question format for Challenge document
    const embeddedQuestions = normalizedList.map((nq) => ({
      questionText: nq.questionText,
      questionType: nq.questionType,
      accessibilityMedia: nq.accessibilityMedia,
      options: nq.questionType === 'checkboxes' || nq.optionsForDoc.some(option => option.accessibilityMedia?.length) ? nq.optionsForDoc : nq.optionStrings,
      ...(nq.correctOption < 0 ? { correctAnswer: nq.correctAnswer } : { correctOption: nq.correctOption }),
      explanation: nq.explanation,
      marks: nq.marks,
    }));

    const challenge = currentDraft || new Challenge();
    const draftDataToRestore = currentDraft?.draftData;
    const draftMetadata = currentDraft?.metadata;
    const draftPublishedAt = currentDraft?.publishedAt;
    let legacyQuestions: QuestionFields[] = [];
    let writingQuestions = false;
    Object.assign(challenge, {
      title: title.trim(),
      challengeCode,
      quizCode: challengeCode,
      description: description.trim(),
      category: category.trim(),
      difficulty,
      thumbnail,
      uploader: actor._id,
      durationMinutes: duration,
      deadlineAt: deadlineDate,
      accessType: accessType === 'invite_only' ? 'invite_only' : 'public',
      visibility: accessType === 'invite_only' ? 'private' : 'public',
      isPublic: false,
      inviteAccessType: accessType === 'invite_only' ? inviteAccessType : null,
      challengeStatus: currentDraft ? 'publishing' : 'draft',
      questions: embeddedQuestions,
      totalQuestions: normalizedList.length,
      questionCount: normalizedList.length,
      totalMarks,
      tags: tags.map((tag) => tag.trim()).filter(Boolean),
      settings: {
        timeLimit: duration,
        timerMode: 'strict',
        instantFeedback: false,
        allowReview: false,
      },
    });
    challenge.set('draftData', undefined);

    // Also insert into shared 'questions' collection so attempt-service has 100% interoperability
    const questionDocs = normalizedList.map((nq, idx) => ({
      quizId: challenge._id,
      questionNumber: idx + 1,
      questionText: nq.questionText,
      accessibilityMedia: nq.accessibilityMedia,
      questionType: nq.questionType,
      options: nq.optionsForDoc,
      correctAnswer: nq.correctAnswer,
      explanation: nq.explanation,
      difficulty,
      category: category.trim(),
      marks: nq.marks,
      orderIndex: idx,
    }));

    await challenge.validate();
    for (const fields of questionDocs) await new Question(fields).validate();
    if (currentDraft) {
      const claim = await Challenge.updateOne({ _id: currentDraft._id, uploader: actor._id, updatedAt: expectedDraftUpdatedAt,
        $and: [editableDraft, draftWriteAvailable()] }, { $set: { challengeStatus: 'publishing' } });
      if (claim.matchedCount !== 1) throw new AppError('Challenge publication changed or is already in progress.', 409);
    }
    try {
      if (currentDraft) legacyQuestions = await Question.find({ quizId: challenge._id }).lean();
      await challenge.save();
      writingQuestions = true;
      if (legacyQuestions.length) await Question.deleteMany({ quizId: challenge._id });
      await Question.insertMany(questionDocs);
      challenge.challengeStatus = 'active';
      challenge.publishedAt ??= new Date();
      challenge.isPublic = accessType === 'public';
      if (isRecord(draftMetadata) && draftMetadata.savedAsDraft) challenge.metadata = { ...draftMetadata, savedAsDraft: false };
      await challenge.save();
    } catch (error) {
      if (transactional) throw error;
      if (writingQuestions) await Question.deleteMany({ quizId: challenge._id });
      if (currentDraft) {
        if (writingQuestions && legacyQuestions.length) await Question.insertMany(legacyQuestions);
        challenge.challengeStatus = 'draft';
        challenge.set('publishedAt', draftPublishedAt);
        challenge.set('questions', []);
        challenge.set('metadata', draftMetadata);
        challenge.set('draftData', draftDataToRestore);
        await challenge.save();
      } else {
        await Challenge.deleteOne({ _id: challenge._id });
      }
      throw error;
    }
    await stageOutboxEvent({
      strict: transactional, deferPublish: transactional,
      eventType: 'challenge.created.v1',
      producer: 'challenge-service',
      data: {
        challengeId: challenge._id.toString(),
        creatorId: actor._id.toString(),
        title: challenge.title,
        category: challenge.category || 'General',
        difficulty: challenge.difficulty || 'Intermediate',
        durationMinutes: duration,
        deadlineAt: deadlineDate.toISOString(),
        accessType: challenge.isPublic ? 'public' : 'invite_only',
        totalQuestions: normalizedList.length,
        totalMarks: challenge.totalMarks,
        tags: challenge.tags || [],
        createdAt: challenge.createdAt ? new Date(challenge.createdAt).toISOString() : new Date().toISOString(),
      },
    });
    return { challenge, alreadyPublished: false };
  });
  const { challenge, alreadyPublished } = publication;
  res.status(alreadyPublished ? 200 : 201).json({
    success: true,
    message: alreadyPublished ? 'Challenge was already published.' : 'Challenge created successfully.',
    data: { challengeId: challenge._id, quizId: challenge._id, challenge },
  });
});

/**
 * GET /api/v1/challenges
 * List challenges with active/ended status filters and search.
 */
export const listChallenges = catchAsync(async (req, res) => {
  const page = Math.max(1, Number.parseInt(typeof req.query.page === 'string' ? req.query.page : '', 10) || 1);
  const requestedLimit = Number.parseInt(typeof req.query.limit === 'string' ? req.query.limit : '', 10);
  const limit = Math.min(
    env.CHALLENGE_LIST_MAX_PAGE_SIZE,
    Math.max(1, requestedLimit || env.CHALLENGE_LIST_DEFAULT_PAGE_SIZE)
  );
  const skip = (page - 1) * limit;

  const status = String(req.query.status || 'active').toLowerCase();
  if (!['active', 'ended'].includes(status)) throw new AppError('Status must be active or ended.', 400);
  const category = req.query.category;
  const difficulty = req.query.difficulty;
  const search = String(req.query.search || req.query.q || '').trim();
  const closest = search && req.query.match === 'closest' ? buildClosestSearch(search, {
    primary: 'title', arrays: ['tags'], literalFields: ['challengeCode'], literalOnly: /^!?qz-/i.test(search),
  }) : null;

  const filter: FilterQuery<ChallengeFields> = {
    isChallenge: true,
    isRestricted: { $ne: true },
    accessType: 'public',
    visibility: 'public',
  };
  const additionalConditions: FilterQuery<ChallengeFields>[] = [];

  const now = new Date();
  if (status === 'active') {
    filter.deadlineAt = { $gt: now };
    filter.challengeStatus = 'active';
  } else if (status === 'ended') {
    filter.challengeStatus = { $in: ['active', 'ended'] };
    additionalConditions.push({ $or: [{ deadlineAt: { $lte: now } }, { challengeStatus: 'ended' }] });
  }

  if (category && category !== 'all' && category !== 'All') {
    const escapedCategory = String(category).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.category = new RegExp(`^${escapedCategory}$`, 'i');
  }
  if (isDifficulty(difficulty) && difficulty !== 'All Levels') filter.difficulty = difficulty;

  if (closest) {
    additionalConditions.push(closest.filter);
  } else if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    additionalConditions.push({ $or: [{ title: regex }, { challengeCode: regex }, { tags: regex }] });
  }
  if (additionalConditions.length) filter.$and = additionalConditions;

  const order = { deadlineAt: status === 'ended' ? -1 : 1, createdAt: -1, _id: 1 } satisfies Record<string, 1 | -1>;
  const uploader = { path: 'uploader', select: 'name username avatar', options: { lean: true } };
  const count = Challenge.countDocuments(filter);
  const pageQuery = closest ? Challenge.aggregate<ChallengeListItem>([
    { $match: filter },
    { $project: { questions: 0, draftData: 0 } },
    { $set: { searchScore: closest.score } },
    { $sort: { searchScore: -1, ...order } }, { $skip: skip }, { $limit: limit },
    { $unset: 'searchScore' },
  ]).option({ maxTimeMS: 5000 }).then(rows => Challenge.populate(rows, uploader))
    : Challenge.find(filter).populate(uploader).sort(order).skip(skip).limit(limit).select('-questions -draftData').lean();
  if (closest) count.maxTimeMS(5000);
  const [challenges, total] = await Promise.all([pageQuery, count]);

  const challengeIds = challenges.map(challenge => challenge._id);
  const database = Challenge.db.db;
  const bookmarks = database && req.user && challengeIds.length
    ? await database.collection<{ quiz: Types.ObjectId }>('quizinteractions')
      .find({ user: req.user._id, type: 'bookmark', quiz: { $in: challengeIds } }, { projection: { quiz: 1 } }).toArray()
    : [];
  const savedIds = new Set(bookmarks.map(bookmark => String(bookmark.quiz)));

  res.json({
    success: true,
    data: {
      challenges: challenges.map(challenge => ({
        ...challenge,
        avgScore: deadlinePassedFor(challenge) ? challenge.avgScore : 0,
        isBookmarked: savedIds.has(String(challenge._id)),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    },
  });
});

/**
 * GET /api/v1/challenges/:idOrCode
 * Resolve challenge by ObjectId or symbolic challengeCode (!QZ-XXXXXX).
 */
export const getChallengeByIdOrCode = catchAsync(async (req, res) => {
  const challenge = await Challenge.findOne(resolveChallengeFilter(req.params.idOrCode, true))
    .populate<{ uploader: { _id: Types.ObjectId; name?: string; username?: string; avatar?: string; bio?: string } | null }>(
      'uploader', 'name username avatar bio',
    );
  if (!challenge) {
    throw new AppError('Challenge not found', 404);
  }

  const isOwner = Boolean(req.user && challenge.uploader && req.user._id.equals(challenge.uploader._id));
  const isAdmin = req.user?.role === 'admin';
  if (['draft', 'publishing'].includes(challenge.challengeStatus) && !isOwner && !isAdmin) {
    throw new AppError('Challenge not found', 404);
  }
  if ((challenge.isRestricted || challenge.accessType !== 'public' || challenge.visibility !== 'public') && !isOwner && !isAdmin) {
    throw new AppError('Challenge not found', 404);
  }
  const deadlinePassed = deadlinePassedFor(challenge);
  const shouldRevealAnswers = deadlinePassed || isOwner;

  const canonicalQuestions = await Question.find({ quizId: challenge._id })
    .select('-metadata -createdAt -updatedAt -__v').sort({ orderIndex: 1, questionNumber: 1, _id: 1 });
  const questions = sanitizeQuestionsForContest(canonicalQuestions.length ? canonicalQuestions : challenge.questions, shouldRevealAnswers);

  const sanitized = {
    ...challenge.toObject(),
    ...(deadlinePassed ? {} : { avgScore: 0 }),
    questions,
    questionCount: questions.length,
    totalQuestions: questions.length,
    deadlinePassed,
  };

  res.json({
    success: true,
    data: {
      challenge: sanitized,
      quiz: sanitized, // Backward compatibility alias
      deadlinePassed: Boolean(deadlinePassed),
    },
  });
});

/**
 * PUT /api/v1/challenges/:idOrCode
 * Update challenge metadata.
 */
export const updateChallenge = catchAsync(async (req, res) => {
  const body = challengeBody(req.body);
  const actor = challengeActor(req);
  const challenge = await withChallengeAuthoringBoundary(async () => {
    const challenge = await Challenge.findOne(resolveChallengeFilter(req.params.idOrCode));
    if (!challenge) throw new AppError('Challenge not found', 404);

    if (!actor._id.equals(challenge.uploader) && actor.role !== 'admin') {
      throw new AppError('You are not authorized to update this challenge.', 403);
    }

    if (challenge.challengeStatus === 'publishing') throw new AppError('Challenge publication is in progress. Retry after it finishes.', 409);
    await fenceChallengeForAuthoring(String(challenge._id));
    const { title, description, thumbnail, tags, category, difficulty } = body;

    if (title !== undefined) {
      if (typeof title !== 'string' || title.trim().length < 3) throw new AppError('Title must be at least 3 characters.', 400);
      challenge.title = title.trim();
    }
    if (description !== undefined) {
      if (typeof description !== 'string') throw new AppError('Description must be a string.', 400);
      challenge.description = description.trim();
    }
    if (thumbnail !== undefined && thumbnail !== null && typeof thumbnail !== 'string') {
      throw new AppError('Thumbnail must be a string or null.', 400);
    }
    if (thumbnail !== undefined) challenge.thumbnail = thumbnail;
    if (category !== undefined) {
      if (typeof category !== 'string' || !category.trim()) throw new AppError('Category must be a non-empty string.', 400);
      challenge.category = category.trim();
    }
    if (difficulty !== undefined) {
      if (!isDifficulty(difficulty)) {
        throw new AppError('Difficulty must be Beginner, Intermediate, Advanced, or All Levels.', 400);
      }
      challenge.difficulty = difficulty;
    }
    if (tags !== undefined) {
      if (!Array.isArray(tags) || !tags.every(isString)) {
        throw new AppError('Tags must be an array of strings.', 400);
      }
      challenge.tags = tags.map((tag) => tag.trim()).filter(Boolean);
    }

    await challenge.save();

    return challenge;
  });
  res.json({
    success: true,
    message: 'Challenge updated successfully.',
    data: { challenge: deadlinePassedFor(challenge) ? challenge : { ...challenge.toObject(), avgScore: 0 } },
  });
});

/**
 * DELETE /api/v1/challenges/:idOrCode
 */
export const deleteChallenge = catchAsync(async (req, res) => {
  const actor = challengeActor(req);
  await withChallengeAuthoringBoundary(async () => {
    const challenge = await Challenge.findOne(resolveChallengeFilter(req.params.idOrCode));
    if (!challenge) throw new AppError('Challenge not found', 404);

    if (!actor._id.equals(challenge.uploader) && actor.role !== 'admin') {
      throw new AppError('You are not authorized to delete this challenge.', 403);
    }

    await fenceChallengeForAuthoring(String(challenge._id));
    const competitiveAttemptCount = await Attempt.countDocuments({
      quizId: challenge._id,
      userId: { $ne: null },
      isPractice: { $ne: true },
    });
    if (competitiveAttemptCount > 0) {
      throw new AppError('A challenge with competitive participation cannot be deleted.', 409);
    }

    await Question.deleteMany({ quizId: challenge._id });
    await challenge.deleteOne();

  });
  res.json({
    success: true,
    message: 'Challenge deleted successfully.',
  });
});
