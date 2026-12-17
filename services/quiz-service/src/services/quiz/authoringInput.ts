import type { QuizFields } from '../../models/Quiz.model.js';
import { AppError } from '../../middleware/error.middleware.js';
import { normalizeMediaClips, stableOptionId } from '../questionMediaPolicy.js';
import { isRecord } from '../../utils/requestValues.js';

export const normalizeCoverReference = (thumbnail: unknown) => {
  const value = String(thumbnail || '').trim();
  if (value.startsWith('data:')) {
    throw new AppError('Inline image data is not accepted. Upload the image through the media service.', 400);
  }
  return value;
};

export const clampPagination = (query: { page?: unknown; limit?: unknown }) => {
  const page = Math.max(parseInt(String(query.page), 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(String(query.limit), 10) || 10, 1), 100);
  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
};

export const getQuizTotalMarks = (questions: readonly { marks?: unknown }[]) => {
  return questions.reduce((sum, question) => {
    const marks = Number(question.marks);
    return sum + (Number.isFinite(marks) && marks >= 0 ? marks : 1);
  }, 0);
};

export function getDraftReadiness(draft: Pick<QuizFields, 'title' | 'category' | 'questionCount'> &
  Partial<Pick<QuizFields, 'description' | 'thumbnail'>>) {
  let score = 0;
  if (draft.title && draft.title !== 'Untitled Quiz') score += 25;
  if (draft.category && draft.category !== 'General') score += 15;
  if (draft.questionCount > 0) score += 35;
  if (draft.description) score += 10;
  if (draft.thumbnail) score += 15;
  return Math.min(100, Math.max(15, score));
}

export const normalizeVisibility = (visibility: unknown, fallback: QuizFields['visibility'] = 'private') => {
  return visibility === 'public' || visibility === 'private' || visibility === 'unlisted' ? visibility : fallback;
};

export const normalizeDifficulty = (difficulty: unknown): QuizFields['difficulty'] => {
  if (!difficulty) return 'All Levels';
  const val = String(difficulty).trim().toLowerCase();
  if (val === 'beginner' || val === 'easy') return 'Beginner';
  if (val === 'intermediate' || val === 'medium') return 'Intermediate';
  if (val === 'advanced' || val === 'hard') return 'Advanced';
  if (val === 'all levels' || val === 'all') return 'All Levels';
  return 'All Levels';
};

export const assertExpectedVersion = (quiz: { version?: number; updatedAt?: Date }, rawExpectedVersion: unknown) => {
  if (rawExpectedVersion === undefined || rawExpectedVersion === null || rawExpectedVersion === '') return;
  const expected = Number(rawExpectedVersion);
  const currentVersion = Number(quiz?.version || 1);
  if (Number.isInteger(expected) && expected !== currentVersion) {
    throw new AppError(
      `Version conflict: this quiz was modified elsewhere (expected v${expected}, current v${currentVersion}). Reload or resolve the conflict before saving.`,
      409,
      [{
        code: 'VERSION_CONFLICT',
        serverVersion: currentVersion,
        serverUpdatedAt: quiz?.updatedAt || null,
      }]
    );
  }
};

export const normalizeQuizSections = (rawSections: unknown): QuizFields['sections'] => {
  if (!Array.isArray(rawSections)) return [];
  const sections: readonly unknown[] = rawSections;
  return sections
    .filter(isRecord)
    .slice(0, 50)
    .map((sec, idx) => ({
      id: String(sec.id || `sec_${idx + 1}`).trim().slice(0, 80) || `sec_${idx + 1}`,
      title: String(sec.title || `Section ${idx + 1}`).trim().slice(0, 100) || `Section ${idx + 1}`,
      description: String(sec.description || '').trim().slice(0, 300),
      orderIndex: Number.isFinite(Number(sec.orderIndex)) ? Number(sec.orderIndex) : idx,
    }));
};

export const normalizeManualQuestion = (input: unknown, index: number) => {
  if (!isRecord(input)) throw new AppError(`Question ${index + 1} must be an object`, 400);
  const q = input;
  const questionType = q.questionType || q.type || 'multiple_choice';
  const hasChoices = questionType === 'multiple_choice' || questionType === 'checkboxes' || questionType === 'dropdown';
  const rawOptions: readonly unknown[] = Array.isArray(q.options) ? q.options : [];
  const options = hasChoices
    ? rawOptions.map((inputOption, optionIndex) => {
        const option = isRecord(inputOption) ? inputOption : {};
        const accessibilityMedia = normalizeMediaClips(option.accessibilityMedia);
        const label = String(option.label || String.fromCharCode(65 + optionIndex)).trim().toUpperCase();
        return {
          label,
          optionId: stableOptionId(inputOption),
          accessibilityMedia,
          text: String(option.text || option.optionText || (accessibilityMedia.length ? '' : `Option ${optionIndex + 1}`)).trim(),
          isCorrect: option.isCorrect === true,
        };
      }).filter(option => option.text || option.accessibilityMedia.length)
    : [];

  let correctAnswer: unknown = q.correctAnswer ?? q.correctAnswers ?? null;
  if (hasChoices) {
    const correctLabels = options.filter((option) => option.isCorrect).map((option) => option.label);
    if (questionType === 'checkboxes') {
      correctAnswer = Array.isArray(correctAnswer) && correctAnswer.length ? correctAnswer : correctLabels;
    } else {
      correctAnswer = Array.isArray(correctAnswer) ? correctAnswer[0] || correctLabels[0] || null : correctAnswer || correctLabels[0] || null;
    }
  }

  const accessibilityMedia = normalizeMediaClips(q.accessibilityMedia);
  const media = isRecord(q.media) ? q.media : undefined;
  const grid = isRecord(q.grid) ? q.grid : undefined;
  return {
    accessibilityMedia,
    explanationMedia: normalizeMediaClips(q.explanationMedia),
    sectionId: q.sectionId ? String(q.sectionId).trim().slice(0, 80) : null,
    tags: Array.isArray(q.tags) ? q.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 15) : [],
    ...(q.sourceBankQuestionId && /^[a-f\d]{24}$/i.test(String(q.sourceBankQuestionId))
      ? { sourceBankQuestionId: String(q.sourceBankQuestionId) }
      : {}),
    questionNumber: q.questionNumber || index + 1,
    questionText: String(q.questionText ?? q.question ?? (accessibilityMedia.length ? '' : `Question ${index + 1}`)).trim(),
    questionType,
    options,
    correctAnswer,
    explanation: String(q.explanation || '').trim(),
    difficulty: normalizeDifficulty(q.difficulty),
    category: String(q.category || 'General').trim() || 'General',
    marks: Number.isFinite(Number(q.marks)) ? Math.max(Number(q.marks), 0) : 1,
    negativeMarks: Number.isFinite(Number(q.negativeMarks)) ? Math.max(Number(q.negativeMarks), 0) : 0,
    orderIndex: Number.isFinite(Number(q.orderIndex)) ? Number(q.orderIndex) : index,
    media: media?.url ? { type: media.type || 'image', url: String(media.url).trim() } : undefined,
    grid: grid
      ? {
          rows: grid.rows || [],
          columns: grid.columns || grid.cols || [],
        }
      : undefined,
    settings: q.settings || {},
    metadata: q.metadata || {},
  };
};
