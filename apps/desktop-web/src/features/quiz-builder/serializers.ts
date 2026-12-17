import { createBuilderId } from './editorState';
import {
  QUESTION_OPTION_LABELS,
  type BuilderDifficulty,
  type BuilderMediaClip,
  type BuilderMode,
  type BuilderOption,
  type BuilderQuestion,
  type BuilderQuestionType,
  type BuilderQuizData,
  type BuilderSection,
  type BuilderTimerMode,
  type ChallengeAccessType,
  type ChallengeInviteAccessType,
} from './types';

function normalizeMediaClips(rawClips: unknown): BuilderMediaClip[] {
  if (!Array.isArray(rawClips)) return [];
  return rawClips
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item))
    .map((clip) => ({ ...clip }));
}

export interface PreviewOptionItem {
  id: string;
  label: string;
  originalLabel: string;
  text: string;
  isCorrect: boolean;
  accessibilityMedia: BuilderMediaClip[];
}

export interface PreviewQuestionItem {
  id: string;
  questionNumber: number;
  questionText: string;
  questionType: BuilderQuestionType;
  options: PreviewOptionItem[];
  correctAnswerText: string;
  correctLabels: string[];
  explanation: string;
  explanationMedia: BuilderMediaClip[];
  sectionId?: string | null;
  sectionTitle?: string;
  marks: number;
  negativeMarks: number;
  accessibilityMedia: BuilderMediaClip[];
}

