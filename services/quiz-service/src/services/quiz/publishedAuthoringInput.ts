import type { QuizFields } from '../../models/Quiz.model.js';
import { AppError } from '../../middleware/error.middleware.js';
import { isRecord } from '../../utils/requestValues.js';
import { normalizeMediaClips, stableOptionId } from '../questionMediaPolicy.js';
import { normalizeDifficulty, normalizeManualQuestion, normalizeQuizSections, normalizeVisibility } from './authoringInput.js';

export const normalizeQuestionInput = (question: Record<string, unknown>, index: number) => {
  const questionText = String(question.question || question.questionText || '').trim();

  const accessibilityMedia = normalizeMediaClips(question.accessibilityMedia);
  if (!questionText && !accessibilityMedia.length) {
    throw new AppError(`Question ${index + 1} text is required`, 400);
  }

  const rawOptions: readonly unknown[] = Array.isArray(question.options) ? question.options : [];

  if (rawOptions.length < 2) {
    throw new AppError(`Question ${index + 1} needs at least two options`, 400);
  }

  const correctAnswerInput = question.correctAnswer || question.correct_answer || question.answer;
  const options = rawOptions.map((input, optionIndex) => {
    const option = isRecord(input) ? input : {};
    const label = String(option.label || String.fromCharCode(65 + optionIndex)).trim().toUpperCase();
    const text = String(option.text || option.optionText || option.option_text || '').trim();
    const optionMedia = normalizeMediaClips(option.accessibilityMedia);

    if (!text && !optionMedia.length) {
      throw new AppError(`Question ${index + 1} option ${optionIndex + 1} text is required`, 400);
    }

    return {
      label,
      text,
      optionId: stableOptionId(option),
      accessibilityMedia: optionMedia,
      isCorrect: option.isCorrect === true || option.is_correct === true,
    };
  });

  let correctAnswer = options.find((option) => option.isCorrect)?.label || '';

  if (!correctAnswer && correctAnswerInput) {
    const normalizedAnswer = String(correctAnswerInput).trim().toUpperCase();
    const matchingOption = options.find(
      (option) => option.label === normalizedAnswer || option.text.trim().toUpperCase() === normalizedAnswer
    );

    correctAnswer = matchingOption?.label || '';
  }

  if (!correctAnswer) {
    throw new AppError(`Question ${index + 1} correct answer is required`, 400);
  }

  return {
    questionNumber: index + 1,
    questionText,
    accessibilityMedia,
    explanationMedia: normalizeMediaClips(question.explanationMedia),
    sectionId: question.sectionId ? String(question.sectionId).trim().slice(0, 80) : null,
    tags: Array.isArray(question.tags) ? question.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 15) : [],
    ...(question.sourceBankQuestionId && /^[a-f\d]{24}$/i.test(String(question.sourceBankQuestionId))
      ? { sourceBankQuestionId: String(question.sourceBankQuestionId) }
      : {}),
    options: options.map((option) => ({
      ...option,
      isCorrect: option.label === correctAnswer,
    })),
    correctAnswer,
    explanation: String(question.explanation || '').trim(),
    difficulty: normalizeDifficulty(question.difficulty),
    category: String(question.category || 'General').trim() || 'General',
    marks: Math.max(Number(question.marks ?? 1) || 1, 0),
    negativeMarks: Math.max(Number(question.negativeMarks ?? question.negative_marks ?? 0) || 0, 0),
    orderIndex: Number.isFinite(Number(question.orderIndex ?? question.order_index))
      ? Number(question.orderIndex ?? question.order_index)
      : index,
    metadata: question.metadata || {},
  };
};

export function normalizeQuizEditQuestion(question: Record<string, unknown>, index: number) {
  const type = question.questionType || question.type || 'multiple_choice';
  if (type === 'multiple_choice') return normalizeQuestionInput(question, index);
  const normalized = normalizeManualQuestion(question, index);
  if (!String(question.questionText ?? question.question ?? '').trim() && !normalized.accessibilityMedia.length) {
    throw new AppError(`Question ${index + 1} text is required`, 400);
  }
  const questionNumber = Number(normalized.questionNumber);
  if (!Number.isFinite(questionNumber)) throw new AppError(`Question ${index + 1} number is invalid`, 400);
  return { ...normalized, questionNumber };
}

