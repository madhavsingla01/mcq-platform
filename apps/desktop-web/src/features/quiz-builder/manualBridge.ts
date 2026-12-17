import { QUESTION_OPTION_LABELS, type BuilderDifficulty, type BuilderMediaClip, type BuilderMode, type BuilderOption, type BuilderQuestion, type BuilderQuestionType, type BuilderQuizData } from './types';
import { createBuilderId } from './editorState';
import { withMediaIds } from '../../utils/builderMediaState';

export interface ManualBuilderQuestionShape {
  id: string;
  text: string;
  type: string;
  options: string[];
  optionIds?: string[] | undefined;
  optionMedia?: Record<string, BuilderMediaClip[]> | undefined;
  correctIndex: number;
  correctIndexes: number[];
  shortAnswer: string;
  marks: number;
  negativeMarks: number;
  explanation: string;
  explanationMedia?: BuilderMediaClip[] | undefined;
  difficulty: string;
  category: string;
  sectionId?: string | null | undefined;
  tags?: string[] | undefined;
  mediaUrl?: string | undefined;
  accessibilityMedia?: BuilderMediaClip[] | undefined;
  sourceBankQuestionId?: string | null | undefined;
  activeTab?: string | undefined;
}

export interface ManualBuilderSectionShape {
  id: string;
  title: string;
  description: string;
  orderIndex: number;
}

export interface ManualBuilderSnapshotInput {
  isChallengeBuilder: boolean;
  title: string;
  description: string;
  coverImage: string;
  category: string;
  difficulty: string;
  visibility: string;
  tags: string[];
  sections?: ManualBuilderSectionShape[] | undefined;
  version?: number | undefined;
  timerMode: string;
  timeLimit: number;
  instantFeedback: boolean;
  allowReview: boolean;
  showExplanation: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  challengeDuration: number;
  challengeDeadline: string;
  challengeAccessType: string;
  challengeInviteAccessType: string;
  questions: ManualBuilderQuestionShape[];
}

function normalizeQuestionType(raw: string | undefined): BuilderQuestionType {
  if (
    raw === 'checkboxes' ||
    raw === 'dropdown' ||
    raw === 'true_false' ||
    raw === 'short_answer'
  ) {
    return raw;
  }
  return 'multiple_choice';
}

export function normalizeBuilderDifficulty(
  raw: string | undefined,
  fallback: BuilderDifficulty = 'Intermediate'
): BuilderDifficulty {
  const lower = (raw ?? '').trim().toLowerCase();
  if (lower === 'beginner' || lower === 'easy') return 'Beginner';
  if (lower === 'advanced' || lower === 'hard') return 'Advanced';
  if (lower === 'all levels' || lower === 'all') return 'All Levels';
  if (lower === 'intermediate' || lower === 'medium') return 'Intermediate';
  return fallback;
}

export function toBuilderQuizDataFromManualState(
  input: ManualBuilderSnapshotInput
): BuilderQuizData {
  const quizDifficulty = normalizeBuilderDifficulty(input.difficulty, 'All Levels');
  const fallbackQDiff: BuilderDifficulty =
    quizDifficulty === 'All Levels' ? 'Intermediate' : quizDifficulty;

  const mappedQuestions: BuilderQuestion[] = input.questions.map((q, qIdx) => {
    const qType = normalizeQuestionType(q.type);
    const rawOptions = Array.isArray(q.options) ? q.options : [];
    const optionIds = Array.isArray(q.optionIds) ? q.optionIds : [];
    const optionMediaMap = q.optionMedia ?? {};

    let mappedOptions: BuilderOption[] = [];
    if (qType === 'true_false') {
      const firstLabel = rawOptions[0] || 'True';
      const secondLabel = rawOptions[1] || 'False';
      const id0 = optionIds[0] || createBuilderId('opt');
      const id1 = optionIds[1] || createBuilderId('opt');
      mappedOptions = [
        {
          id: id0,
          label: 'A',
          text: firstLabel,
          isCorrect: q.correctIndex === 0,
          accessibilityMedia: optionMediaMap[id0] ?? [],
        },
        {
          id: id1,
          label: 'B',
          text: secondLabel,
          isCorrect: q.correctIndex === 1,
          accessibilityMedia: optionMediaMap[id1] ?? [],
        },
      ];
    } else if (qType !== 'short_answer') {
      const correctSet = new Set(Array.isArray(q.correctIndexes) ? q.correctIndexes : []);
      mappedOptions = rawOptions.map((optText, optIdx) => {
        const optId = optionIds[optIdx] || createBuilderId('opt');
        const isCorrect =
          qType === 'checkboxes' ? correctSet.has(optIdx) : q.correctIndex === optIdx;
        return {
          id: optId,
          label: QUESTION_OPTION_LABELS[optIdx] ?? String(optIdx + 1),
          text: optText,
          isCorrect,
          accessibilityMedia: optionMediaMap[optId] ?? [],
        };
      });
    }

    const qDiff =
      q.difficulty && q.difficulty !== 'Inherit'
        ? normalizeBuilderDifficulty(q.difficulty, fallbackQDiff)
        : fallbackQDiff;

    return {
      id: q.id || createBuilderId(`q_${qIdx}`),
      type: qType,
      question: q.text ?? '',
      options: mappedOptions,
      correctAnswerText: q.shortAnswer ?? '',
      explanation: q.explanation ?? '',
      explanationMedia: Array.isArray(q.explanationMedia) ? q.explanationMedia : [],
      marks: Math.max(1, Number(q.marks) || 1),
      negativeMarks: Math.max(0, Number(q.negativeMarks) || 0),
      difficulty: qDiff,
      category: q.category || input.category || 'General',
      sectionId: q.sectionId ?? null,
      tags: Array.isArray(q.tags) ? q.tags : [],
      accessibilityMedia: Array.isArray(q.accessibilityMedia) ? q.accessibilityMedia : [],
      sourceBankQuestionId: q.sourceBankQuestionId ?? null,
    };
  });

  const timerMode =
    input.isChallengeBuilder
      ? 'strict'
      : input.timerMode === 'soft' || input.timerMode === 'strict'
        ? input.timerMode
        : 'none';

  return {
    title: input.title,
    description: input.description,
    category: input.category || 'General',
    difficulty: quizDifficulty,
    visibility: input.visibility === 'private' ? 'private' : 'public',
    coverUrl: input.coverImage,
    tags: Array.isArray(input.tags) ? input.tags : [],
    sections: Array.isArray(input.sections) ? input.sections : [],
    ...(typeof input.version === 'number' ? { version: input.version } : {}),
    settings: {
      timerMode,
      timeLimit: input.isChallengeBuilder
        ? Math.max(1, Number(input.challengeDuration) || 15)
        : timerMode === 'none'
          ? 0
          : Math.max(0, Number(input.timeLimit) || 0),
      instantFeedback: !input.isChallengeBuilder && input.instantFeedback === true,
      shuffleQuestions: input.shuffleQuestions === true,
      shuffleOptions: input.shuffleOptions === true,
      showExplanation: input.showExplanation !== false,
      allowReview: !input.isChallengeBuilder && input.allowReview !== false,
    },
    challenge: {
      durationMinutes: Math.max(1, Number(input.challengeDuration) || 15),
      deadlineAt: input.challengeDeadline,
      accessType: input.challengeAccessType === 'invite_only' ? 'invite_only' : 'public',
      inviteAccessType: input.challengeInviteAccessType === 'approval' ? 'approval' : 'invitation',
    },
    questions: mappedQuestions,
  };
}