export interface ParticipantPreviewQuiz {
  _id: string;
  title: string;
  description: string;
  category: string;
  difficulty: BuilderDifficulty;
  visibility: 'public' | 'private';
  thumbnail: string;
  tags: string[];
  isChallenge: boolean;
  durationMinutes: number;
  deadlineAt: string | null;
  accessType: ChallengeAccessType;
  questionCount: number;
  totalMarks: number;
  settings: BuilderQuizData['settings'];
  questions: PreviewQuestionItem[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNumber = (value: unknown, fallback = 0): number => {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
};

const normalizeQuestionType = (rawType: unknown): BuilderQuestionType => {
  if (
    rawType === 'checkboxes' ||
    rawType === 'dropdown' ||
    rawType === 'true_false' ||
    rawType === 'short_answer'
  ) {
    return rawType;
  }
  return 'multiple_choice';
};

const normalizeDifficulty = (rawDiff: unknown): BuilderDifficulty => {
  const lower = asString(rawDiff).toLowerCase();
  if (lower === 'beginner' || lower === 'easy') return 'Beginner';
  if (lower === 'advanced' || lower === 'hard') return 'Advanced';
  if (lower === 'all levels' || lower === 'all') return 'All Levels';
  return 'Intermediate';
};

const toBankDifficulty = (
  diff: BuilderDifficulty | string | undefined
): 'Beginner' | 'Intermediate' | 'Advanced' | 'All Levels' => {
  return normalizeDifficulty(diff);
};

const normalizeTimerMode = (rawMode: unknown): BuilderTimerMode => {
  if (rawMode === 'soft' || rawMode === 'strict') return rawMode;
  return 'none';
};

const extractCorrectLabelSet = (correctAnswer: unknown): Set<string> => {
  const result = new Set<string>();
  if (Array.isArray(correctAnswer)) {
    for (const item of correctAnswer) {
      if (typeof item === 'string' && item.trim()) {
        result.add(item.trim().toUpperCase());
      }
    }
  } else if (typeof correctAnswer === 'string' && correctAnswer.trim()) {
    result.add(correctAnswer.trim().toUpperCase());
  }
  return result;
};

export function hydrateQuestionFromServer(raw: unknown, index = 0): BuilderQuestion {
  const rec = isRecord(raw) ? raw : {};
  const rawType = normalizeQuestionType(rec['questionType'] ?? rec['type']);
  const correctLabels = extractCorrectLabelSet(rec['correctAnswer']);

  const rawOptions = Array.isArray(rec['options']) ? rec['options'] : [];
  const options: BuilderOption[] = rawOptions.filter(isRecord).map((opt, optIdx) => {
    const label = asString(opt['label'], QUESTION_OPTION_LABELS[optIdx] ?? String(optIdx + 1));
    const optId = asString(opt['optionId'] ?? opt['id'] ?? opt['_id'], createBuilderId('opt'));
    const markedCorrect =
      opt['isCorrect'] === true ||
      correctLabels.has(label.toUpperCase()) ||
      correctLabels.has(String(optIdx));

    return {
      id: optId,
      label,
      text: asString(opt['text'], ''),
      isCorrect: markedCorrect,
      accessibilityMedia: normalizeMediaClips(opt['accessibilityMedia']),
    };
  });

  if (options.length === 0 && rawType === 'true_false') {
    const ansLower = asString(rec['correctAnswer'], 'true').toLowerCase();
    options.push(
      { id: createBuilderId('opt'), label: 'A', text: 'True', isCorrect: ansLower !== 'false', accessibilityMedia: [] },
      { id: createBuilderId('opt'), label: 'B', text: 'False', isCorrect: ansLower === 'false', accessibilityMedia: [] }
    );
  } else if (options.length < 2 && rawType !== 'short_answer') {
    while (options.length < 2) {
      options.push({
        id: createBuilderId('opt'),
        label: QUESTION_OPTION_LABELS[options.length] ?? String(options.length + 1),
        text: '',
        isCorrect: options.length === 0,
        accessibilityMedia: [],
      });
    }
  }

  let correctAnswerText = asString(rec['correctAnswerText'], '');
  if (!correctAnswerText && rawType === 'short_answer' && typeof rec['correctAnswer'] === 'string') {
    correctAnswerText = rec['correctAnswer'];
  }

  const rawSourceId = rec['sourceBankQuestionId'];
  const sourceBankQuestionId = typeof rawSourceId === 'string' && rawSourceId ? rawSourceId : null;

  const rawTags = Array.isArray(rec['tags']) ? rec['tags'] : [];
  const tags = rawTags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0);
  const rawSectionId = rec['sectionId'];
  const sectionId = typeof rawSectionId === 'string' && rawSectionId.trim().length > 0 ? rawSectionId : null;

  return {
    id: asString(rec['id'] ?? rec['_id'], createBuilderId(`q_${index}`)),
    type: rawType,
    question: asString(rec['questionText'] ?? rec['question'], ''),
    options,
    correctAnswerText,
    explanation: asString(rec['explanation'], ''),
    explanationMedia: normalizeMediaClips(rec['explanationMedia']),
    marks: Math.max(1, asNumber(rec['marks'], 1)),
    negativeMarks: Math.max(0, asNumber(rec['negativeMarks'], 0)),
    difficulty: normalizeDifficulty(rec['difficulty']),
    category: asString(rec['category'], ''),
    sectionId,
    tags,
    accessibilityMedia: normalizeMediaClips(rec['accessibilityMedia']),
    sourceBankQuestionId,
  };
}

export function fromServerQuizAndQuestions(
  rawQuiz: unknown,
  rawQuestions: unknown[],
  fallbackMode: BuilderMode = 'quiz'
): { data: BuilderQuizData; mode: BuilderMode } {
  const quiz = isRecord(rawQuiz) ? rawQuiz : {};
  const metadata = isRecord(quiz['metadata']) ? quiz['metadata'] : {};
  const draftData = isRecord(metadata['draftData']) ? metadata['draftData'] : {};
  const rawSettings = isRecord(quiz['settings'])
    ? quiz['settings']
    : isRecord(draftData['settings'])
      ? draftData['settings']
      : {};

  const isChallenge = quiz['isChallenge'] === true || fallbackMode === 'challenge';
  const mode: BuilderMode = isChallenge ? 'challenge' : 'quiz';

  const durationMinutes = Math.max(
    1,
    asNumber(quiz['durationMinutes'] ?? rawSettings['timeLimit'], 15)
  );
  const rawDeadline = quiz['deadlineAt'];
  let deadlineAt = '';
  if (typeof rawDeadline === 'string' && rawDeadline) {
    const d = new Date(rawDeadline);
    if (!Number.isNaN(d.getTime())) {
      const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
      deadlineAt = local.toISOString().slice(0, 16);
    }
  }
  if (!deadlineAt) {
    const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    deadlineAt = local.toISOString().slice(0, 16);
  }

  const rawAccessType = asString(quiz['accessType'], 'public');
  const accessType: ChallengeAccessType = rawAccessType === 'invite_only' ? 'invite_only' : 'public';
  const rawInviteAccess = asString(quiz['inviteAccessType'], 'invitation');
  const inviteAccessType: ChallengeInviteAccessType =
    rawInviteAccess === 'approval' ? 'approval' : 'invitation';

  const timerMode = isChallenge ? 'strict' : normalizeTimerMode(rawSettings['timerMode']);
  const timeLimit = isChallenge
    ? durationMinutes
    : timerMode === 'none'
      ? 0
      : Math.max(0, asNumber(rawSettings['timeLimit'], 0));

  const fallbackDraftQuestions = Array.isArray(draftData['questions']) ? draftData['questions'] : [];
  const questionSource = rawQuestions.length > 0 ? rawQuestions : fallbackDraftQuestions;
  const questions = questionSource.map((q, idx) => hydrateQuestionFromServer(q, idx));

  const rawTags = Array.isArray(quiz['tags']) ? quiz['tags'] : [];
  const tags = rawTags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0);
  const rawSections = Array.isArray(quiz['sections'])
    ? quiz['sections']
    : Array.isArray(draftData['sections'])
      ? draftData['sections']
      : [];
  const sections: BuilderSection[] = rawSections
    .filter(isRecord)
    .map((sec, idx) => ({
      id: asString(sec['id'], createBuilderId('sec')),
      title: asString(sec['title'], `Section ${idx + 1}`),
      description: asString(sec['description'], ''),
      orderIndex: asNumber(sec['orderIndex'], idx),
    }));
  const serverVersion = typeof quiz['version'] === 'number' && Number.isFinite(quiz['version']) ? quiz['version'] : 1;

