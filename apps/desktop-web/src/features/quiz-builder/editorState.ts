import {
  CHALLENGE_MAX_QUESTIONS,
  MAX_UNDO_HISTORY,
  type BuilderChallengeConfig,
  type BuilderDifficulty,
  type BuilderHistoryState,
  type BuilderMode,
  type BuilderOption,
  type BuilderQuestion,
  type BuilderQuestionType,
  type BuilderQuizData,
  type BuilderSection,
  type BuilderSettings,
} from './types';

let localIdSeq = 1;
export const createBuilderId = (prefix = 'qb'): string => {
  localIdSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${localIdSeq}`;
};

export const createEmptyOption = (text = '', isCorrect = false): BuilderOption => ({
  id: createBuilderId('opt'),
  text,
  isCorrect,
  accessibilityMedia: [],
});

export const createEmptyQuestion = (
  overrides: Partial<BuilderQuestion> = {}
): BuilderQuestion => ({
  id: createBuilderId('q'),
  type: 'multiple_choice',
  question: '',
  options: [createEmptyOption('', true), createEmptyOption('', false)],
  correctAnswerText: '',
  explanation: '',
  explanationMedia: [],
  marks: 1,
  negativeMarks: 0,
  difficulty: 'Intermediate',
  category: '',
  sectionId: null,
  tags: [],
  accessibilityMedia: [],
  sourceBankQuestionId: null,
  ...overrides,
});

export const createInitialQuizData = (mode: BuilderMode = 'quiz'): BuilderQuizData => {
  const defaultDeadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  defaultDeadline.setMinutes(defaultDeadline.getMinutes() - defaultDeadline.getTimezoneOffset());

  return {
    title: mode === 'challenge' ? 'Untitled Challenge' : 'Untitled Quiz',
    description: '',
    category: 'General',
    difficulty: mode === 'challenge' ? 'Intermediate' : 'All Levels',
    visibility: 'private',
    coverUrl: '',
    tags: mode === 'challenge' ? ['challenge', 'tournament', 'competition'] : ['quiz', 'practice'],
    version: 1,
    sections: [],
    settings: {
      timerMode: mode === 'challenge' ? 'strict' : 'none',
      timeLimit: mode === 'challenge' ? 15 : 0,
      instantFeedback: false,
      shuffleQuestions: false,
      shuffleOptions: false,
      showExplanation: true,
      allowReview: mode !== 'challenge',
    },
    challenge: {
      durationMinutes: 15,
      deadlineAt: defaultDeadline.toISOString().slice(0, 16),
      accessType: 'public',
      inviteAccessType: 'invitation',
    },
    questions: [createEmptyQuestion()],
  };
};

export const createInitialHistoryState = (
  initialData: BuilderQuizData
): BuilderHistoryState => ({
  past: [],
  present: initialData,
  future: [],
  activeQuestionId: initialData.questions[0]?.id ?? null,
  selectedQuestionIds: [],
  isDirty: false,
  revisionCounter: 0,
  lastCoalesceKey: null,
});

export type BulkFieldPatch = {
  marks?: number;
  negativeMarks?: number;
  difficulty?: BuilderDifficulty;
  category?: string;
};

export type BuilderAction =
  | { type: 'HYDRATE'; payload: BuilderQuizData; activeQuestionId?: string | null }
  | { type: 'MARK_SAVED' }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'SET_ACTIVE_QUESTION'; questionId: string | null }
  | { type: 'TOGGLE_SELECT_QUESTION'; questionId: string }
  | { type: 'SELECT_ALL_QUESTIONS' }
  | { type: 'CLEAR_SELECTION' }
  | {
      type: 'UPDATE_META';
      patch: Partial<
        Pick<
          BuilderQuizData,
          'title' | 'description' | 'category' | 'difficulty' | 'visibility' | 'coverUrl' | 'tags'
        >
      >;
      coalesceKey?: string;
    }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<BuilderSettings>; mode: BuilderMode }
  | { type: 'UPDATE_CHALLENGE'; patch: Partial<BuilderChallengeConfig> }
  | { type: 'ADD_QUESTION'; question?: BuilderQuestion; afterQuestionId?: string | null; mode: BuilderMode }
  | { type: 'INSERT_QUESTIONS'; questions: BuilderQuestion[]; mode: BuilderMode }
  | {
      type: 'UPDATE_QUESTION';
      questionId: string;
      patch: Partial<BuilderQuestion>;
      coalesceKey?: string;
    }
  | { type: 'CHANGE_QUESTION_TYPE'; questionId: string; nextType: BuilderQuestionType }
  | { type: 'DUPLICATE_QUESTION'; questionId: string; mode: BuilderMode }
  | { type: 'DELETE_QUESTION'; questionId: string }
  | { type: 'REORDER_QUESTION'; fromIndex: number; toIndex: number }
  | { type: 'ADD_OPTION'; questionId: string }
  | {
      type: 'UPDATE_OPTION';
      questionId: string;
      optionId: string;
      patch: Partial<BuilderOption>;
      coalesceKey?: string;
    }
  | { type: 'REMOVE_OPTION'; questionId: string; optionId: string }
  | { type: 'TOGGLE_OPTION_CORRECT'; questionId: string; optionId: string }
  | { type: 'BULK_DELETE_SELECTED' }
  | { type: 'BULK_DUPLICATE_SELECTED'; mode: BuilderMode }
  | { type: 'BULK_MOVE_SELECTED'; direction: 'top' | 'bottom' | 'up' | 'down' }
  | { type: 'BULK_UPDATE_FIELDS'; patch: BulkFieldPatch }
  | { type: 'ADD_SECTION'; title?: string; description?: string }
  | { type: 'UPDATE_SECTION'; sectionId: string; patch: Partial<Pick<BuilderSection, 'title' | 'description'>> }
  | { type: 'REMOVE_SECTION'; sectionId: string }
  | { type: 'REORDER_SECTION'; fromIndex: number; toIndex: number };

function commitNextPresent(
  state: BuilderHistoryState,
  nextPresent: BuilderQuizData,
  options: {
    coalesceKey?: string | undefined;
    activeQuestionId?: string | null | undefined;
    selectedQuestionIds?: string[] | undefined;
  } = {}
): BuilderHistoryState {
  const canCoalesce =
    Boolean(options.coalesceKey) &&
    options.coalesceKey === state.lastCoalesceKey &&
    state.past.length > 0;

  const nextPast = canCoalesce
    ? state.past
    : [...state.past, state.present].slice(-MAX_UNDO_HISTORY);

  const validQuestionIds = new Set(nextPresent.questions.map((q) => q.id));
  const candidateActive =
    options.activeQuestionId !== undefined ? options.activeQuestionId : state.activeQuestionId;
  const nextActive =
    candidateActive && validQuestionIds.has(candidateActive)
      ? candidateActive
      : nextPresent.questions[0]?.id ?? null;

  const rawSelected = options.selectedQuestionIds ?? state.selectedQuestionIds;
  const nextSelected = rawSelected.filter((id) => validQuestionIds.has(id));

  return {
    past: nextPast,
    present: nextPresent,
    future: [],
    activeQuestionId: nextActive,
    selectedQuestionIds: nextSelected,
    isDirty: true,
    revisionCounter: state.revisionCounter + 1,
    lastCoalesceKey: options.coalesceKey ?? null,
  };
}

function normalizeQuestionTypeChange(
  question: BuilderQuestion,
  nextType: BuilderQuestionType
): BuilderQuestion {
  if (nextType === 'true_false') {
    const existingCorrect = question.options.find((o) => o.isCorrect)?.text.trim().toLowerCase();
    const isFalseCorrect = existingCorrect === 'false';
    return {
      ...question,
      type: 'true_false',
      options: [
        createEmptyOption('True', !isFalseCorrect),
        createEmptyOption('False', isFalseCorrect),
      ],
    };
  }

  if (nextType === 'short_answer') {
    return {
      ...question,
      type: 'short_answer',
      options: question.options.length > 0 ? question.options : [],
    };
  }

  let nextOptions = question.options;
  if (nextOptions.length < 2) {
    nextOptions = [createEmptyOption('', true), createEmptyOption('', false)];
  }
  if (nextType !== 'checkboxes') {
    let foundFirst = false;
    nextOptions = nextOptions.map((opt) => {
      if (opt.isCorrect && !foundFirst) {
        foundFirst = true;
        return opt;
      }
      return { ...opt, isCorrect: false };
    });
    if (!foundFirst && nextOptions[0]) {
      const first = nextOptions[0];
      nextOptions = [{ ...first, isCorrect: true }, ...nextOptions.slice(1)];
    }
  }

  return {
    ...question,
    type: nextType,
    options: nextOptions,
  };
}

export function cloneQuestionForBuilder(
  source: BuilderQuestion,
  preserveBankRef = true
): BuilderQuestion {
  return {
    ...source,
    id: createBuilderId('q'),
    options: source.options.map((opt) => ({
      ...opt,
      id: createBuilderId('opt'),
      accessibilityMedia: opt.accessibilityMedia ? opt.accessibilityMedia.map((m) => ({ ...m })) : [],
    })),
    accessibilityMedia: source.accessibilityMedia.map((m) => ({ ...m })),
    sourceBankQuestionId: preserveBankRef ? (source.sourceBankQuestionId ?? null) : null,
  };
}

export function builderReducer(
  state: BuilderHistoryState,
  action: BuilderAction
): BuilderHistoryState {
  switch (action.type) {
    case 'HYDRATE': {
      const nextPresent = action.payload;
      const validIds = new Set(nextPresent.questions.map((q) => q.id));
      const nextActive =
        action.activeQuestionId && validIds.has(action.activeQuestionId)
          ? action.activeQuestionId
          : nextPresent.questions[0]?.id ?? null;
      return {
        past: [],
        present: nextPresent,
        future: [],
        activeQuestionId: nextActive,
        selectedQuestionIds: [],
        isDirty: false,
        revisionCounter: 0,
        lastCoalesceKey: null,
      };
    }

    case 'MARK_SAVED':
      return {
        ...state,
        isDirty: false,
        lastCoalesceKey: null,
      };

    case 'UNDO': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      const remainingPast = state.past.slice(0, -1);
      const validIds = new Set(previous.questions.map((q) => q.id));
      const nextActive =
        state.activeQuestionId && validIds.has(state.activeQuestionId)
          ? state.activeQuestionId
          : previous.questions[0]?.id ?? null;
      return {
        past: remainingPast,
        present: previous,
        future: [state.present, ...state.future].slice(0, MAX_UNDO_HISTORY),
        activeQuestionId: nextActive,
        selectedQuestionIds: state.selectedQuestionIds.filter((id) => validIds.has(id)),
        isDirty: true,
        revisionCounter: state.revisionCounter + 1,
        lastCoalesceKey: null,
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      if (!next) return state;
      const remainingFuture = state.future.slice(1);
      const validIds = new Set(next.questions.map((q) => q.id));
      const nextActive =
        state.activeQuestionId && validIds.has(state.activeQuestionId)
          ? state.activeQuestionId
          : next.questions[0]?.id ?? null;
      return {
        past: [...state.past, state.present].slice(-MAX_UNDO_HISTORY),
        present: next,
        future: remainingFuture,
        activeQuestionId: nextActive,
        selectedQuestionIds: state.selectedQuestionIds.filter((id) => validIds.has(id)),
        isDirty: true,
        revisionCounter: state.revisionCounter + 1,
        lastCoalesceKey: null,
      };
    }

    case 'SET_ACTIVE_QUESTION':
      return {
        ...state,
        activeQuestionId: action.questionId,
      };

    case 'TOGGLE_SELECT_QUESTION': {
      const exists = state.selectedQuestionIds.includes(action.questionId);
      const selectedQuestionIds = exists
        ? state.selectedQuestionIds.filter((id) => id !== action.questionId)
        : [...state.selectedQuestionIds, action.questionId];
      return {
        ...state,
        selectedQuestionIds,
      };
    }

    case 'SELECT_ALL_QUESTIONS':
      return {
        ...state,
        selectedQuestionIds: state.present.questions.map((q) => q.id),
      };

    case 'CLEAR_SELECTION':
      return {
        ...state,
        selectedQuestionIds: [],
      };

    case 'UPDATE_META':
      return commitNextPresent(
        state,
        {
          ...state.present,
          ...action.patch,
        },
        { coalesceKey: action.coalesceKey }
      );

    case 'UPDATE_SETTINGS': {
      const merged: BuilderSettings = {
        ...state.present.settings,
        ...action.patch,
      };
      if (action.mode === 'challenge') {
        merged.timerMode = 'strict';
        merged.instantFeedback = false;
        merged.allowReview = false;
      } else if (merged.timerMode === 'none') {
        merged.timeLimit = 0;
      }
      return commitNextPresent(state, {
        ...state.present,
        settings: merged,
      });
    }

    case 'UPDATE_CHALLENGE': {
      const nextChallenge: BuilderChallengeConfig = {
        ...state.present.challenge,
        ...action.patch,
      };
      return commitNextPresent(state, {
        ...state.present,
        challenge: nextChallenge,
        visibility: nextChallenge.accessType === 'invite_only' ? 'private' : state.present.visibility,
      });
    }

    case 'ADD_QUESTION': {
      if (action.mode === 'challenge' && state.present.questions.length >= CHALLENGE_MAX_QUESTIONS) {
        return state;
      }
      const nextQuestion = action.question ?? createEmptyQuestion();
      const questions = [...state.present.questions];
      if (action.afterQuestionId) {
        const afterIdx = questions.findIndex((q) => q.id === action.afterQuestionId);
        if (afterIdx >= 0) {
          questions.splice(afterIdx + 1, 0, nextQuestion);
        } else {
          questions.push(nextQuestion);
        }
      } else {
        questions.push(nextQuestion);
      }
      return commitNextPresent(
        state,
        { ...state.present, questions },
        { activeQuestionId: nextQuestion.id }
      );
    }

    case 'INSERT_QUESTIONS': {
      if (action.questions.length === 0) return state;
      const availableSlots =
        action.mode === 'challenge'
          ? Math.max(0, CHALLENGE_MAX_QUESTIONS - state.present.questions.length)
          : action.questions.length;
      if (availableSlots === 0) return state;
      const toInsert = action.questions.slice(0, availableSlots);
      const questions = [...state.present.questions, ...toInsert];
      return commitNextPresent(
        state,
        { ...state.present, questions },
        { activeQuestionId: toInsert[0]?.id ?? state.activeQuestionId }
      );
    }

    case 'UPDATE_QUESTION': {
      const questions = state.present.questions.map((q) =>
        q.id === action.questionId ? { ...q, ...action.patch } : q
      );
      return commitNextPresent(
        state,
        { ...state.present, questions },
        { coalesceKey: action.coalesceKey }
      );
    }

    case 'CHANGE_QUESTION_TYPE': {
      const questions = state.present.questions.map((q) =>
        q.id === action.questionId ? normalizeQuestionTypeChange(q, action.nextType) : q
      );
      return commitNextPresent(state, { ...state.present, questions });
    }

    case 'DUPLICATE_QUESTION': {
      if (action.mode === 'challenge' && state.present.questions.length >= CHALLENGE_MAX_QUESTIONS) {
        return state;
      }
      const idx = state.present.questions.findIndex((q) => q.id === action.questionId);
      if (idx < 0) return state;
      const target = state.present.questions[idx];
      if (!target) return state;
      const clone = cloneQuestionForBuilder(target, false);
      const questions = [...state.present.questions];
      questions.splice(idx + 1, 0, clone);
      return commitNextPresent(
        state,
        { ...state.present, questions },
        { activeQuestionId: clone.id }
      );
    }

    case 'DELETE_QUESTION': {
      const idx = state.present.questions.findIndex((q) => q.id === action.questionId);
      if (idx < 0) return state;
      const remaining = state.present.questions.filter((q) => q.id !== action.questionId);
      const nextActive =
        remaining[idx]?.id ?? remaining[idx - 1]?.id ?? remaining[0]?.id ?? null;
      return commitNextPresent(
        state,
        { ...state.present, questions: remaining },
        {
          activeQuestionId: nextActive,
          selectedQuestionIds: state.selectedQuestionIds.filter((id) => id !== action.questionId),
        }
      );
    }

    case 'REORDER_QUESTION': {
      const { fromIndex, toIndex } = action;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.present.questions.length ||
        toIndex >= state.present.questions.length
      ) {
        return state;
      }
      const questions = [...state.present.questions];
      const [moved] = questions.splice(fromIndex, 1);
      if (!moved) return state;
      questions.splice(toIndex, 0, moved);
      return commitNextPresent(
        state,
        { ...state.present, questions },
        { activeQuestionId: moved.id }
      );
    }

    case 'ADD_OPTION': {
      const questions = state.present.questions.map((q) =>
        q.id === action.questionId
          ? { ...q, options: [...q.options, createEmptyOption('', false)] }
          : q
      );
      return commitNextPresent(state, { ...state.present, questions });
    }

    case 'UPDATE_OPTION': {
      const questions = state.present.questions.map((q) => {
        if (q.id !== action.questionId) return q;
        return {
          ...q,
          options: q.options.map((opt) =>
            opt.id === action.optionId ? { ...opt, ...action.patch } : opt
          ),
        };
      });
      return commitNextPresent(
        state,
        { ...state.present, questions },
        { coalesceKey: action.coalesceKey }
      );
    }

    case 'REMOVE_OPTION': {
      const questions = state.present.questions.map((q) => {
        if (q.id !== action.questionId) return q;
        if (q.options.length <= 2) return q;
        return {
          ...q,
          options: q.options.filter((opt) => opt.id !== action.optionId),
        };
      });
      return commitNextPresent(state, { ...state.present, questions });
    }

    case 'TOGGLE_OPTION_CORRECT': {
      const questions = state.present.questions.map((q) => {
        if (q.id !== action.questionId) return q;
        const nextOptions = q.options.map((opt) => {
          if (q.type === 'checkboxes') {
            return opt.id === action.optionId ? { ...opt, isCorrect: !opt.isCorrect } : opt;
          }
          return { ...opt, isCorrect: opt.id === action.optionId };
        });
        return { ...q, options: nextOptions };
      });
      return commitNextPresent(state, { ...state.present, questions });
    }

    case 'BULK_DELETE_SELECTED': {
      if (state.selectedQuestionIds.length === 0) return state;
      const selectedSet = new Set(state.selectedQuestionIds);
      const remaining = state.present.questions.filter((q) => !selectedSet.has(q.id));
      const nextActive =
        state.activeQuestionId && !selectedSet.has(state.activeQuestionId)
          ? state.activeQuestionId
          : remaining[0]?.id ?? null;
      return commitNextPresent(
        state,
        { ...state.present, questions: remaining },
        { activeQuestionId: nextActive, selectedQuestionIds: [] }
      );
    }

    case 'BULK_DUPLICATE_SELECTED': {
      if (state.selectedQuestionIds.length === 0) return state;
      const selectedSet = new Set(state.selectedQuestionIds);
      const result: BuilderQuestion[] = [];
      let remainingCapacity =
        action.mode === 'challenge'
          ? Math.max(0, CHALLENGE_MAX_QUESTIONS - state.present.questions.length)
          : Infinity;

      for (const q of state.present.questions) {
        result.push(q);
        if (selectedSet.has(q.id) && remainingCapacity > 0) {
          result.push(cloneQuestionForBuilder(q, false));
          if (remainingCapacity !== Infinity) {
            remainingCapacity -= 1;
          }
        }
      }

      if (result.length === state.present.questions.length) {
        return state;
      }

      return commitNextPresent(state, { ...state.present, questions: result });
    }

    case 'BULK_MOVE_SELECTED': {
      if (state.selectedQuestionIds.length === 0) return state;
      const selectedSet = new Set(state.selectedQuestionIds);
      const current = [...state.present.questions];
      let nextOrder: BuilderQuestion[] = current;

      if (action.direction === 'top') {
        const picked = current.filter((q) => selectedSet.has(q.id));
        const rest = current.filter((q) => !selectedSet.has(q.id));
        nextOrder = [...picked, ...rest];
      } else if (action.direction === 'bottom') {
        const picked = current.filter((q) => selectedSet.has(q.id));
        const rest = current.filter((q) => !selectedSet.has(q.id));
        nextOrder = [...rest, ...picked];
      } else if (action.direction === 'up') {
        for (let i = 1; i < current.length; i += 1) {
          const item = current[i];
          const prev = current[i - 1];
          if (item && prev && selectedSet.has(item.id) && !selectedSet.has(prev.id)) {
            current[i - 1] = item;
            current[i] = prev;
          }
        }
        nextOrder = current;
      } else if (action.direction === 'down') {
        for (let i = current.length - 2; i >= 0; i -= 1) {
          const item = current[i];
          const next = current[i + 1];
          if (item && next && selectedSet.has(item.id) && !selectedSet.has(next.id)) {
            current[i + 1] = item;
            current[i] = next;
          }
        }
        nextOrder = current;
      }

      return commitNextPresent(state, { ...state.present, questions: nextOrder });
    }

    case 'BULK_UPDATE_FIELDS': {
      if (state.selectedQuestionIds.length === 0) return state;
      const selectedSet = new Set(state.selectedQuestionIds);
      const questions = state.present.questions.map((q) => {
        if (!selectedSet.has(q.id)) return q;
        return {
          ...q,
          ...(action.patch.marks !== undefined ? { marks: Math.max(1, action.patch.marks) } : {}),
          ...(action.patch.negativeMarks !== undefined
            ? { negativeMarks: Math.max(0, action.patch.negativeMarks) }
            : {}),
          ...(action.patch.difficulty !== undefined ? { difficulty: action.patch.difficulty } : {}),
          ...(action.patch.category !== undefined ? { category: action.patch.category } : {}),
        };
      });
      return commitNextPresent(state, { ...state.present, questions });
    }

    case 'ADD_SECTION': {
      const currentSections = state.present.sections ?? [];
      const nextSection: BuilderSection = {
        id: createBuilderId('sec'),
        title: action.title?.trim() || `Section ${currentSections.length + 1}`,
        description: action.description?.trim() || '',
        orderIndex: currentSections.length,
      };
      return commitNextPresent(state, {
        ...state.present,
        sections: [...currentSections, nextSection],
      });
    }

    case 'UPDATE_SECTION': {
      const currentSections = state.present.sections ?? [];
      const sections = currentSections.map((sec) =>
        sec.id === action.sectionId
          ? {
              ...sec,
              ...(action.patch.title !== undefined ? { title: action.patch.title } : {}),
              ...(action.patch.description !== undefined ? { description: action.patch.description } : {}),
            }
          : sec
      );
      return commitNextPresent(state, { ...state.present, sections });
    }

    case 'REMOVE_SECTION': {
      const currentSections = state.present.sections ?? [];
      const sections = currentSections
        .filter((sec) => sec.id !== action.sectionId)
        .map((sec, idx) => ({ ...sec, orderIndex: idx }));
      const questions = state.present.questions.map((q) =>
        q.sectionId === action.sectionId ? { ...q, sectionId: null } : q
      );
      return commitNextPresent(state, { ...state.present, sections, questions });
    }

    case 'REORDER_SECTION': {
      const currentSections = [...(state.present.sections ?? [])];
      if (
        action.fromIndex < 0 ||
        action.toIndex < 0 ||
        action.fromIndex >= currentSections.length ||
        action.toIndex >= currentSections.length ||
        action.fromIndex === action.toIndex
      ) {
        return state;
      }
      const [moved] = currentSections.splice(action.fromIndex, 1);
      if (!moved) return state;
      currentSections.splice(action.toIndex, 0, moved);
      const reindexed = currentSections.map((sec, idx) => ({ ...sec, orderIndex: idx }));
      return commitNextPresent(state, { ...state.present, sections: reindexed });
    }

    default:
      return state;
  }
}