export function builderQuestionToManualQuestion(
  q: BuilderQuestion,
  quizCategory: string
): ManualBuilderQuestionShape {
  const optionIds = q.options.map((opt) => opt.id || createBuilderId('opt'));
  const optionMedia: Record<string, BuilderMediaClip[]> = {};
  q.options.forEach((opt, idx) => {
    const id = optionIds[idx];
    if (id && Array.isArray(opt.accessibilityMedia) && opt.accessibilityMedia.length > 0) {
      optionMedia[id] = opt.accessibilityMedia;
    }
  });

  const firstCorrectIdx = q.options.findIndex((opt) => opt.isCorrect);
  const allCorrectIdxs = q.options
    .map((opt, idx) => (opt.isCorrect ? idx : -1))
    .filter((idx) => idx >= 0);

  const rawOptions =
    q.type === 'true_false'
      ? [q.options[0]?.text || 'True', q.options[1]?.text || 'False']
      : q.type === 'short_answer'
        ? []
        : q.options.map((opt) => opt.text);

  const manualShape: ManualBuilderQuestionShape = {
    id: q.id || createBuilderId('q'),
    text: q.question,
    type: q.type,
    options: rawOptions,
    optionIds,
    optionMedia,
    correctIndex: firstCorrectIdx >= 0 ? firstCorrectIdx : 0,
    correctIndexes: allCorrectIdxs.length > 0 ? allCorrectIdxs : [0],
    shortAnswer: q.correctAnswerText ?? '',
    marks: Math.max(1, q.marks || 1),
    negativeMarks: Math.max(0, q.negativeMarks || 0),
    explanation: q.explanation ?? '',
    explanationMedia: Array.isArray(q.explanationMedia) ? q.explanationMedia : [],
    difficulty: q.difficulty || 'Inherit',
    category: q.category || quizCategory || 'General',
    sectionId: q.sectionId ?? null,
    tags: Array.isArray(q.tags) ? q.tags : [],
    mediaUrl: '',
    accessibilityMedia: Array.isArray(q.accessibilityMedia) ? q.accessibilityMedia : [],
    sourceBankQuestionId: q.sourceBankQuestionId ?? null,
    activeTab: 'content',
  };

  return withMediaIds(manualShape);
}

export function applyBuilderQuizDataToManualState(
  data: BuilderQuizData,
  mode: BuilderMode
): ManualBuilderSnapshotInput {
  return {
    isChallengeBuilder: mode === 'challenge',
    title: data.title,
    description: data.description,
    coverImage: data.coverUrl,
    category: data.category || 'General',
    difficulty: data.difficulty || 'All Levels',
    visibility: data.visibility,
    tags: data.tags,
    sections: Array.isArray(data.sections) ? data.sections : [],
    ...(typeof data.version === 'number' ? { version: data.version } : {}),
    timerMode: data.settings.timerMode,
    timeLimit: data.settings.timeLimit,
    instantFeedback: data.settings.instantFeedback,
    allowReview: data.settings.allowReview,
    showExplanation: data.settings.showExplanation,
    shuffleQuestions: data.settings.shuffleQuestions,
    shuffleOptions: data.settings.shuffleOptions,
    challengeDuration: data.challenge.durationMinutes,
    challengeDeadline: data.challenge.deadlineAt,
    challengeAccessType: data.challenge.accessType,
    challengeInviteAccessType: data.challenge.inviteAccessType,
    questions: data.questions.map((q) => builderQuestionToManualQuestion(q, data.category)),
  };
}