  return {
    mode,
    data: {
      title: asString(quiz['title'], isChallenge ? 'Untitled Challenge' : 'Untitled Quiz'),
      description: asString(quiz['description'], ''),
      category: asString(quiz['category'], 'General'),
      difficulty: normalizeDifficulty(quiz['difficulty']),
      visibility: quiz['visibility'] === 'public' || quiz['isPublic'] === true ? 'public' : 'private',
      coverUrl: asString(quiz['thumbnail'] ?? quiz['coverUrl'], ''),
      tags,
      version: serverVersion,
      sections,
      settings: {
        timerMode,
        timeLimit,
        instantFeedback: !isChallenge && rawSettings['instantFeedback'] === true,
        shuffleQuestions: rawSettings['shuffleQuestions'] === true,
        shuffleOptions: rawSettings['shuffleOptions'] === true,
        showExplanation: rawSettings['showExplanation'] !== false,
        allowReview: !isChallenge && rawSettings['allowReview'] !== false,
      },
      challenge: {
        durationMinutes,
        deadlineAt,
        accessType,
        inviteAccessType,
      },
      questions,
    },
  };
}

export function fromBankQuestion(bankItem: unknown): BuilderQuestion {
  const hydrated = hydrateQuestionFromServer(bankItem, 0);
  const rec = isRecord(bankItem) ? bankItem : {};
  const bankId = asString(rec['_id'] ?? rec['id'], '');
  return {
    ...hydrated,
    id: createBuilderId('q'),
    options: hydrated.options.map((opt) => ({
      ...opt,
      id: createBuilderId('opt'),
    })),
    sourceBankQuestionId: bankId || null,
  };
}

export function toBankQuestionPayload(
  question: BuilderQuestion,
  quizData: BuilderQuizData
): Record<string, unknown> {
  const options = question.options.map((opt, idx) => ({
    optionId: opt.id,
    label: QUESTION_OPTION_LABELS[idx] ?? String(idx + 1),
    text: opt.text,
    isCorrect: opt.isCorrect,
    accessibilityMedia: opt.accessibilityMedia ?? [],
  }));

  let correctAnswer: unknown = null;
  if (question.type === 'short_answer') {
    correctAnswer = question.correctAnswerText;
  } else if (question.type === 'checkboxes') {
    correctAnswer = options.filter((o) => o.isCorrect).map((o) => o.label);
  } else {
    correctAnswer = options.find((o) => o.isCorrect)?.label ?? 'A';
  }

  return {
    questionText: question.question,
    questionType: question.type,
    options,
    correctAnswer,
    explanation: question.explanation,
    category: question.category || quizData.category || 'General',
    difficulty: toBankDifficulty(question.difficulty || quizData.difficulty),
    tags: quizData.tags ?? [],
    accessibilityMedia: question.accessibilityMedia,
  };
}