export const normalizeQuizInput = (payload: Record<string, unknown>) => {
  const title = String(payload.title || '').trim();

  if (!title) {
    throw new AppError('title is required', 400);
  }

  const isChallenge = Boolean(payload.isChallenge);
  let durationMinutes = 0;
  let deadlineAt: Date | null = null;
  let accessType: QuizFields['accessType'] = 'public';
  let inviteAccessType: QuizFields['inviteAccessType'] = null;
  let challengeStatus: QuizFields['challengeStatus'] = 'active';
  const settings = isRecord(payload.settings) ? payload.settings : {};

  if (isChallenge) {
    durationMinutes = Math.max(Number(payload.durationMinutes ?? settings.timeLimit ?? payload.timeLimit ?? 0) || 0, 0);
    if (!durationMinutes || durationMinutes <= 0) {
      throw new AppError('Challenges require a valid duration in minutes', 400);
    }

    if (!payload.deadlineAt) {
      throw new AppError('Challenges require a valid future finalization deadline', 400);
    }
    const deadline = payload.deadlineAt;
    deadlineAt = deadline instanceof Date ? new Date(deadline.getTime()) :
      typeof deadline === 'number' ? new Date(deadline) : new Date(String(deadline));
    if (Number.isNaN(deadlineAt.getTime()) || deadlineAt <= new Date()) {
      throw new AppError('Challenges require a valid future finalization deadline', 400);
    }

    accessType = payload.accessType === 'invite_only' ? 'invite_only' : 'public';
    inviteAccessType = accessType === 'invite_only'
      ? (payload.inviteAccessType === 'approval' ? 'approval' : 'invitation')
      : null;
    if (payload.challengeStatus === 'draft' || payload.challengeStatus === 'ended') challengeStatus = payload.challengeStatus;
  }

  const rawTimerMode = isChallenge ? 'strict' : (payload.timerMode ?? settings.timerMode);
  const timerMode = rawTimerMode === 'soft' || rawTimerMode === 'strict' ? rawTimerMode : 'none';

  return {
    title,
    description: String(payload.description || '').trim(),
    category: String(payload.category || 'General').trim() || 'General',
    difficulty: normalizeDifficulty(payload.difficulty),
    thumbnail: String(payload.thumbnail || '').trim(),
    visibility: normalizeVisibility(payload.visibility, payload.isPublic ? 'public' : 'private'),
    isChallenge,
    deadlineAt,
    durationMinutes,
    accessType,
    inviteAccessType,
    challengeStatus,
    quickModeEnabled: isChallenge ? false : (payload.quickModeEnabled !== false && payload.quick_mode_enabled !== false),
    settings: {
      timeLimit: isChallenge
        ? durationMinutes
        : (timerMode === 'none'
          ? 0
          : Math.max(Number(settings.timeLimit ?? payload.timeLimit ?? durationMinutes) || 0, 0)),
      timerMode,
      instantFeedback: isChallenge ? false : (payload.instantFeedback === true || settings.instantFeedback === true),
      shuffleQuestions: payload.shuffleQuestions === true || settings.shuffleQuestions === true,
      shuffleOptions: payload.shuffleOptions === true || settings.shuffleOptions === true,
      showExplanation: payload.showExplanation !== false && settings.showExplanation !== false,
      allowReview: isChallenge ? false : (payload.allowReview !== false && settings.allowReview !== false),
    },
    tags: Array.isArray(payload.tags)
      ? payload.tags.map((tag) => String(tag).trim()).filter(Boolean).slice(0, 20)
      : [],
    ...(Array.isArray(payload.sections) ? { sections: normalizeQuizSections(payload.sections) } : {}),
  };
};