export function toBackendQuestionPayload(
  question: BuilderQuestion,
  index: number
): Record<string, unknown> {
  const mappedOptions = question.options.map((opt, optIndex) => ({
    optionId: opt.id,
    label: QUESTION_OPTION_LABELS[optIndex] ?? String(optIndex + 1),
    text: opt.text,
    isCorrect: opt.isCorrect,
    accessibilityMedia: opt.accessibilityMedia ?? [],
  }));

  let correctAnswer: unknown = null;
  if (question.type === 'short_answer') {
    correctAnswer = question.correctAnswerText;
  } else if (question.type === 'checkboxes') {
    correctAnswer = mappedOptions.filter((o) => o.isCorrect).map((o) => o.label);
  } else {
    correctAnswer = mappedOptions.find((o) => o.isCorrect)?.label ?? 'A';
  }

  return {
    id: question.id,
    orderIndex: index,
    questionNumber: index + 1,
    question: question.question,
    questionText: question.question,
    type: question.type,
    questionType: question.type,
    options: mappedOptions,
    correctAnswer,
    correctAnswerText: question.correctAnswerText,
    explanation: question.explanation,
    explanationMedia: question.explanationMedia ?? [],
    marks: Math.max(1, question.marks || 1),
    negativeMarks: Math.max(0, question.negativeMarks || 0),
    difficulty: question.difficulty,
    category: question.category,
    ...(question.sectionId ? { sectionId: question.sectionId } : {}),
    ...(question.tags?.length ? { tags: question.tags } : {}),
    accessibilityMedia: question.accessibilityMedia,
    ...(question.sourceBankQuestionId ? { sourceBankQuestionId: question.sourceBankQuestionId } : {}),
  };
}

function deterministicShuffle<T>(items: T[], seedInput: number): T[] {
  const copy = [...items];
  let seed = seedInput || 1;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    seed = (seed * 9301 + 49297) % 233280;
    const j = Math.floor((seed / 233280) * (i + 1));
    const temp = copy[i];
    const swap = copy[j];
    if (temp !== undefined && swap !== undefined) {
      copy[i] = swap;
      copy[j] = temp;
    }
  }
  return copy;
}

export function toParticipantPreviewQuiz(
  data: BuilderQuizData,
  mode: BuilderMode,
  options: { applyShuffle?: boolean; seed?: number } = {}
): ParticipantPreviewQuiz {
  const isChallenge = mode === 'challenge';
  const applyShuffle = options.applyShuffle === true;
  const seedBase = options.seed ?? 42;

  const baseQuestions =
    applyShuffle && data.settings.shuffleQuestions
      ? deterministicShuffle(data.questions, seedBase)
      : data.questions;

  const mappedQuestions: PreviewQuestionItem[] = baseQuestions.map((q, qIdx) => {
    const rawOptions: PreviewOptionItem[] = q.options.map((opt, optIdx) => {
      const origLabel = QUESTION_OPTION_LABELS[optIdx] ?? String(optIdx + 1);
      return {
        id: opt.id,
        label: origLabel,
        originalLabel: origLabel,
        text: opt.text,
        isCorrect: opt.isCorrect,
        accessibilityMedia: opt.accessibilityMedia ?? [],
      };
    });

    const orderedOptions =
      applyShuffle && data.settings.shuffleOptions && q.type !== 'true_false' && q.type !== 'short_answer'
        ? deterministicShuffle(rawOptions, seedBase + qIdx + 7).map((opt, displayIdx) => ({
            ...opt,
            label: QUESTION_OPTION_LABELS[displayIdx] ?? String(displayIdx + 1),
          }))
        : rawOptions;

    const correctLabels = orderedOptions.filter((o) => o.isCorrect).map((o) => o.label);
    const sectionMap = new Map((data.sections ?? []).map((s) => [s.id, s.title]));
    const sectionTitle = q.sectionId ? sectionMap.get(q.sectionId) : undefined;

    return {
      id: q.id,
      questionNumber: qIdx + 1,
      questionText: q.question.trim() || `Untitled Question ${qIdx + 1}`,
      questionType: q.type,
      options: orderedOptions,
      correctAnswerText: q.correctAnswerText,
      correctLabels,
      explanation: q.explanation,
      explanationMedia: q.explanationMedia ?? [],
      ...(q.sectionId ? { sectionId: q.sectionId } : {}),
      ...(sectionTitle ? { sectionTitle } : {}),
      marks: Math.max(1, q.marks || 1),
      negativeMarks: Math.max(0, q.negativeMarks || 0),
      accessibilityMedia: q.accessibilityMedia,
    };
  });

  const totalMarks = mappedQuestions.reduce((sum, q) => sum + q.marks, 0);

  return {
    _id: 'preview-unsaved',
    title: data.title.trim() || (isChallenge ? 'Untitled Challenge' : 'Untitled Quiz'),
    description: data.description,
    category: data.category || 'General',
    difficulty: data.difficulty,
    visibility: data.visibility,
    thumbnail: data.coverUrl,
    tags: data.tags,
    isChallenge,
    durationMinutes: isChallenge ? data.challenge.durationMinutes : data.settings.timeLimit,
    deadlineAt: isChallenge ? data.challenge.deadlineAt || null : null,
    accessType: data.challenge.accessType,
    questionCount: mappedQuestions.length,
    totalMarks,
    settings: data.settings,
    questions: mappedQuestions,
  };
}
