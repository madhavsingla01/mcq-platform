import MediaEditor from '../../components/media/MediaEditor';
import AccessibleMedia from '../../components/media/AccessibleMedia';
import {
  MAX_BUILDER_OPTIONS,
  fillBuilderOptions,
  isEmptyBuilderOption,
  withMediaIds,
  reorderBuilderOption,
  removeBuilderOption,
  firstMediaIssue,
} from '../../utils/builderMediaState';
import './ManualBuilder.css';
import '../../features/quiz-builder/components/UniversalQuizBuilder.css';
import { useState, useEffect, useId, useRef, useCallback, useMemo } from 'react';
import { useImeConfirmation } from '../../hooks/useImeConfirmation';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Plus,
  Check,
  Zap,
  CheckCircle2,
  Sliders,
  Trash2,
  Copy,
  MoveUp,
  MoveDown,
  Image as ImageIcon,
  X,
  AlertTriangle,
  Layers,
  CheckSquare,
  ListFilter,
  Globe,
  Lock,
  AlertCircle,
  RefreshCw,
  FileText,
  BookmarkPlus,
  ExternalLink,
  Ellipsis,
  Video,
  Volume2,
  ChevronLeft,
  ChevronRight,
  Upload,
} from 'lucide-react';
import api from '../../api/axios';
import { compressImage } from '../../utils/imageCompressor';
import { fileFromDataUrl, runWithUploadPanel } from '../../store/uploadPanelStore';
import { MediaService } from '../../services/media.service';
import { QuizService } from '../../services/quiz.service';
import { QuestionBankClient } from '../../services/question-bank.client';
import { useAuthStore } from '../../store/authStore';
import FileUploadPopup from '../../components/upload/FileUploadPopup';
import { WorkspaceSidebarSection } from '../../components/layout/WorkspaceSidebar';
import {
  deleteQuizBuilderCheckpoint,
  loadQuizBuilderCheckpoint,
  saveQuizBuilderCheckpoint,
} from '../../utils/quizBuilderRecovery';
import { validateBuilderState } from '../../features/quiz-builder/validationEngine';
import { builderReducer, createBuilderId, createInitialHistoryState } from '../../features/quiz-builder/editorState';
import { fromBankQuestion, fromServerQuizAndQuestions, toBankQuestionPayload } from '../../features/quiz-builder/serializers';
import { applyBuilderQuizDataToManualState, toBuilderQuizDataFromManualState } from '../../features/quiz-builder/manualBridge';
import { BuilderHeader } from '../../features/quiz-builder/components/BuilderHeader';
import { QuestionNavigator } from '../../features/quiz-builder/components/QuestionNavigator';
import { BulkOperationsBar } from '../../features/quiz-builder/components/BulkOperationsBar';
import { BuilderQuestionBankPanel } from '../../features/quiz-builder/components/BuilderQuestionBankPanel';
import { VersionHistoryPanel } from '../../features/quiz-builder/components/VersionHistoryPanel';
import { ParticipantPreviewModal } from '../../features/quiz-builder/components/ParticipantPreviewModal';
import { BuilderSettingsView } from '../../features/quiz-builder/components/BuilderSettingsView';
import { BuilderMediaLibraryPanel } from '../../features/quiz-builder/components/BuilderMediaLibraryPanel';
import { BuilderInlineImportPanel } from '../../features/quiz-builder/components/BuilderInlineImportPanel';

const CATEGORIES = [
  'General',
  'Technology',
  'Computer Science',
  'Science',
  'Mathematics',
  'History',
  'Languages',
  'Business',
  'Medicine',
  'Literature',
  'Engineering',
  'Other',
];

const DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced', 'All Levels'];

const QUESTION_TYPES = [
  { id: 'multiple_choice', label: 'Single Choice', icon: CheckCircle2, desc: 'One correct option' },
  { id: 'checkboxes', label: 'Multiple Select', icon: CheckSquare, desc: 'Multiple correct options' },
  { id: 'true_false', label: 'True / False', icon: Zap, desc: 'Binary true or false choice' },
  { id: 'dropdown', label: 'Dropdown Selection', icon: ListFilter, desc: 'Select from a dropdown' },
  { id: 'short_answer', label: 'Short Answer', icon: FileText, desc: 'Match the expected answer' },
];

const toLocalDateTimeValue = (value) => {
  const date = value ? new Date(value) : new Date();
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

function BuilderActions({ label, children }) {
  return (
    <details
      className="builder-item-actions"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !event.currentTarget.open) return;
        event.stopPropagation();
        event.currentTarget.open = false;
        event.currentTarget.querySelector('summary')?.focus();
      }}
      onClick={(event) => {
        if (!event.target.closest('button')) return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector('summary')?.focus();
      }}
    >
      <summary aria-label={label}><Ellipsis size={19} aria-hidden="true" /></summary>
      <div className="builder-item-actions-list">{children}</div>
    </details>
  );
}

function getQuestionMediaItems(question, index) {
  const questionLabel = `Question ${index + 1}`;
  return [
    {
      key: question.id,
      questionId: question.id,
      questionIndex: index,
      optionId: null,
      targetRole: 'question',
      title: 'Question media',
      label: questionLabel,
      text: question.text,
      clips: question.accessibilityMedia || [],
    },
    ...question.options.map((text, optionIndex) => {
      const optionId = question.optionIds[optionIndex];
      const letter = String.fromCharCode(65 + optionIndex);
      return {
        key: `${question.id}-${optionId}`,
        questionId: question.id,
        questionIndex: index,
        optionId,
        targetRole: 'option',
        title: `Option ${letter} media`,
        label: `${questionLabel}, option ${letter}`,
        text,
        clips: question.optionMedia?.[optionId] || [],
      };
    }),
    {
      key: `${question.id}-explanation`,
      questionId: question.id,
      questionIndex: index,
      optionId: 'explanation',
      targetRole: 'explanation',
      title: 'Explanation media',
      label: `${questionLabel}, explanation`,
      text: question.explanation || '',
      clips: question.explanationMedia || [],
    },
  ];
}

function BuilderMediaPreview({ item }) {
  const container = useRef(null);
  const [nearViewport, setNearViewport] = useState(false);
  useEffect(() => {
    if (!globalThis.IntersectionObserver) {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setNearViewport(true);
        observer.disconnect();
      },
      { rootMargin: '300px' }
    );
    if (container.current) {
      observer.observe(container.current);
    }
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={container} className="builder-inline-media" role="group" aria-label={`Preview for ${item.label}`}>
      {nearViewport && <AccessibleMedia clips={item.clips.filter((clip) => clip.assetId)} text={item.text} preview />}
    </div>
  );
}

function OptionFill({ question, onFill }) {
  const labelId = useId();
  const details = useRef(null);
  const [custom, setCustom] = useState('');
  const [error, setError] = useState('');
  const blankCount = question.options.filter((_, index) => isEmptyBuilderOption(question, index)).length;
  const capacity = blankCount + Math.max(0, MAX_BUILDER_OPTIONS - question.options.length);

  function apply(entries, byPosition) {
    onFill(entries, byPosition);
    setCustom('');
    setError('');
    if (details.current) {
      details.current.open = false;
      details.current.querySelector('summary')?.focus({ preventScroll: true });
    }
  }

  function applyCustom(event) {
    event.preventDefault();
    const entries = custom.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    if (entries.length > capacity) {
      setError(`There ${capacity === 1 ? 'is' : 'are'} room for ${capacity} more ${capacity === 1 ? 'choice' : 'choices'}.`);
      return;
    }
    if (entries.length) apply(entries, false);
  }

  return (
    <details className="builder-option-fill" ref={details}>
      <summary className="builder-media-button">
        <ListFilter size={16} aria-hidden="true" /> Fill options
      </summary>
      <div className="builder-option-fill-body">
        <p>Presets fill blank choices. Custom entries can also add new choices.</p>
        <div className="builder-option-fill-presets">
          <button
            type="button"
            className="builder-media-button"
            disabled={!blankCount}
            onClick={() => apply(question.options.map((_, index) => String.fromCharCode(65 + index)), true)}
          >
            A, B, C...
          </button>
          <button
            type="button"
            className="builder-media-button"
            disabled={!blankCount}
            onClick={() => apply(question.options.map((_, index) => String(index + 1)), true)}
          >
            1, 2, 3...
          </button>
        </div>
        <form className="builder-option-fill-custom" onSubmit={applyCustom}>
          <label htmlFor={labelId}>Custom choices, one per line</label>
          <textarea
            id={labelId}
            rows={3}
            value={custom}
            disabled={!capacity}
            onChange={(event) => {
              setCustom(event.target.value);
              setError('');
            }}
          />
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="builder-media-button" disabled={!capacity || !custom.trim()}>
            Apply custom choices
          </button>
        </form>
      </div>
    </details>
  );
}

export default function ManualBuilder({ isChallenge: challengeRoute = false, bankClientOverride = null }) {
  const navigate = useNavigate();
  const { quizId: routeQuizId } = useParams();
  const [searchParams] = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const recoveryUserId = user?._id || user?.id;
  const draftIdParam = searchParams.get('draftId');
  const quizIdParam = routeQuizId || searchParams.get('quizId');
  const [isChallengeBuilder, setIsChallengeBuilder] = useState(challengeRoute);
  const [coverUploadOpen, setCoverUploadOpen] = useState(false);

  // ── Draft & Edit Tracking State ──
  const [activeDraftId, setActiveDraftId] = useState(null);
  const [editQuizId, setEditQuizId] = useState(null);
  const [serverVersion, setServerVersion] = useState(1);
  const [syncConflict, setSyncConflict] = useState(null);
  const [attemptCount, setAttemptCount] = useState(0);
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [isLoadingDraft, setIsLoadingDraft] = useState(false);
  const handleSaveRef = useRef(null);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [recoveryStatus, setRecoveryStatus] = useState('Restoring...');
  const hasUnsavedChangesRef = useRef(false);
  const hasEditorContentRef = useRef(false);
  const isSavingRef = useRef(false);
  const changeRevisionRef = useRef(0);
  const skipDirtyEffectRef = useRef(false);
  const recoveryDisabledRef = useRef(Boolean(quizIdParam));
  const recoverySnapshotRef = useRef(null);

  // ── Dual-Sidebar & Workspace View State ──
  const [sidebarTab, setSidebarTab] = useState('questions'); // 'questions' | 'bank' | 'checks' | 'history'
  const [canvasView, setCanvasView] = useState('editor'); // 'editor' | 'config' | 'media' | 'import'
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState([]);
  const [savingToBank, setSavingToBank] = useState(false);
  const [revisions, setRevisions] = useState([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);
  const [restoringRevisionId, setRestoringRevisionId] = useState(null);
  const [undoRedoState, setUndoRedoState] = useState({ past: [], future: [] });
  const suppressHistoryRef = useRef(true);
  const discreteHistoryRef = useRef(false);
  const prevBuilderDataRef = useRef(null);
  const prevBuilderSigRef = useRef('');
  const lastHistoryPushTsRef = useRef(0);

  // ── Question Navigation & Sections ──
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [sections, setSections] = useState([]);

  // ── Quiz Basic Metadata ──
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [coverStats, setCoverStats] = useState(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [customCoverUrl, setCustomCoverUrl] = useState('');

  // ── Quiz Settings & Governance (default private draft!) ──
  const [category, setCategory] = useState(challengeRoute ? 'Technology' : 'General');
  const [difficulty, setDifficulty] = useState(challengeRoute ? 'Intermediate' : 'All Levels');
  const [visibility, setVisibility] = useState('private');
  const [tags, setTags] = useState(challengeRoute ? ['challenge', 'tournament', 'competition'] : ['quiz', 'practice']);
  const [tagInput, setTagInput] = useState('');
  const { onCompositionEnd, isImeConfirmation } = useImeConfirmation();

  // ── Evaluation & Timer ──
  const [timerMode, setTimerMode] = useState('none');
  const [timeLimit, setTimeLimit] = useState(15);
  const [instantFeedback, setInstantFeedback] = useState(false);
  const [allowReview, setAllowReview] = useState(true);
  const [showExplanation, setShowExplanation] = useState(true);
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [challengeDuration, setChallengeDuration] = useState(15);
  const [challengeDeadline, setChallengeDeadline] = useState(() => {
    const deadline = new Date();
    deadline.setDate(deadline.getDate() + 7);
    deadline.setMinutes(0, 0, 0);
    return toLocalDateTimeValue(deadline);
  });
  const [challengeAccessType, setChallengeAccessType] = useState('public');
  const [challengeInviteAccessType, setChallengeInviteAccessType] = useState('invitation');

  // ── Questions State ──
  const [questions, setQuestionsState] = useState(
    [
      {
        id: 'q-init-1',
        text: '',
        type: 'multiple_choice',
        options: ['', '', '', ''],
        correctIndex: 0,
        correctIndexes: [0],
        shortAnswer: '',
        marks: 1,
        negativeMarks: 0,
        explanation: '',
        explanationMedia: [],
        difficulty: 'Inherit',
        category: 'General',
        sectionId: null,
        tags: [],
        mediaUrl: '',
        activeTab: 'content',
      },
    ].map(withMediaIds)
  );
  const setQuestions = useCallback(
    (update) =>
      setQuestionsState((previous) => {
        const next = typeof update === 'function' ? update(previous) : update;
        return next.map(withMediaIds);
      }),
    []
  );

  // ── Media Inspector State ──
  const [mediaTarget, setMediaTarget] = useState(null);
  const [openedMedia, setOpenedMedia] = useState(() => new Set());
  const mediaTriggerRef = useRef(null);
  const mediaHeadingRef = useRef(null);
  const mediaBodyRef = useRef(null);
  const canvasRef = useRef(null);
  const mediaItemsByQuestion = questions.map(getQuestionMediaItems);
  const mediaItems = mediaItemsByQuestion.flat();
  const activeMedia = mediaItems.find((item) => item.key === mediaTarget);

  const openMedia = (item, trigger) => {
    mediaTriggerRef.current = trigger || null;
    setOpenedMedia((previous) => (previous.has(item.key) ? previous : new Set(previous).add(item.key)));
    setMediaTarget(item.key);
    if (item.key === mediaTarget) mediaHeadingRef.current?.focus();
  };

  const closeMedia = () => {
    const key = mediaTarget;
    const trigger = mediaTriggerRef.current;
    setMediaTarget(null);
    requestAnimationFrame(() => {
      const fallback = document.getElementById(`media-trigger-${key}`);
      (trigger?.isConnected ? trigger : fallback)?.focus();
    });
  };

  useEffect(() => {
    if (!activeMedia) return;
    if (mediaBodyRef.current) mediaBodyRef.current.scrollTop = 0;
    mediaHeadingRef.current?.focus();
  }, [activeMedia?.key]);

  // ── Save & Feedback State ──
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const recoverySnapshot = {
    draftId: activeDraftId,
    serverSavedAt: lastSavedAt?.toISOString() || null,
    isChallenge: isChallengeBuilder,
    challengeDuration,
    challengeDeadline,
    challengeAccessType,
    challengeInviteAccessType,
    title,
    description,
    coverImage,
    customCoverUrl,
    category,
    difficulty,
    visibility,
    tags,
    sections,
    version: serverVersion,
    tagInput,
    timerMode,
    timeLimit,
    instantFeedback,
    allowReview,
    showExplanation,
    shuffleQuestions,
    shuffleOptions,
    questions,
  };
  recoverySnapshotRef.current = recoverySnapshot;
  hasEditorContentRef.current = Boolean(
    title.trim() ||
      description.trim() ||
      questions.length > 1 ||
      questions.some(
        (question) =>
          question.text.trim() ||
          question.options.some((option) => option.trim()) ||
          question.shortAnswer.trim() ||
          question.explanation.trim() ||
          question.mediaUrl.trim() ||
          question.accessibilityMedia?.length ||
          question.explanationMedia?.length ||
          Object.values(question.optionMedia || {}).some((clips) => clips.length)
      )
  );

  const applyLocalCheckpoint = (checkpoint, draftId = checkpoint.draftId) => {
    hasUnsavedChangesRef.current = true;
    setIsChallengeBuilder(checkpoint.isChallenge === true);
    setActiveDraftId(draftId || null);
    setTitle(checkpoint.title || '');
    setDescription(checkpoint.description || '');
    setCoverImage(checkpoint.coverImage || '');
    setCustomCoverUrl(checkpoint.customCoverUrl || '');
    setCategory(checkpoint.category || 'General');
    setDifficulty(checkpoint.difficulty || 'All Levels');
    setVisibility(checkpoint.visibility || 'private');
    setTags(Array.isArray(checkpoint.tags) ? checkpoint.tags : ['quiz', 'practice']);
    setSections(Array.isArray(checkpoint.sections) ? checkpoint.sections : []);
    if (typeof checkpoint.version === 'number') setServerVersion(checkpoint.version);
    setTagInput(checkpoint.tagInput || '');
    setTimerMode(checkpoint.timerMode || 'none');
    setTimeLimit(checkpoint.timeLimit || 15);
    setInstantFeedback(checkpoint.instantFeedback === true);
    setAllowReview(checkpoint.allowReview !== false);
    setShowExplanation(checkpoint.showExplanation !== false);
    setShuffleQuestions(checkpoint.shuffleQuestions === true);
    setShuffleOptions(checkpoint.shuffleOptions === true);
    setChallengeDuration(checkpoint.challengeDuration || 15);
    setChallengeDeadline(checkpoint.challengeDeadline || toLocalDateTimeValue(new Date(Date.now() + 7 * 86400000)));
    setChallengeAccessType(checkpoint.challengeAccessType || 'public');
    setChallengeInviteAccessType(checkpoint.challengeInviteAccessType || 'invitation');
    if (Array.isArray(checkpoint.questions) && checkpoint.questions.length) {
      setQuestions(checkpoint.questions);
    }
    setLastSavedAt(checkpoint.serverSavedAt ? new Date(checkpoint.serverSavedAt) : null);
  };

  const isQuestionsLocked = Boolean(editQuizId && attemptCount > 0);
  const builderMode = isChallengeBuilder ? 'challenge' : 'quiz';

  const applyBuilderSnapshotToManual = useCallback(
    (builderData, { resetHistory = false } = {}) => {
      const mapped = applyBuilderQuizDataToManualState(
        builderData,
        isChallengeBuilder ? 'challenge' : 'quiz'
      );
      if (resetHistory) {
        skipDirtyEffectRef.current = true;
        setUndoRedoState({ past: [], future: [] });
        prevBuilderDataRef.current = builderData;
        prevBuilderSigRef.current = JSON.stringify(builderData);
      }
      suppressHistoryRef.current = true;
      setTitle(mapped.title || '');
      setDescription(mapped.description || '');
      setCoverImage(mapped.coverImage || '');
      setCategory(mapped.category || 'General');
      setDifficulty(mapped.difficulty || 'All Levels');
      setVisibility(mapped.visibility || 'private');
      setTags(Array.isArray(mapped.tags) ? mapped.tags : ['quiz', 'practice']);
      setSections(Array.isArray(mapped.sections) ? mapped.sections : []);
      if (typeof mapped.version === 'number') setServerVersion(mapped.version);
      setTimerMode(mapped.timerMode || 'none');
      setTimeLimit(mapped.timeLimit ?? 15);
      setInstantFeedback(mapped.instantFeedback === true);
      setAllowReview(mapped.allowReview !== false);
      setShowExplanation(mapped.showExplanation !== false);
      setShuffleQuestions(mapped.shuffleQuestions === true);
      setShuffleOptions(mapped.shuffleOptions === true);
      setChallengeDuration(mapped.challengeDuration || 15);
      setChallengeDeadline(
        mapped.challengeDeadline || toLocalDateTimeValue(new Date(Date.now() + 7 * 86400000))
      );
      setChallengeAccessType(mapped.challengeAccessType || 'public');
      setChallengeInviteAccessType(mapped.challengeInviteAccessType || 'invitation');
      setQuestions(Array.isArray(mapped.questions) && mapped.questions.length > 0 ? mapped.questions : []);
    },
    [isChallengeBuilder, setQuestions]
  );

  const builderQuizData = useMemo(
    () =>
      toBuilderQuizDataFromManualState({
        isChallengeBuilder,
        title,
        description,
        coverImage,
        category,
        difficulty,
        visibility,
        tags,
        sections,
        version: serverVersion,
        timerMode,
        timeLimit,
        instantFeedback,
        allowReview,
        showExplanation,
        shuffleQuestions,
        shuffleOptions,
        challengeDuration,
        challengeDeadline,
        challengeAccessType,
        challengeInviteAccessType,
        questions,
      }),
    [
      isChallengeBuilder,
      title,
      description,
      coverImage,
      category,
      difficulty,
      visibility,
      tags,
      sections,
      serverVersion,
      timerMode,
      timeLimit,
      instantFeedback,
      allowReview,
      showExplanation,
      shuffleQuestions,
      shuffleOptions,
      challengeDuration,
      challengeDeadline,
      challengeAccessType,
      challengeInviteAccessType,
      questions,
    ]
  );

  const validationReport = useMemo(
    () => validateBuilderState(builderQuizData, builderMode),
    [builderQuizData, builderMode]
  );

  // Undo/Redo history tracking
  useEffect(() => {
    const sig = JSON.stringify(builderQuizData);
    if (!recoveryReady) {
      prevBuilderDataRef.current = builderQuizData;
      prevBuilderSigRef.current = sig;
      return;
    }
    if (suppressHistoryRef.current) {
      suppressHistoryRef.current = false;
      prevBuilderDataRef.current = builderQuizData;
      prevBuilderSigRef.current = sig;
      return;
    }
    if (sig === prevBuilderSigRef.current || !prevBuilderDataRef.current) {
      return;
    }

    const previousSnapshot = prevBuilderDataRef.current;
    const now = Date.now();
    const isDiscrete = discreteHistoryRef.current;
    discreteHistoryRef.current = false;

    setUndoRedoState((prev) => {
      const withinTypingBurst =
        !isDiscrete && prev.past.length > 0 && now - lastHistoryPushTsRef.current < 650;
      lastHistoryPushTsRef.current = now;
      if (withinTypingBurst) {
        return { past: prev.past, future: [] };
      }
      return {
        past: [...prev.past, previousSnapshot].slice(-50),
        future: [],
      };
    });

    prevBuilderDataRef.current = builderQuizData;
    prevBuilderSigRef.current = sig;
  }, [builderQuizData, recoveryReady]);

  const handleUndo = useCallback(() => {
    if (isQuestionsLocked) return;
    setUndoRedoState((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      const nextPast = prev.past.slice(0, -1);
      const currentSnapshot = prevBuilderDataRef.current || builderQuizData;
      window.queueMicrotask(() => {
        applyBuilderSnapshotToManual(previous, { resetHistory: false });
      });
      return {
        past: nextPast,
        future: [currentSnapshot, ...prev.future].slice(0, 50),
      };
    });
  }, [applyBuilderSnapshotToManual, builderQuizData, isQuestionsLocked]);

  const handleRedo = useCallback(() => {
    if (isQuestionsLocked) return;
    setUndoRedoState((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      const remainingFuture = prev.future.slice(1);
      const currentSnapshot = prevBuilderDataRef.current || builderQuizData;
      window.queueMicrotask(() => {
        applyBuilderSnapshotToManual(next, { resetHistory: false });
      });
      return {
        past: [...prev.past, currentSnapshot].slice(-50),
        future: remainingFuture,
      };
    });
  }, [applyBuilderSnapshotToManual, builderQuizData, isQuestionsLocked]);

  // Keep selectedQuestionIds pruned to valid question IDs
  useEffect(() => {
    const validIds = new Set(questions.map((q) => q.id));
    setSelectedQuestionIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [questions]);

  const loadRevisions = useCallback(
    async (targetId) => {
      const idToFetch = targetId || editQuizId || activeDraftId;
      if (!idToFetch) return;
      setLoadingRevisions(true);
      try {
        const res = await QuizService.getQuizRevisions(idToFetch);
        setRevisions(Array.isArray(res?.revisions) ? res.revisions : []);
      } catch (err) {
        setFeedback({
          type: 'error',
          text: err?.response?.data?.message || 'Could not load version history.',
        });
      } finally {
        setLoadingRevisions(false);
      }
    },
    [activeDraftId, editQuizId]
  );

  useEffect(() => {
    const activeServerId = editQuizId || activeDraftId;
    if (sidebarTab === 'history' && activeServerId) {
      loadRevisions(activeServerId);
    }
  }, [sidebarTab, editQuizId, activeDraftId, loadRevisions]);

  // Hydrate server quiz (edit mode), draft, or local recovery checkpoint
  const reloadFromServer = useCallback(async () => {
    const targetQuizId = editQuizId || quizIdParam;
    const targetDraftId = activeDraftId || draftIdParam;

    if (targetQuizId) {
      const [quizRes, questionsRes] = await Promise.all([
        QuizService.getQuizById(targetQuizId),
        QuizService.getQuizQuestions(targetQuizId),
      ]);
      const loadedQuiz = quizRes?.data?.quiz || quizRes?.quiz || quizRes;
      const loadedQuestions = Array.isArray(questionsRes?.questions)
        ? questionsRes.questions
        : Array.isArray(questionsRes?.data?.questions)
          ? questionsRes.data.questions
          : [];
      if (!loadedQuiz?._id) throw new Error('Quiz not found');
      setEditQuizId(loadedQuiz._id);
      setActiveDraftId(null);
      setAttemptCount(Number(loadedQuiz.attemptCount || 0));
      setIsChallengeBuilder(loadedQuiz.isChallenge === true);
      setServerVersion(Number(loadedQuiz.version || 1));

      const hydrated = fromServerQuizAndQuestions(
        loadedQuiz,
        loadedQuestions,
        loadedQuiz.isChallenge ? 'challenge' : 'quiz'
      );
      applyBuilderSnapshotToManual(hydrated.data, { resetHistory: true });
      hasUnsavedChangesRef.current = false;
      setSyncConflict(null);
      setLastSavedAt(loadedQuiz.updatedAt ? new Date(loadedQuiz.updatedAt) : new Date());
      setRecoveryStatus('Synced');
      return loadedQuiz;
    }

    if (targetDraftId) {
      const { data } = await api.get(`/quiz/drafts/${targetDraftId}`);
      const d = data.data?.draft;
      if (!d) throw new Error('Draft not found');
      setActiveDraftId(d._id);
      setIsChallengeBuilder(d.isChallenge === true);
      setServerVersion(Number(d.version || 1));
      const hydrated = fromServerQuizAndQuestions(
        d,
        Array.isArray(d.questions) ? d.questions : [],
        d.isChallenge ? 'challenge' : 'quiz'
      );
      applyBuilderSnapshotToManual(hydrated.data, { resetHistory: true });
      hasUnsavedChangesRef.current = false;
      setSyncConflict(null);
      setLastSavedAt(d.updatedAt ? new Date(d.updatedAt) : new Date());
      setRecoveryStatus('Synced');
      return d;
    }
    return null;
  }, [editQuizId, quizIdParam, activeDraftId, draftIdParam, applyBuilderSnapshotToManual]);

  useEffect(() => {
    setRecoveryReady(false);
    if (!draftIdParam && quizIdParam) {
      let isMounted = true;
      recoveryDisabledRef.current = true;
      const fetchQuizForEdit = async () => {
        setIsLoadingDraft(true);
        try {
          const [quizRes, questionsRes] = await Promise.all([
            QuizService.getQuizById(quizIdParam),
            QuizService.getQuizQuestions(quizIdParam),
          ]);
          if (!isMounted) return;
          const loadedQuiz = quizRes?.data?.quiz || quizRes?.quiz || quizRes;
          const loadedQuestions = Array.isArray(questionsRes?.questions)
            ? questionsRes.questions
            : Array.isArray(questionsRes?.data?.questions)
              ? questionsRes.data.questions
              : [];

          if (!loadedQuiz?._id) {
            throw new Error('Quiz not found');
          }

          if (loadedQuiz.metadata?.savedAsDraft === true) {
            navigate(
              `/create/${loadedQuiz.isChallenge ? 'challenge' : 'manual'}?draftId=${encodeURIComponent(loadedQuiz._id)}`,
              { replace: true }
            );
            return;
          }

          setEditQuizId(loadedQuiz._id);
          setActiveDraftId(null);
          setAttemptCount(Number(loadedQuiz.attemptCount || 0));
          setIsChallengeBuilder(loadedQuiz.isChallenge === true);
          setServerVersion(Number(loadedQuiz.version || 1));

          const hydrated = fromServerQuizAndQuestions(
            loadedQuiz,
            loadedQuestions,
            loadedQuiz.isChallenge ? 'challenge' : 'quiz'
          );
          const mapped = applyBuilderQuizDataToManualState(hydrated.data, hydrated.mode);
          skipDirtyEffectRef.current = true;
          suppressHistoryRef.current = true;
          setTitle(mapped.title || '');
          setDescription(mapped.description || '');
          setCoverImage(mapped.coverImage || '');
          setCategory(mapped.category || 'General');
          setDifficulty(mapped.difficulty || 'All Levels');
          setVisibility(mapped.visibility || 'private');
          setTags(Array.isArray(mapped.tags) ? mapped.tags : ['quiz', 'practice']);
          setSections(Array.isArray(mapped.sections) ? mapped.sections : []);
          setTimerMode(mapped.timerMode || 'none');
          setTimeLimit(mapped.timeLimit ?? 15);
          setInstantFeedback(mapped.instantFeedback === true);
          setAllowReview(mapped.allowReview !== false);
          setShowExplanation(mapped.showExplanation !== false);
          setShuffleQuestions(mapped.shuffleQuestions === true);
          setShuffleOptions(mapped.shuffleOptions === true);
          setChallengeDuration(mapped.challengeDuration || 15);
          setChallengeDeadline(
            mapped.challengeDeadline || toLocalDateTimeValue(new Date(Date.now() + 7 * 86400000))
          );
          setChallengeAccessType(mapped.challengeAccessType || 'public');
          setChallengeInviteAccessType(mapped.challengeInviteAccessType || 'invitation');
          if (mapped.questions.length > 0) {
            setQuestions(mapped.questions);
          }
          setUndoRedoState({ past: [], future: [] });
          hasUnsavedChangesRef.current = false;
          setLastSavedAt(loadedQuiz.updatedAt ? new Date(loadedQuiz.updatedAt) : new Date());
          setRecoveryStatus('Synced');
          setFeedback({ type: 'success', text: `Loaded "${loadedQuiz.title}" for editing.` });
        } catch (err) {
          if (isMounted) {
            setFeedback({
              type: 'error',
              text: err?.response?.data?.message || err?.message || 'Failed to load quiz for editing.',
            });
          }
        } finally {
          if (isMounted) {
            skipDirtyEffectRef.current = true;
            setRecoveryReady(true);
            setIsLoadingDraft(false);
          }
        }
      };
      fetchQuizForEdit();
      return () => {
        isMounted = false;
      };
    }

    if (!draftIdParam) {
      let isMounted = true;
      const restoreCheckpoint = async () => {
        try {
          if (recoveryUserId) {
            const checkpoint = await loadQuizBuilderCheckpoint(recoveryUserId, challengeRoute);
            let recoveredDraftId = checkpoint?.draftId || null;
            if (recoveredDraftId) {
              try {
                const { data } = await api.get(`/quiz/drafts/${recoveredDraftId}`);
                const draft = data.data?.draft;
                if (
                  !draft ||
                  Boolean(draft.isChallenge) !== challengeRoute ||
                  (challengeRoute && draft.challengeStatus !== 'draft' && draft.metadata?.savedAsDraft !== true)
                ) {
                  recoveredDraftId = null;
                }
              } catch (error) {
                if (error.response?.status === 404) recoveredDraftId = null;
              }
            }
            if (isMounted && checkpoint) {
              skipDirtyEffectRef.current = true;
              applyLocalCheckpoint(checkpoint, recoveredDraftId);
              setRecoveryStatus('Recovered');
              setFeedback({
                type: 'success',
                text:
                  checkpoint.draftId && !recoveredDraftId
                    ? 'Recovered your local work. Save Draft will create a new copy.'
                    : 'Recovered your latest builder checkpoint.',
              });
            }
          } else {
            setRecoveryStatus('Ready locally');
          }
        } catch (error) {
          if (isMounted) {
            setRecoveryStatus('Recovery unavailable');
            setFeedback({ type: 'error', text: error.message || 'Could not load the local quiz checkpoint.' });
          }
        } finally {
          if (isMounted) {
            skipDirtyEffectRef.current = true;
            setRecoveryReady(true);
          }
        }
      };

      restoreCheckpoint();
      return () => {
        isMounted = false;
      };
    }

    let isMounted = true;
    const fetchDraft = async () => {
      setIsLoadingDraft(true);
      try {
        const { data } = await api.get(`/quiz/drafts/${draftIdParam}`);
        if (!isMounted) return;
        const d = data.data?.draft;
        if (d) {
          if (Boolean(d.isChallenge) !== challengeRoute) {
            navigate(`/create/${d.isChallenge ? 'challenge' : 'manual'}?draftId=${encodeURIComponent(d._id)}`, {
              replace: true,
            });
            return;
          }
          skipDirtyEffectRef.current = true;
          setActiveDraftId(d._id);
          setIsChallengeBuilder(d.isChallenge === true);
          setServerVersion(Number(d.version || 1));
          const hydrated = fromServerQuizAndQuestions(
            d,
            Array.isArray(d.questions) ? d.questions : [],
            d.isChallenge ? 'challenge' : 'quiz'
          );
          const mapped = applyBuilderQuizDataToManualState(hydrated.data, hydrated.mode);
          suppressHistoryRef.current = true;
          setTitle(mapped.title || '');
          setDescription(mapped.description || '');
          setCoverImage(mapped.coverImage || '');
          setCategory(mapped.category || 'General');
          setDifficulty(mapped.difficulty || 'All Levels');
          setVisibility(mapped.visibility || 'private');
          setTags(Array.isArray(mapped.tags) ? mapped.tags : ['quiz', 'practice']);
          setSections(Array.isArray(mapped.sections) ? mapped.sections : []);
          setTimerMode(mapped.timerMode || 'none');
          setTimeLimit(mapped.timeLimit ?? 15);
          setInstantFeedback(mapped.instantFeedback === true);
          setAllowReview(mapped.allowReview !== false);
          setShowExplanation(mapped.showExplanation !== false);
          setShuffleQuestions(mapped.shuffleQuestions === true);
          setShuffleOptions(mapped.shuffleOptions === true);
          setChallengeDuration(mapped.challengeDuration || 15);
          setChallengeDeadline(
            mapped.challengeDeadline || toLocalDateTimeValue(new Date(Date.now() + 7 * 86400000))
          );
          setChallengeAccessType(mapped.challengeAccessType || 'public');
          setChallengeInviteAccessType(mapped.challengeInviteAccessType || 'invitation');
          if (mapped.questions.length > 0) {
            setQuestions(mapped.questions);
          }

          if (d.updatedAt) {
            setLastSavedAt(new Date(d.updatedAt));
          }

          if (recoveryUserId) {
            try {
              const checkpoint = await loadQuizBuilderCheckpoint(recoveryUserId, Boolean(d.isChallenge));
              const checkpointMatchesDraft = checkpoint?.draftId === String(d._id);
              const checkpointIsNewer =
                checkpointMatchesDraft &&
                (!d.updatedAt || new Date(checkpoint.savedAt).getTime() > new Date(d.updatedAt).getTime());
              if (isMounted && checkpointIsNewer) {
                skipDirtyEffectRef.current = true;
                applyLocalCheckpoint(checkpoint);
                setRecoveryStatus('Recovered');
                setFeedback({ type: 'success', text: 'Recovered newer local changes to this draft.' });
              } else if (isMounted) {
                setRecoveryStatus('Synced');
                setFeedback({ type: 'success', text: `Loaded draft: "${d.title}"` });
              }
            } catch (error) {
              if (isMounted) {
                setRecoveryStatus('Recovery unavailable');
                setFeedback({ type: 'error', text: error.message || 'Could not check local checkpoint.' });
              }
            }
          } else {
            setRecoveryStatus('Synced');
            setFeedback({ type: 'success', text: `Loaded draft: "${d.title}"` });
          }
        }
      } catch (err) {
        const draftMissing = err?.response?.status === 404;
        if (isMounted) setActiveDraftId(null);
        if (recoveryUserId) {
          try {
            const checkpoint = await loadQuizBuilderCheckpoint(recoveryUserId, challengeRoute);
            if (isMounted && checkpoint?.draftId === String(draftIdParam)) {
              skipDirtyEffectRef.current = true;
              applyLocalCheckpoint(checkpoint, draftMissing ? null : checkpoint.draftId);
              setRecoveryStatus('Offline recovery');
              setFeedback({
                type: 'success',
                text: draftMissing
                  ? 'Recovered your local work. Save Draft will create a new copy.'
                  : 'The server draft is unavailable. Your local work was recovered.',
              });
            } else if (isMounted) {
              setFeedback({ type: 'error', text: 'Failed to load draft data. You can start fresh.' });
            }
          } catch (recoveryError) {
            if (isMounted) {
              setRecoveryStatus('Recovery unavailable');
              setFeedback({
                type: 'error',
                text: recoveryError.message || err?.response?.data?.message || 'Failed to load draft data.',
              });
            }
          }
        } else if (isMounted) {
          setFeedback({ type: 'error', text: 'Failed to load draft data. You can start fresh.' });
        }
      } finally {
        if (isMounted) {
          skipDirtyEffectRef.current = true;
          setRecoveryReady(true);
          setIsLoadingDraft(false);
        }
      }
    };
    fetchDraft();
    return () => {
      isMounted = false;
    };
  }, [challengeRoute, draftIdParam, quizIdParam, navigate, recoveryUserId]);

  useEffect(() => {
    if (!recoveryReady) return;
    if (skipDirtyEffectRef.current) {
      skipDirtyEffectRef.current = false;
      return;
    }
    changeRevisionRef.current += 1;
    hasUnsavedChangesRef.current = true;
  }, [
    recoveryReady,
    title,
    description,
    coverImage,
    customCoverUrl,
    category,
    difficulty,
    visibility,
    tags,
    sections,
    timerMode,
    timeLimit,
    instantFeedback,
    allowReview,
    showExplanation,
    shuffleQuestions,
    shuffleOptions,
    isChallengeBuilder,
    challengeDuration,
    challengeDeadline,
    challengeAccessType,
    challengeInviteAccessType,
    questions,
  ]);

  // Warn before closing tab with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (event) => {
      if (hasUnsavedChangesRef.current && hasEditorContentRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // Local IndexedDB/checkpoint backup on edit
  useEffect(() => {
    if (!recoveryReady || !recoveryUserId) return undefined;
    const timer = window.setTimeout(async () => {
      if (recoveryDisabledRef.current || !hasUnsavedChangesRef.current || !hasEditorContentRef.current) return;
      setRecoveryStatus('Saving locally...');
      try {
        await saveQuizBuilderCheckpoint(recoveryUserId, recoverySnapshotRef.current);
        setRecoveryStatus('Saved locally');
      } catch (error) {
        setRecoveryStatus('Local checkpoint failed');
        setFeedback({ type: 'error', text: error.message || 'Could not save the local quiz checkpoint.' });
      }
    }, 750);

    return () => window.clearTimeout(timer);
  }, [
    recoveryReady,
    recoveryUserId,
    activeDraftId,
    lastSavedAt,
    title,
    description,
    coverImage,
    category,
    difficulty,
    visibility,
    tags,
    sections,
    timerMode,
    timeLimit,
    instantFeedback,
    allowReview,
    showExplanation,
    shuffleQuestions,
    shuffleOptions,
    isChallengeBuilder,
    challengeDuration,
    challengeDeadline,
    challengeAccessType,
    challengeInviteAccessType,
    questions,
  ]);

  // Debounced autosave to server (every 12s after idle change when draft exists or content present, plus 2m safety sweep)
  useEffect(() => {
    if (!recoveryReady) return undefined;
    const timer = window.setInterval(() => {
      if (
        !recoveryDisabledRef.current &&
        hasUnsavedChangesRef.current &&
        hasEditorContentRef.current &&
        !isSavingRef.current &&
        !syncConflict
      ) {
        handleSaveRef.current?.(true, { auto: true });
      }
    }, 30 * 1000);

    return () => window.clearInterval(timer);
  }, [recoveryReady, syncConflict]);

  useEffect(() => {
    if (!recoveryReady || !recoveryUserId) return undefined;
    const flushCheckpoint = () => {
      if (recoveryDisabledRef.current || !hasUnsavedChangesRef.current || !hasEditorContentRef.current) return;
      saveQuizBuilderCheckpoint(recoveryUserId, recoverySnapshotRef.current).catch(() => {});
    };
    const syncWhenOnline = () => {
      if (
        !recoveryDisabledRef.current &&
        hasUnsavedChangesRef.current &&
        hasEditorContentRef.current &&
        !isSavingRef.current &&
        !syncConflict
      ) {
        handleSaveRef.current?.(true, { auto: true });
      }
    };

    window.addEventListener('pagehide', flushCheckpoint);
    window.addEventListener('online', syncWhenOnline);
    return () => {
      window.removeEventListener('pagehide', flushCheckpoint);
      window.removeEventListener('online', syncWhenOnline);
    };
  }, [recoveryReady, recoveryUserId, syncConflict]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.isComposing) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'z' && !e.shiftKey) {
          if (undoRedoState.past.length > 0) {
            e.preventDefault();
            handleUndo();
          }
          return;
        }
        if ((lower === 'z' && e.shiftKey) || lower === 'y') {
          if (undoRedoState.future.length > 0) {
            e.preventDefault();
            handleRedo();
          }
          return;
        }
        if (lower === 'p' && e.shiftKey) {
          e.preventDefault();
          setShowPreviewModal((prev) => !prev);
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isQuestionsLocked) {
        e.preventDefault();
        addQuestion();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveRef.current?.(!editQuizId);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undoRedoState.past.length, undoRedoState.future.length, handleUndo, handleRedo, isQuestionsLocked, editQuizId]);

  useEffect(() => {
    if (feedback) {
      const timer = setTimeout(() => setFeedback(null), 4500);
      return () => clearTimeout(timer);
    }
  }, [feedback]);

  // ── Cover Image Handlers ──
  const processCoverFile = async (file) => {
    if (!file || !file.type.startsWith('image/')) {
      setFeedback({ type: 'error', text: 'Please upload a valid image file (PNG, JPG, WebP).' });
      return;
    }
    setCoverUploading(true);
    try {
      const result = await compressImage(file, { maxWidth: 1280, maxHeight: 720, quality: 0.85 });
      const reader = new FileReader();
      reader.onload = (e) => {
        setCoverImage(e.target.result);
        setCoverStats({
          originalSize: Math.round(result.originalSize / 1024),
          compressedSize: Math.round(result.compressedSize / 1024),
        });
        setCoverUploading(false);
        setFeedback({ type: 'success', text: `Cover optimized & set (${Math.round(result.compressedSize / 1024)} KB).` });
      };
      reader.readAsDataURL(result.file);
    } catch {
      setCoverUploading(false);
      setFeedback({ type: 'error', text: 'Failed to process image. You can paste an image URL instead.' });
    }
  };

  const validateRemoteImageUrl = async (value) => {
    if (!value?.trim() || value.trim().startsWith('data:image/')) return true;
    try {
      await MediaService.validateImageUrl(value.trim());
      return true;
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error?.response?.data?.message || 'Use a public HTTPS URL for a supported image.',
      });
      return false;
    }
  };

  const applyCustomCoverUrl = async () => {
    if (!customCoverUrl.trim()) return;
    if (!await validateRemoteImageUrl(customCoverUrl)) return;
    setCoverImage(customCoverUrl.trim());
    setCoverStats(null);
    setCustomCoverUrl('');
    setFeedback({ type: 'success', text: 'Cover image URL set.' });
  };

  // ── Section Management ──
  const addSectionHandler = useCallback((sectionTitle) => {
    const clean = String(sectionTitle || '').trim();
    if (!clean) return;
    const newSec = {
      id: createBuilderId('sec'),
      title: clean,
      description: '',
      orderIndex: sections.length,
    };
    setSections((prev) => [...prev, newSec]);
    toast.success(`Added section "${clean}"`);
  }, [sections.length]);

  const renameSectionHandler = useCallback((sectionId, nextTitle) => {
    setSections((prev) => prev.map((s) => (s.id === sectionId ? { ...s, title: nextTitle } : s)));
  }, []);

  const deleteSectionHandler = useCallback((sectionId) => {
    setSections((prev) => prev.filter((s) => s.id !== sectionId).map((s, idx) => ({ ...s, orderIndex: idx })));
    setQuestions((prev) => prev.map((q) => (q.sectionId === sectionId ? { ...q, sectionId: null } : q)));
  }, [setQuestions]);

  // ── Question Operations ──
  const addQuestion = (type = 'multiple_choice', sectionId = null) => {
    if (isChallengeBuilder && questions.length >= 10) {
      setFeedback({ type: 'error', text: 'Challenges can include up to 10 questions.' });
      return;
    }
    const newQ = {
      id: `q-${globalThis.crypto.randomUUID()}`,
      text: '',
      type,
      options: type === 'true_false' ? ['True', 'False'] : ['', '', '', ''],
      correctIndex: 0,
      correctIndexes: [0],
      shortAnswer: '',
      marks: 1,
      negativeMarks: 0,
      explanation: '',
      explanationMedia: [],
      difficulty: 'Inherit',
      category,
      sectionId: sectionId ?? questions[activeQuestionIndex]?.sectionId ?? null,
      tags: [],
      mediaUrl: '',
      activeTab: 'content',
    };
    setQuestions([...questions, newQ]);
    setActiveQuestionIndex(questions.length);
    setCanvasView('editor');
  };

  const duplicateQuestion = (index) => {
    if (isChallengeBuilder && questions.length >= 10) {
      setFeedback({ type: 'error', text: 'Challenges can include up to 10 questions.' });
      return;
    }
    const q = questions[index];
    const duplicated = {
      ...q,
      id: `q-${globalThis.crypto.randomUUID()}`,
      text: `${q.text} (Copy)`,
      options: [...q.options],
      optionIds: q.optionIds.map(() => globalThis.crypto.randomUUID()),
      optionMedia: {},
      correctIndexes: [...q.correctIndexes],
    };
    const updated = [...questions];
    updated.splice(index + 1, 0, duplicated);
    setQuestions(updated);
    setActiveQuestionIndex(index + 1);
    setFeedback({ type: 'success', text: `Question ${index + 1} duplicated.` });
  };

  const deleteQuestion = (index) => {
    if (questions.length <= 1) {
      setFeedback({ type: 'error', text: 'A quiz must contain at least one question.' });
      return;
    }
    setQuestions(questions.filter((_, i) => i !== index));
    setActiveQuestionIndex((prev) => Math.max(0, Math.min(prev, questions.length - 2)));
  };

  useEffect(() => {
    if (activeQuestionIndex >= questions.length) {
      setActiveQuestionIndex(Math.max(0, questions.length - 1));
    }
  }, [questions.length, activeQuestionIndex]);

  const jumpToQuestion = (index) => {
    setActiveQuestionIndex(Math.max(0, Math.min(questions.length - 1, index)));
    setCanvasView('editor');
    window.requestAnimationFrame(() => {
      document.querySelector('.builder-question-title')?.focus({ preventScroll: true });
    });
  };

  const jumpToQuestionById = useCallback(
    (questionId) => {
      const idx = questions.findIndex((q) => q.id === questionId);
      if (idx >= 0) {
        jumpToQuestion(idx);
      }
    },
    [questions]
  );

  const updateQuestionField = (index, field, value) => {
    const updated = [...questions];
    const question = updated[index];
    updated[index] = { ...question, [field]: value };
    if (field === 'text') {
      updated[index].accessibilityMedia = (question.accessibilityMedia || []).map((clip) => ({
        ...clip,
        equivalenceReviewed: false,
      }));
    }
    setQuestions(updated);
  };

  const setQuestionType = (index, newType) => {
    const updated = [...questions];
    const q = updated[index];
    q.type = newType;
    if (newType === 'true_false') {
      q.options = ['True', 'False'];
      q.optionIds = q.options.map(() => globalThis.crypto.randomUUID());
      q.optionMedia = {};
      q.correctIndex = 0;
      q.correctIndexes = [0];
    } else if (newType === 'short_answer') {
      q.options = [];
      q.optionIds = [];
      q.optionMedia = {};
    } else {
      if (!q.options || q.options.length < 2) {
        q.options = ['', '', '', ''];
        q.optionIds = q.options.map(() => globalThis.crypto.randomUUID());
        q.optionMedia = {};
      }
    }
    setQuestions(updated);
  };

  const updateOptionText = (qIndex, oIndex, value) => {
    const updated = [...questions];
    const question = updated[qIndex];
    const optionId = question.optionIds[oIndex];
    updated[qIndex] = {
      ...question,
      options: question.options.map((option, index) => (index === oIndex ? value : option)),
      optionMedia: {
        ...question.optionMedia,
        [optionId]: (question.optionMedia[optionId] || []).map((clip) => ({
          ...clip,
          equivalenceReviewed: false,
        })),
      },
    };
    setQuestions(updated);
  };

  const addOptionToQuestion = (qIndex) => {
    const updated = [...questions];
    if (updated[qIndex].options.length >= MAX_BUILDER_OPTIONS) {
      setFeedback({ type: 'error', text: `Maximum ${MAX_BUILDER_OPTIONS} options allowed per question.` });
      return;
    }
    updated[qIndex] = {
      ...updated[qIndex],
      options: [...updated[qIndex].options, ''],
      optionIds: [...updated[qIndex].optionIds, globalThis.crypto.randomUUID()],
    };
    setQuestions(updated);
  };

  const removeOptionFromQuestion = (qIndex, oIndex) => {
    if (questions[qIndex].options.length <= 2) {
      setFeedback({ type: 'error', text: 'Choice questions must have at least 2 options.' });
      return;
    }
    setQuestions((previous) =>
      previous.map((question, index) => (index === qIndex ? removeBuilderOption(question, oIndex) : question))
    );
  };

  const updateItemMedia = (questionId, optionId, clips, targetRole = 'auto') => {
    setQuestions((previous) =>
      previous.map((question) => {
        if (question.id !== questionId) return question;
        if (targetRole === 'explanation' || optionId === 'explanation') {
          return { ...question, explanationMedia: clips };
        }
        if (optionId && question.optionIds.includes(optionId)) {
          return { ...question, optionMedia: { ...question.optionMedia, [optionId]: clips } };
        }
        return { ...question, accessibilityMedia: clips };
      })
    );
  };

  const moveOption = (questionId, optionId, direction) => {
    setQuestions((previous) =>
      previous.map((question) => {
        if (question.id !== questionId) return question;
        const from = question.optionIds.indexOf(optionId);
        return reorderBuilderOption(question, from, from + direction);
      })
    );
    setFeedback({ type: 'success', text: 'Answer choice reordered (answer key preserved).' });
  };

  const toggleOptionCorrect = (qIndex, oIndex) => {
    const updated = [...questions];
    const q = updated[qIndex];
    if (q.type === 'checkboxes') {
      const exists = q.correctIndexes.includes(oIndex);
      if (exists) {
        if (q.correctIndexes.length <= 1) {
          setFeedback({ type: 'error', text: 'At least one correct answer must be selected.' });
          return;
        }
        q.correctIndexes = q.correctIndexes.filter((i) => i !== oIndex);
      } else {
        q.correctIndexes = [...q.correctIndexes, oIndex].sort((a, b) => a - b);
      }
    } else {
      q.correctIndex = oIndex;
    }
    setQuestions(updated);
  };

  // ── Bulk & Reducer Actions ──
  const commitReducerAction = useCallback(
    (action, extraToast = '') => {
      const initialState = {
        ...createInitialHistoryState(builderQuizData),
        activeQuestionId: questions[activeQuestionIndex]?.id ?? builderQuizData.questions[0]?.id ?? null,
        selectedQuestionIds,
      };
      const nextState = builderReducer(initialState, action);
      if (nextState.present === initialState.present && nextState.selectedQuestionIds === initialState.selectedQuestionIds) {
        return;
      }
      if (nextState.selectedQuestionIds !== selectedQuestionIds) {
        setSelectedQuestionIds(nextState.selectedQuestionIds);
      }
      if (nextState.present !== initialState.present) {
        discreteHistoryRef.current = true;
        const mapped = applyBuilderQuizDataToManualState(nextState.present, builderMode);
        setQuestions(mapped.questions);
        if (nextState.activeQuestionId) {
          const nextIdx = mapped.questions.findIndex((item) => item.id === nextState.activeQuestionId);
          if (nextIdx >= 0) setActiveQuestionIndex(nextIdx);
        }
        if (extraToast) {
          toast.success(extraToast);
        }
      }
    },
    [builderQuizData, builderMode, questions, activeQuestionIndex, selectedQuestionIds, setQuestions]
  );

  const reorderQuestionTo = useCallback(
    (fromIndex, toIndex) => {
      if (isQuestionsLocked) return;
      commitReducerAction({ type: 'REORDER_QUESTION', fromIndex, toIndex });
    },
    [commitReducerAction, isQuestionsLocked]
  );

  const handleToggleSelectQuestion = useCallback(
    (questionId) => {
      commitReducerAction({ type: 'TOGGLE_SELECT_QUESTION', questionId });
    },
    [commitReducerAction]
  );

  const handleSelectAllQuestions = useCallback(() => {
    setBulkMode(true);
    commitReducerAction({ type: 'SELECT_ALL_QUESTIONS' });
  }, [commitReducerAction]);

  const handleClearSelection = useCallback(() => {
    setSelectedQuestionIds([]);
    setBulkMode(false);
  }, []);

  const handleBulkDelete = useCallback(() => {
    commitReducerAction({ type: 'BULK_DELETE_SELECTED' }, 'Removed selected questions');
    setSelectedQuestionIds([]);
    setBulkMode(false);
  }, [commitReducerAction]);

  const handleBulkDuplicate = useCallback(() => {
    commitReducerAction({ type: 'BULK_DUPLICATE_SELECTED', mode: builderMode }, 'Duplicated selected questions');
  }, [commitReducerAction, builderMode]);

  const handleBulkMove = useCallback(
    (direction) => {
      commitReducerAction({ type: 'BULK_MOVE_SELECTED', direction });
    },
    [commitReducerAction]
  );

  const handleBulkApplyFields = useCallback(
    (patch) => {
      commitReducerAction({ type: 'BULK_UPDATE_FIELDS', patch }, 'Applied bulk changes');
    },
    [commitReducerAction]
  );

  const handleInsertBankQuestion = useCallback(
    (bankItem) => {
      if (isQuestionsLocked) return;
      const converted = fromBankQuestion(bankItem);
      commitReducerAction(
        { type: 'INSERT_QUESTIONS', questions: [converted], mode: builderMode },
        'Inserted copy from Question Bank'
      );
      setSidebarTab('questions');
      setCanvasView('editor');
    },
    [commitReducerAction, builderMode, isQuestionsLocked]
  );

  const handleInsertImportedQuestions = useCallback(
    (importedQuestions, sectionTitles = []) => {
      if (isQuestionsLocked || !Array.isArray(importedQuestions) || importedQuestions.length === 0) return;
      if (sectionTitles.length > 0) {
        setSections((prev) => {
          const existingTitles = new Set(prev.map((s) => s.title.toLowerCase()));
          const additions = sectionTitles
            .filter((t) => !existingTitles.has(t.toLowerCase()))
            .map((t, i) => ({
              id: createBuilderId('sec'),
              title: t,
              description: '',
              orderIndex: prev.length + i,
            }));
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      }
      commitReducerAction(
        { type: 'INSERT_QUESTIONS', questions: importedQuestions, mode: builderMode },
        `Added ${importedQuestions.length} imported question${importedQuestions.length === 1 ? '' : 's'} to draft`
      );
    },
    [commitReducerAction, builderMode, isQuestionsLocked]
  );

  const createBankClient = useCallback(() => {
    if (bankClientOverride) return bankClientOverride;
    const ownerStr = recoveryUserId ? String(recoveryUserId) : '';
    if (!/^[0-9a-fA-F]{24}$/.test(ownerStr)) return null;
    return new QuestionBankClient(ownerStr, async (request) => {
      const response = await api.request({ ...request, timeout: 15000 });
      return response.data;
    });
  }, [bankClientOverride, recoveryUserId]);

  const handleSaveSingleToBank = useCallback(
    async (builderQuestion) => {
      const client = createBankClient();
      if (!client || typeof client.create !== 'function') {
        toast.error('Sign in to save questions to your Question Bank.');
        return;
      }
      try {
        const fields = toBankQuestionPayload(builderQuestion, builderQuizData);
        const controller = new AbortController();
        const res = await client.create(fields, controller.signal);
        toast.success(res?.duplicate ? 'Already in your Question Bank' : 'Saved question to Question Bank');
      } catch (err) {
        toast.error(err?.message || 'Could not save question to Question Bank.');
      }
    },
    [createBankClient, builderQuizData]
  );

  const handleBulkSaveToBank = useCallback(async () => {
    const client = createBankClient();
    if (!client || typeof client.create !== 'function') {
      toast.error('Sign in to save questions to your Question Bank.');
      return;
    }
    const picked = builderQuizData.questions.filter(
      (q) => selectedQuestionIds.includes(q.id) && q.question.trim().length > 0
    );
    if (picked.length === 0) {
      toast.error('Select at least one question with a prompt before saving to Bank.');
      return;
    }
    setSavingToBank(true);
    try {
      const controller = new AbortController();
      let savedCount = 0;
      for (const item of picked) {
        const fields = toBankQuestionPayload(item, builderQuizData);
        await client.create(fields, controller.signal);
        savedCount += 1;
      }
      toast.success(`Saved ${savedCount} question${savedCount === 1 ? '' : 's'} to Question Bank`);
    } catch (err) {
      toast.error(err?.message || 'Failed while saving selected questions to Bank.');
    } finally {
      setSavingToBank(false);
    }
  }, [createBankClient, builderQuizData, selectedQuestionIds]);

  const handleRestoreRevision = useCallback(
    async (revisionId) => {
      const activeServerId = editQuizId || activeDraftId;
      if (!activeServerId || isQuestionsLocked) return;
      setRestoringRevisionId(revisionId);
      try {
        const res = await QuizService.restoreQuizRevision(activeServerId, revisionId);
        const restoredQuiz = res?.quiz;
        const restoredQuestions = Array.isArray(res?.questions) ? res.questions : [];
        if (restoredQuiz) {
          const hydrated = fromServerQuizAndQuestions(restoredQuiz, restoredQuestions, builderMode);
          applyBuilderSnapshotToManual(hydrated.data, { resetHistory: false });
          if (typeof restoredQuiz.version === 'number') setServerVersion(restoredQuiz.version);
          hasUnsavedChangesRef.current = false;
          setSyncConflict(null);
          toast.success('Restored version snapshot');
          await loadRevisions(activeServerId);
        }
      } catch (err) {
        toast.error(err?.response?.data?.message || 'Could not restore revision.');
      } finally {
        setRestoringRevisionId(null);
      }
    },
    [editQuizId, activeDraftId, isQuestionsLocked, builderMode, applyBuilderSnapshotToManual, loadRevisions]
  );

  const handleDuplicateEditableCopy = useCallback(async () => {
    if (!editQuizId) return;
    try {
      const res = await QuizService.duplicateDraft(editQuizId);
      const copiedId = res?.draft?._id || res?.quiz?._id || res?._id;
      if (copiedId) {
        toast.success('Created an editable draft copy.');
        navigate(`/create/${isChallengeBuilder ? 'challenge' : 'quiz'}?draftId=${encodeURIComponent(copiedId)}`);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not duplicate quiz as a draft.');
    }
  }, [editQuizId, isChallengeBuilder, navigate]);

  // ── Save & Publish (with Optimistic Concurrency & Honest Offline/Error Handling) ──
  const handleSave = async (
    isDraft = false,
    { auto = false, visibilityOverride = null, forceOverwrite = false } = {}
  ) => {
    if (!recoveryReady || isLoadingDraft || isSavingRef.current) return;
    if (editQuizId && auto) return;
    if (!title.trim() && !auto) {
      setFeedback({ type: 'error', text: `Please enter a ${isChallengeBuilder ? 'challenge' : 'quiz'} title before saving.` });
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setRecoveryStatus('Offline; saved locally');
      if (!auto) {
        setFeedback({ type: 'error', text: 'You appear to be offline. Changes are safely saved locally and will sync when online.' });
      }
      return;
    }

    if (isChallengeBuilder && !isDraft) {
      const deadline = new Date(challengeDeadline);
      if (!Number.isFinite(challengeDuration) || challengeDuration <= 0) {
        setFeedback({ type: 'error', text: 'Set a valid challenge duration before publishing.' });
        return;
      }
      if (!Number.isFinite(deadline.getTime()) || deadline <= new Date()) {
        setFeedback({ type: 'error', text: 'Set a future challenge deadline before publishing.' });
        return;
      }
    }

    if (isChallengeBuilder && questions.length > 10) {
      setFeedback({ type: 'error', text: 'Challenges can include up to 10 questions.' });
      return;
    }

    const imageUrls = [coverImage, ...questions.map((question) => question.mediaUrl)].filter(
      (url) => url?.trim() && !url.trim().startsWith('data:image/')
    );
    if (!auto) {
      for (const url of imageUrls) {
        if (!await validateRemoteImageUrl(url)) return;
      }
    }

    if (!isDraft) {
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        for (const item of mediaItemsByQuestion[i]) {
          const issue = firstMediaIssue(item.clips, item.text);
          if (!issue) continue;
          setFeedback({ type: 'error', text: `${item.label}. ${issue}` });
          setActiveQuestionIndex(i);
          setCanvasView('editor');
          openMedia(item);
          return;
        }
        if (!q.text.trim() && !q.accessibilityMedia?.length) {
          setActiveQuestionIndex(i);
          setCanvasView('editor');
          setFeedback({ type: 'error', text: `Question ${i + 1} has an empty prompt.` });
          return;
        }
        if (['multiple_choice', 'dropdown', 'checkboxes'].includes(q.type)) {
          const filled = q.options.filter(
            (option, index) => option.trim() || q.optionMedia?.[q.optionIds[index]]?.length
          );
          if (filled.length < 2) {
            setActiveQuestionIndex(i);
            setCanvasView('editor');
            setFeedback({ type: 'error', text: `Question ${i + 1} must have at least 2 non-empty options.` });
            return;
          }
          if (q.type === 'checkboxes' && !q.correctIndexes?.length) {
            setActiveQuestionIndex(i);
            setCanvasView('editor');
            setFeedback({ type: 'error', text: `Question ${i + 1} needs at least one correct option.` });
            return;
          }
        }
        if (q.type === 'short_answer' && !q.shortAnswer.trim()) {
          setActiveQuestionIndex(i);
          setCanvasView('editor');
          setFeedback({ type: 'error', text: `Question ${i + 1} requires an expected short answer keyword.` });
          return;
        }
      }
    }

    if (isSavingRef.current) return;
    const revisionAtSave = changeRevisionRef.current;
    const challengeDeadlineDate = new Date(challengeDeadline);
    isSavingRef.current = true;
    setSaving(true);
    if (auto) setRecoveryStatus('Syncing...');

    try {
      const effectiveVisibility = visibilityOverride
        ? visibilityOverride
        : isChallengeBuilder
          ? challengeAccessType === 'public'
            ? 'public'
            : 'private'
          : visibility;

      const payload = {
        draftId: activeDraftId,
        isAutosave: Boolean(auto),
        ...(!forceOverwrite && (editQuizId || activeDraftId) ? { expectedVersion: serverVersion } : {}),
        title: title.trim() || `Untitled ${isChallengeBuilder ? 'Challenge' : 'Quiz'}`,
        description: description.trim(),
        thumbnail: auto && coverImage.startsWith('data:image/') ? undefined : coverImage.trim(),
        category: category.trim() || 'General',
        difficulty,
        visibility: effectiveVisibility,
        isDraft,
        isChallenge: isChallengeBuilder,
        sections,
        durationMinutes: isChallengeBuilder ? Number(challengeDuration) : timerMode === 'none' ? 0 : Number(timeLimit),
        deadlineAt:
          isChallengeBuilder && Number.isFinite(challengeDeadlineDate.getTime())
            ? challengeDeadlineDate.toISOString()
            : null,
        accessType: isChallengeBuilder ? challengeAccessType : 'public',
        inviteAccessType:
          isChallengeBuilder && challengeAccessType === 'invite_only' ? challengeInviteAccessType : null,
        challengeStatus: isChallengeBuilder && isDraft ? 'draft' : 'active',
        builderMode: isChallengeBuilder ? 'challenge' : 'quiz',
        contentKind: 'quiz',
        tags,
        settings: {
          timerMode: isChallengeBuilder ? 'strict' : timerMode,
          timeLimit: isChallengeBuilder ? Number(challengeDuration) : timerMode === 'none' ? 0 : Number(timeLimit),
          instantFeedback: isChallengeBuilder ? false : instantFeedback,
          allowReview: isChallengeBuilder ? false : allowReview,
          showExplanation,
          shuffleQuestions,
          shuffleOptions,
        },
        metadata: {
          createdFrom: isChallengeBuilder ? 'challenge_builder' : 'quiz_builder',
          scoreableItems: questions.length,
          draftOnlyItems: 0,
        },
        questions: questions.map((q, i) => {
          const qType = q.type || 'multiple_choice';
          let opts = [];
          let correctAnswer = null;

          if (qType === 'true_false') {
            opts = [
              { label: 'A', text: q.options[0], isCorrect: q.correctIndex === 0 },
              { label: 'B', text: q.options[1], isCorrect: q.correctIndex === 1 },
            ];
            correctAnswer = q.correctIndex === 0 ? 'A' : 'B';
          } else if (qType === 'checkboxes') {
            opts = q.options.map((opt, optIndex) => ({
              label: String.fromCharCode(65 + optIndex),
              text: opt.trim() || (q.optionMedia?.[q.optionIds[optIndex]]?.length ? '' : `Option ${optIndex + 1}`),
              isCorrect: Array.isArray(q.correctIndexes) ? q.correctIndexes.includes(optIndex) : false,
            }));
            correctAnswer = opts.filter((o) => o.isCorrect).map((o) => o.label);
          } else if (qType === 'short_answer') {
            opts = [];
            correctAnswer = q.shortAnswer ? q.shortAnswer.trim() : '';
          } else {
            opts = q.options.map((opt, optIndex) => ({
              label: String.fromCharCode(65 + optIndex),
              text: opt.trim() || (q.optionMedia?.[q.optionIds[optIndex]]?.length ? '' : `Option ${optIndex + 1}`),
              isCorrect: optIndex === q.correctIndex,
            }));
            correctAnswer = String.fromCharCode(65 + q.correctIndex);
          }

          opts = opts.map((option, index) => ({
            ...option,
            optionId: q.optionIds[index],
            accessibilityMedia: q.optionMedia?.[q.optionIds[index]] || [],
          }));

          return {
            accessibilityMedia: q.accessibilityMedia || [],
            explanationMedia: q.explanationMedia || [],
            questionNumber: i + 1,
            questionText: q.text.trim() || (q.accessibilityMedia?.length ? '' : `Question ${i + 1}`),
            questionType: qType === 'true_false' ? 'multiple_choice' : qType,
            options: opts,
            correctAnswer,
            explanation: q.explanation ? q.explanation.trim() : '',
            difficulty: q.difficulty === 'Inherit' ? difficulty : q.difficulty,
            category: q.category || category,
            ...(q.sectionId ? { sectionId: q.sectionId } : {}),
            ...(Array.isArray(q.tags) && q.tags.length > 0 ? { tags: q.tags } : {}),
            marks: Number(q.marks) || 1,
            negativeMarks: Number(q.negativeMarks) || 0,
            ...(q.sourceBankQuestionId ? { sourceBankQuestionId: q.sourceBankQuestionId } : {}),
            media: q.mediaUrl ? { type: 'image', url: q.mediaUrl.trim() } : undefined,
          };
        }),
      };

      if (editQuizId && !activeDraftId) {
        if (payload.thumbnail?.startsWith('data:image/')) {
          const imageFile = await fileFromDataUrl(payload.thumbnail, 'quiz-cover.webp');
          await runWithUploadPanel(
            imageFile,
            { purpose: isChallengeBuilder ? 'Challenge cover' : 'Quiz cover' },
            async (onUploadProgress) => {
              const asset = await MediaService.uploadImage(
                imageFile,
                isChallengeBuilder ? 'challenge-cover' : 'quiz-cover',
                onUploadProgress
              );
              payload.thumbnail = asset.url;
            }
          );
        }
        const editPayload = { ...payload };
        delete editPayload.draftId;
        delete editPayload.isDraft;
        if (isQuestionsLocked) delete editPayload.questions;
        if (isChallengeBuilder && attemptCount > 0) {
          delete editPayload.durationMinutes;
          delete editPayload.deadlineAt;
          delete editPayload.accessType;
          delete editPayload.settings;
        }
        const updatedRes = await QuizService.updateQuiz(editQuizId, editPayload);
        const nextVer = updatedRes?.version ?? updatedRes?.quiz?.version;
        if (typeof nextVer === 'number') setServerVersion(nextVer);
        hasUnsavedChangesRef.current = changeRevisionRef.current !== revisionAtSave;
        setSyncConflict(null);
        setLastSavedAt(new Date());
        setRecoveryStatus('Synced');
        toast.success(`${isChallengeBuilder ? 'Challenge' : 'Quiz'} changes saved!`);
        if (sidebarTab === 'history') {
          await loadRevisions(editQuizId);
        }
        return;
      }

      const saveEndpoint = isChallengeBuilder ? '/challenges' : '/quiz/manual';
      const { data } =
        !auto && payload.thumbnail?.startsWith('data:image/')
          ? await (async () => {
              const imageFile = await fileFromDataUrl(payload.thumbnail, 'quiz-cover.webp');
              return runWithUploadPanel(
                imageFile,
                { purpose: isChallengeBuilder ? 'Challenge cover and content' : 'Quiz cover and content' },
                async (onUploadProgress) => {
                  const asset = await MediaService.uploadImage(
                    imageFile,
                    isChallengeBuilder ? 'challenge-cover' : 'quiz-cover',
                    onUploadProgress
                  );
                  payload.thumbnail = asset.url;
                  return api.post(saveEndpoint, payload);
                }
              );
            })()
          : await api.post(saveEndpoint, payload);

      const createdQuizId =
        data.data?.challengeId || data.data?.quizId || data.data?.challenge?._id || data.data?.quiz?._id;
      const nextVer = data.data?.version ?? data.data?.quiz?.version ?? data.data?.draft?.version;
      if (typeof nextVer === 'number') setServerVersion(nextVer);
      setSyncConflict(null);

      if (isDraft) {
        if (createdQuizId) {
          setActiveDraftId(createdQuizId);
          if (draftIdParam && draftIdParam !== createdQuizId && changeRevisionRef.current === revisionAtSave) {
            navigate(
              `/create/${isChallengeBuilder ? 'challenge' : 'manual'}?draftId=${encodeURIComponent(createdQuizId)}`,
              { replace: true }
            );
          }
          if (sidebarTab === 'history') {
            loadRevisions(createdQuizId);
          }
        }
        setLastSavedAt(new Date());
        hasUnsavedChangesRef.current = changeRevisionRef.current !== revisionAtSave;
        if (auto) {
          setRecoveryStatus('Synced');
        } else {
          setFeedback({
            type: 'success',
            text: activeDraftId
              ? `${isChallengeBuilder ? 'Challenge' : 'Quiz'} draft updated cleanly.`
              : `${isChallengeBuilder ? 'Challenge' : 'Quiz'} draft saved cleanly.`,
          });
        }
      } else {
        recoveryDisabledRef.current = true;
        hasUnsavedChangesRef.current = false;
        if (recoveryUserId) {
          try {
            await deleteQuizBuilderCheckpoint(recoveryUserId, isChallengeBuilder);
          } catch (error) {
            setRecoveryStatus('Cleanup failed');
            setFeedback({
              type: 'error',
              text: error.message || 'Published, but local recovery checkpoint cleanup failed.',
            });
          }
        }
        if (createdQuizId) {
          navigate(isChallengeBuilder ? `/challenges/${createdQuizId}` : `/quiz/${createdQuizId}`);
        } else {
          navigate(isChallengeBuilder ? '/challenges' : '/dashboard');
        }
      }
    } catch (err) {
      const status = err?.response?.status;
      if (status === 409) {
        const currentVer = err?.response?.data?.currentVersion ?? null;
        setSyncConflict({
          serverVersion: currentVer,
          message:
            err?.response?.data?.message ||
            'Another session modified this draft. Reload the server version or overwrite with your changes.',
        });
        setRecoveryStatus('Version conflict');
        hasUnsavedChangesRef.current = true;
        toast.error('Version conflict detected while saving.');
        return;
      }

      if (isChallengeBuilder && activeDraftId && status === 404) {
        setActiveDraftId(null);
        setRecoveryStatus('Saved locally');
        setFeedback({
          type: 'error',
          text: 'This draft is no longer available on the server. Your work is still here — use Save Draft to create a new copy.',
        });
        return;
      }

      if (!navigator.onLine || !err?.response) {
        setRecoveryStatus('Offline; saved locally');
      } else {
        setRecoveryStatus('Sync failed');
      }

      if (!auto) {
        setFeedback({
          type: 'error',
          text:
            Array.isArray(err?.response?.data?.errors) && err.response.data.errors.some((error) => error?.path)
              ? err.response.data.errors
                  .slice(0, 6)
                  .map((error) => `${error.path}: ${error.message}`)
                  .join('\n')
              : err?.response?.data?.message || `Failed to save ${isChallengeBuilder ? 'challenge' : 'quiz'}.`,
        });
      }
    } finally {
      isSavingRef.current = false;
      setSaving(false);
    }
  };

  handleSaveRef.current = handleSave;

  const builderSyncStatus = useMemo(
    () => ({
      state: saving
        ? 'saving'
        : syncConflict || recoveryStatus === 'Version conflict'
          ? 'conflict'
          : recoveryStatus.toLowerCase().includes('offline')
            ? 'offline'
            : recoveryStatus.toLowerCase().includes('failed') || recoveryStatus.toLowerCase().includes('error')
              ? 'error'
              : lastSavedAt
                ? 'saved'
                : 'idle',
      lastSavedAt: lastSavedAt ? lastSavedAt.getTime() : null,
      lastError: syncConflict?.message || null,
      serverVersion,
    }),
    [saving, syncConflict, recoveryStatus, lastSavedAt, serverVersion]
  );

  // Active Focused Question
  const qIndex = Math.max(0, Math.min(questions.length - 1, activeQuestionIndex));
  const q = questions[qIndex];
  const qMediaBundle = mediaItemsByQuestion[qIndex] || [];
  const promptMedia = qMediaBundle[0];
  const explanationMediaItem = qMediaBundle[qMediaBundle.length - 1];
  const optionMedia = qMediaBundle.slice(1, -1);
  const currentTypeObj = QUESTION_TYPES.find((t) => t.id === q?.type) || QUESTION_TYPES[0];
  const points = q?.marks ?? 1;

  return (
    <div className="builder-viewport">
      <FileUploadPopup
        isOpen={coverUploadOpen}
        onOpenChange={setCoverUploadOpen}
        title="Upload quiz cover"
        description="Choose an image for this quiz cover."
        accept="image/*"
        disabled={coverUploading}
        onFilesSelected={(files) => {
          void processCoverFile(files[0]);
        }}
      />

      <BuilderHeader
        title={title}
        mode={builderMode}
        origin={editQuizId ? 'edit' : activeDraftId ? 'draft' : 'create'}
        isChallenge={isChallengeBuilder}
        questionCount={questions.length}
        activeIndex={qIndex}
        canUndo={undoRedoState.past.length > 0}
        canRedo={undoRedoState.future.length > 0}
        isDirty={hasUnsavedChangesRef.current}
        isLocked={isQuestionsLocked}
        isSubmitting={saving}
        syncStatus={builderSyncStatus}
        validationReport={validationReport}
        showBankPanel={sidebarTab === 'bank'}
        showHistoryPanel={sidebarTab === 'history'}
        showSettingsPanel={canvasView === 'config'}
        onBack={() => {
          if (
            hasUnsavedChangesRef.current &&
            hasEditorContentRef.current &&
            typeof window.confirm === 'function' &&
            !window.confirm('You have unsaved changes. Leave the builder anyway?')
          ) {
            return;
          }
          navigate(editQuizId ? '/my-quizzes' : '/create');
        }}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleMobileNavigator={() => setMobileNavOpen((prev) => !prev)}
        onToggleBankPanel={() => setSidebarTab((prev) => (prev === 'bank' ? 'questions' : 'bank'))}
        onToggleHistoryPanel={() => setSidebarTab((prev) => (prev === 'history' ? 'questions' : 'history'))}
        onOpenPreview={() => setShowPreviewModal(true)}
        onToggleSettings={() => setCanvasView((prev) => (prev === 'config' ? 'editor' : 'config'))}
        onPrimarySubmit={(asDraft, visibilityOverride) => {
          void handleSave(asDraft, { visibilityOverride });
        }}
        onJumpToQuestion={jumpToQuestionById}
        onDuplicateEditableCopy={isQuestionsLocked ? handleDuplicateEditableCopy : undefined}
      />

      {feedback && (
        <div className={`feedback-toast ${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>
          {feedback.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="toast-close-btn" aria-label="Dismiss notification">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Dual-Sidebar Secondary Controls: Portaled into WorkspaceSidebar in MainLayout, inline in standalone tests */}
      <WorkspaceSidebarSection title="Quiz Builder Tools" order={1}>
        <div className="uqb-sidebar-shell">
          <div className="uqb-sidebar-view-switcher" role="group" aria-label="Workspace canvas mode">
            <button
              type="button"
              className={`uqb-chip-btn ${canvasView === 'editor' ? 'is-active' : ''}`}
              onClick={() => setCanvasView('editor')}
            >
              Editor
            </button>
            <button
              type="button"
              className={`uqb-chip-btn ${canvasView === 'config' ? 'is-active' : ''}`}
              onClick={() => setCanvasView('config')}
            >
              Config
            </button>
            <button
              type="button"
              className={`uqb-chip-btn ${canvasView === 'media' ? 'is-active' : ''}`}
              onClick={() => setCanvasView('media')}
            >
              Media
            </button>
            <button
              type="button"
              className={`uqb-chip-btn ${canvasView === 'import' ? 'is-active' : ''}`}
              onClick={() => setCanvasView('import')}
            >
              Import
            </button>
          </div>

          <div className="uqb-sidebar-panel-tabs" role="tablist" aria-label="Secondary sidebar panels">
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'questions'}
              className={`uqb-sidebar-tab-btn ${sidebarTab === 'questions' ? 'is-active' : ''}`}
              onClick={() => setSidebarTab('questions')}
            >
              Questions ({questions.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'bank'}
              className={`uqb-sidebar-tab-btn ${sidebarTab === 'bank' ? 'is-active' : ''}`}
              onClick={() => setSidebarTab('bank')}
            >
              Bank
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'checks'}
              className={`uqb-sidebar-tab-btn ${sidebarTab === 'checks' ? 'is-active' : ''}`}
              onClick={() => setSidebarTab('checks')}
            >
              Checks ({validationReport.errors.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'history'}
              className={`uqb-sidebar-tab-btn ${sidebarTab === 'history' ? 'is-active' : ''}`}
              onClick={() => setSidebarTab('history')}
            >
              History
            </button>
          </div>

          <div hidden={sidebarTab !== 'questions'}>
            <QuestionNavigator
              questions={builderQuizData.questions}
              sections={sections}
              activeQuestionId={questions[qIndex]?.id ?? null}
              selectedQuestionIds={selectedQuestionIds}
              bulkMode={bulkMode}
              mode={builderMode}
              isLocked={isQuestionsLocked}
              issuesByQuestionId={validationReport.issuesByQuestionId}
              isOpenMobile={mobileNavOpen}
              onCloseMobile={() => setMobileNavOpen(false)}
              onSelectActive={jumpToQuestionById}
              onToggleSelect={handleToggleSelectQuestion}
              onToggleBulkMode={() => {
                setBulkMode((prev) => {
                  if (prev) setSelectedQuestionIds([]);
                  return !prev;
                });
              }}
              onReorder={reorderQuestionTo}
              onAddQuestion={(secId) => addQuestion('multiple_choice', secId)}
              onDuplicateQuestion={duplicateQuestion}
              onDeleteQuestion={deleteQuestion}
              onOpenBank={() => setSidebarTab('bank')}
              onAddSection={addSectionHandler}
              onRenameSection={renameSectionHandler}
              onDeleteSection={deleteSectionHandler}
            />
          </div>

          {sidebarTab === 'bank' && (
            <BuilderQuestionBankPanel
              ownerId={recoveryUserId ? String(recoveryUserId) : null}
              mode={builderMode}
              currentQuestionCount={questions.length}
              isLocked={isQuestionsLocked}
              clientOverride={bankClientOverride || undefined}
              onInsertQuestion={handleInsertBankQuestion}
              onClose={() => setSidebarTab('questions')}
            />
          )}

          {sidebarTab === 'checks' && (
            <aside className="uqb-side-panel" aria-label="Validation checks">
              <div className="uqb-panel-header">
                <div className="uqb-panel-title-wrap">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <div>
                    <h3>Validation Checks</h3>
                    <p>
                      {validationReport.readinessScore}% ready · {validationReport.errors.length} blocking ·{' '}
                      {validationReport.warnings.length} warnings
                    </p>
                  </div>
                </div>
              </div>
              <div className="uqb-panel-body">
                {validationReport.errors.length === 0 && validationReport.warnings.length === 0 ? (
                  <div className="uqb-validation-pass">
                    <CheckCircle2 size={18} aria-hidden="true" />
                    <div>
                      <strong>All checks passed</strong>
                      <p>Questions, answer keys, media accessibility, and settings are valid.</p>
                    </div>
                  </div>
                ) : (
                  <>
                    {validationReport.errors.map((issue) => (
                      <button
                        key={issue.id}
                        type="button"
                        className="uqb-validation-issue is-error"
                        onClick={() => {
                          if (issue.questionId) {
                            jumpToQuestionById(issue.questionId);
                          } else {
                            setCanvasView('config');
                          }
                        }}
                      >
                        <AlertCircle size={15} aria-hidden="true" />
                        <span>{issue.message}</span>
                      </button>
                    ))}
                    {validationReport.warnings.map((issue) => (
                      <button
                        key={issue.id}
                        type="button"
                        className="uqb-validation-issue is-warning"
                        onClick={() => {
                          if (issue.questionId) {
                            jumpToQuestionById(issue.questionId);
                          } else {
                            setCanvasView('config');
                          }
                        }}
                      >
                        <AlertTriangle size={15} aria-hidden="true" />
                        <span>{issue.message}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            </aside>
          )}

          {sidebarTab === 'history' && (
            <VersionHistoryPanel
              quizId={editQuizId || activeDraftId}
              revisions={revisions}
              loading={loadingRevisions}
              restoringId={restoringRevisionId}
              isLocked={isQuestionsLocked}
              onRefresh={() => {
                const targetId = editQuizId || activeDraftId;
                if (targetId) void loadRevisions(targetId);
              }}
              onRestore={(revId) => {
                void handleRestoreRevision(revId);
              }}
              onSaveDraftNow={() => {
                void handleSave(true);
              }}
              onClose={() => setSidebarTab('questions')}
            />
          )}
        </div>
      </WorkspaceSidebarSection>

      {/* Main Focused Workspace */}
      <div className={`builder-workspace${activeMedia ? ' has-media-inspector' : ''}`}>
        <div className="canvas-container" ref={canvasRef} role="region" aria-label="Quiz workspace canvas" tabIndex={0}>
          {syncConflict && (
            <div className="uqb-conflict-banner" role="alert">
              <div className="uqb-conflict-text">
                <AlertTriangle size={17} aria-hidden="true" />
                <div>
                  <strong>Save Conflict Detected</strong>
                  <p>{syncConflict.message}</p>
                </div>
              </div>
              <div className="uqb-conflict-actions">
                <button
                  type="button"
                  className="uqb-chip-btn"
                  onClick={() => {
                    void reloadFromServer();
                  }}
                >
                  Reload Server Version
                </button>
                <button
                  type="button"
                  className="uqb-primary-btn"
                  onClick={() => {
                    void handleSave(true, { forceOverwrite: true });
                  }}
                >
                  Overwrite with Mine
                </button>
              </div>
            </div>
          )}

          {isQuestionsLocked && (
            <div className="uqb-bulk-bar" role="status">
              <div className="uqb-bulk-summary">
                <Lock size={15} aria-hidden="true" />
                <span>
                  This assessment already has <strong>{attemptCount}</strong> participant attempt
                  {attemptCount === 1 ? '' : 's'}. Questions are locked to protect historical results.
                </span>
              </div>
              <button type="button" className="uqb-chip-btn is-active" onClick={handleDuplicateEditableCopy}>
                Duplicate as Editable Draft
              </button>
            </div>
          )}

          {canvasView === 'config' ? (
            <BuilderSettingsView
              mode={builderMode}
              isLocked={isQuestionsLocked}
              hasAttempts={attemptCount > 0}
              title={title}
              description={description}
              category={category}
              difficulty={difficulty}
              visibility={visibility}
              coverImage={coverImage}
              customCoverUrl={customCoverUrl}
              coverUploading={coverUploading}
              tags={tags}
              timerMode={timerMode}
              timeLimit={timeLimit}
              instantFeedback={instantFeedback}
              allowReview={allowReview}
              showExplanation={showExplanation}
              shuffleQuestions={shuffleQuestions}
              shuffleOptions={shuffleOptions}
              challengeDuration={challengeDuration}
              challengeDeadline={challengeDeadline}
              challengeAccessType={challengeAccessType}
              challengeInviteAccessType={challengeInviteAccessType}
              categories={CATEGORIES}
              difficulties={DIFFICULTIES}
              onChangeTitle={setTitle}
              onChangeDescription={setDescription}
              onChangeCategory={setCategory}
              onChangeDifficulty={setDifficulty}
              onChangeVisibility={setVisibility}
              onOpenCoverUpload={() => setCoverUploadOpen(true)}
              onRemoveCover={() => {
                setCoverImage('');
                setCoverStats(null);
              }}
              onChangeCustomCoverUrl={setCustomCoverUrl}
              onApplyCustomCoverUrl={() => {
                void applyCustomCoverUrl();
              }}
              onChangeTags={setTags}
              onChangeTimerMode={setTimerMode}
              onChangeTimeLimit={setTimeLimit}
              onChangeInstantFeedback={setInstantFeedback}
              onChangeAllowReview={setAllowReview}
              onChangeShowExplanation={setShowExplanation}
              onChangeShuffleQuestions={setShuffleQuestions}
              onChangeShuffleOptions={setShuffleOptions}
              onChangeChallengeDuration={setChallengeDuration}
              onChangeChallengeDeadline={setChallengeDeadline}
              onChangeChallengeAccessType={setChallengeAccessType}
              onChangeChallengeInviteAccessType={setChallengeInviteAccessType}
              onBackToQuestions={() => setCanvasView('editor')}
            />
          ) : canvasView === 'media' ? (
            <BuilderMediaLibraryPanel
              items={mediaItems}
              activeKey={mediaTarget}
              onSelectSlot={(key) => setMediaTarget(key)}
              onUpdateSlotClips={(questionId, optionId, targetRole, clips) =>
                updateItemMedia(questionId, optionId, clips, targetRole)
              }
              onJumpToQuestion={jumpToQuestionById}
              onBackToQuestions={() => setCanvasView('editor')}
            />
          ) : canvasView === 'import' ? (
            <BuilderInlineImportPanel
              isLocked={isQuestionsLocked}
              onInsertQuestions={handleInsertImportedQuestions}
              onBackToQuestions={() => setCanvasView('editor')}
            />
          ) : (
            <>
              <BulkOperationsBar
                selectedCount={selectedQuestionIds.length}
                totalCount={questions.length}
                mode={builderMode}
                isLocked={isQuestionsLocked}
                savingToBank={savingToBank}
                onSelectAll={handleSelectAllQuestions}
                onClearSelection={handleClearSelection}
                onDuplicateSelected={handleBulkDuplicate}
                onDeleteSelected={handleBulkDelete}
                onMoveSelected={handleBulkMove}
                onApplyBatchFields={handleBulkApplyFields}
                onSaveSelectedToBank={handleBulkSaveToBank}
              />

              {/* Compact Quiz Title & Summary Bar */}
              <div className="meta-card uqb-compact-meta">
                <div className="title-input-row">
                  <input
                    className="quiz-title-input"
                    placeholder="Give your quiz a compelling title..."
                    aria-label="Quiz title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value.slice(0, 70))}
                    maxLength={70}
                  />
                  <span className={`meta-char-count ${title.length >= 65 ? 'limit-danger' : ''}`}>
                    {title.length}/70
                  </span>
                </div>
                <div className="uqb-compact-meta-row">
                  <button
                    type="button"
                    className="uqb-chip-btn"
                    onClick={() => setCanvasView('config')}
                  >
                    <Layers size={13} aria-hidden="true" />
                    <span>{category} · {difficulty}</span>
                  </button>
                  <button
                    type="button"
                    className="uqb-chip-btn"
                    onClick={() => setCanvasView('config')}
                  >
                    {visibility === 'public' ? <Globe size={13} /> : <Lock size={13} />}
                    <span>{visibility === 'public' ? 'Public' : 'Private Draft'}</span>
                  </button>
                  <button
                    type="button"
                    className="uqb-chip-btn"
                    onClick={() => setCanvasView('config')}
                  >
                    {coverImage ? 'Cover Set' : 'Add Cover & Config'}
                  </button>
                  <button
                    type="button"
                    className="uqb-chip-btn"
                    onClick={() => setCanvasView('import')}
                  >
                    <Upload size={13} aria-hidden="true" />
                    <span>Import File</span>
                  </button>
                </div>
              </div>

              {/* Focused Single-Question Navigation Bar */}
              <div className="uqb-focus-nav-bar" role="navigation" aria-label="Question step navigation">
                <button
                  type="button"
                  className="uqb-chip-btn"
                  disabled={qIndex <= 0}
                  onClick={() => jumpToQuestion(qIndex - 1)}
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                  <span>Previous</span>
                </button>
                <span className="uqb-focus-counter">
                  Question {qIndex + 1} of {questions.length}
                </span>
                <button
                  type="button"
                  className="uqb-chip-btn"
                  disabled={qIndex >= questions.length - 1}
                  onClick={() => jumpToQuestion(qIndex + 1)}
                >
                  <span>Next</span>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>

              {/* Single Focused Active Question Card */}
              {q && (
                <div id={`q-card-${qIndex}`} className="question-card-shell active-question">
                  <div className="q-card-header">
                    <div className="q-header-meta">
                      <h2 className="builder-question-title" tabIndex={-1}>
                        Question {qIndex + 1}
                      </h2>
                      <p className="builder-question-meta">
                        {currentTypeObj.label} · {points} {points === 1 ? 'point' : 'points'}
                        {q.negativeMarks > 0 && ` · -${q.negativeMarks} penalty`}
                        {q.difficulty !== 'Inherit' && ` · ${q.difficulty}`}
                      </p>
                    </div>
                    <BuilderActions label={`Question ${qIndex + 1} actions`}>
                      <button
                        type="button"
                        onClick={() => {
                          const targetQ = builderQuizData.questions[qIndex];
                          if (targetQ) void handleSaveSingleToBank(targetQ);
                        }}
                      >
                        <BookmarkPlus size={15} /> Save to Question Bank
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateQuestion(qIndex)}
                        disabled={isQuestionsLocked || (isChallengeBuilder && questions.length >= 10)}
                      >
                        <Copy size={15} /> Duplicate question
                      </button>
                      <button
                        type="button"
                        className="builder-danger-action"
                        onClick={() => deleteQuestion(qIndex)}
                        disabled={isQuestionsLocked || questions.length <= 1}
                      >
                        <Trash2 size={15} /> Delete question
                      </button>
                    </BuilderActions>
                  </div>

                  {/* Quick Type & Metadata Strip inside Active Card */}
                  <div className="uqb-question-meta-strip">
                    <div className="setting-field">
                      <label htmlFor={`q-type-${q.id}`}>Question Type</label>
                      <select
                        id={`q-type-${q.id}`}
                        value={q.type}
                        disabled={isQuestionsLocked}
                        onChange={(e) => setQuestionType(qIndex, e.target.value)}
                      >
                        {QUESTION_TYPES.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {sections.length > 0 && (
                      <div className="setting-field">
                        <label htmlFor={`q-section-${q.id}`}>Section / Group</label>
                        <select
                          id={`q-section-${q.id}`}
                          value={q.sectionId || ''}
                          disabled={isQuestionsLocked}
                          onChange={(e) => updateQuestionField(qIndex, 'sectionId', e.target.value || null)}
                        >
                          <option value="">General (No section)</option>
                          {sections.map((sec) => (
                            <option key={sec.id} value={sec.id}>
                              {sec.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="setting-field">
                      <label htmlFor={`q-marks-${q.id}`}>Points</label>
                      <input
                        id={`q-marks-${q.id}`}
                        type="number"
                        min="1"
                        max="100"
                        step="0.5"
                        value={q.marks}
                        readOnly={isQuestionsLocked}
                        onChange={(e) =>
                          updateQuestionField(qIndex, 'marks', Math.max(1, parseFloat(e.target.value) || 1))
                        }
                      />
                    </div>

                    <div className="setting-field">
                      <label htmlFor={`q-diff-${q.id}`}>Difficulty</label>
                      <select
                        id={`q-diff-${q.id}`}
                        value={q.difficulty}
                        disabled={isQuestionsLocked}
                        onChange={(e) => updateQuestionField(qIndex, 'difficulty', e.target.value)}
                      >
                        <option value="Inherit">Inherit ({difficulty})</option>
                        <option value="Beginner">Beginner</option>
                        <option value="Intermediate">Intermediate</option>
                        <option value="Advanced">Advanced</option>
                      </select>
                    </div>

                    <div className="setting-field">
                      <label htmlFor={`q-topic-${q.id}`}>Topic</label>
                      <input
                        id={`q-topic-${q.id}`}
                        type="text"
                        placeholder="e.g. Algorithms"
                        value={q.category}
                        onChange={(e) => updateQuestionField(qIndex, 'category', e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Question Body */}
                  <div className="q-card-body">
                    <div className="q-content-panel">
                      {q.mediaUrl && (
                        <div className="q-media-preview-row">
                          <img src={q.mediaUrl} alt="Question Media" className="q-media-img" />
                          <button
                            type="button"
                            className="q-media-remove-btn"
                            onClick={() => updateQuestionField(qIndex, 'mediaUrl', '')}
                          >
                            <X size={14} /> Remove Image
                          </button>
                        </div>
                      )}

                      <textarea
                        className="q-prompt-textarea"
                        aria-label={`Question ${qIndex + 1} prompt text`}
                        placeholder={`Enter question ${qIndex + 1} prompt here...`}
                        value={q.text}
                        readOnly={isQuestionsLocked}
                        onChange={(e) => updateQuestionField(qIndex, 'text', e.target.value)}
                        rows={2}
                      />

                      <div className="builder-prompt-media">
                        {promptMedia?.clips.map((clip) => {
                          const Icon = { video: Video, audio: Volume2, image: ImageIcon }[clip.kind] || ImageIcon;
                          const name = { video: 'Video', audio: 'Audio', image: 'Image' }[clip.kind] || 'Media';
                          const status =
                            clip.uploadState === 'failed'
                              ? 'Needs attention'
                              : clip.uploadState === 'uploading'
                                ? 'Uploading'
                                : clip.uploadState === 'processing'
                                  ? 'Processing'
                                  : !clip.assetId
                                    ? 'Incomplete'
                                    : '';
                          return (
                            <button
                              key={`${clip.kind}-${clip.assetId || clip.label || name}`}
                              type="button"
                              className="builder-media-button builder-clip-chip"
                              aria-label={`Edit ${promptMedia.label.toLowerCase()} ${name.toLowerCase()}${status ? `, ${status}` : ''}`}
                              aria-expanded={mediaTarget === promptMedia.key}
                              aria-controls="builder-media-inspector"
                              onClick={(event) => openMedia(promptMedia, event.currentTarget)}
                            >
                              <Icon size={16} aria-hidden="true" /> {name}
                              {status && <span> · {status}</span>}
                            </button>
                          );
                        })}
                        {promptMedia && (
                          <button
                            type="button"
                            className="builder-media-button"
                            id={`media-trigger-${promptMedia.key}`}
                            aria-label={`${promptMedia.clips.length >= 3 ? 'Edit' : 'Add'} media for ${promptMedia.label}`}
                            aria-expanded={mediaTarget === promptMedia.key}
                            aria-controls="builder-media-inspector"
                            onClick={(event) => openMedia(promptMedia, event.currentTarget)}
                          >
                            <Plus size={16} aria-hidden="true" /> {promptMedia.clips.length >= 3 ? 'Edit media' : 'Add media'}
                          </button>
                        )}
                      </div>

                      {promptMedia?.clips.some((clip) => clip.assetId) && <BuilderMediaPreview item={promptMedia} />}

                      {/* Answer Choices or Short Answer */}
                      {q.type === 'short_answer' ? (
                        <div className="short-answer-box">
                          <label className="short-answer-label" htmlFor={`expected-answer-${q.id}`}>
                            Expected answer
                          </label>
                          <input
                            id={`expected-answer-${q.id}`}
                            type="text"
                            className="short-answer-input"
                            placeholder="Enter the expected text (case insensitive)"
                            value={q.shortAnswer}
                            maxLength={1000}
                            readOnly={isQuestionsLocked}
                            onChange={(e) => updateQuestionField(qIndex, 'shortAnswer', e.target.value)}
                          />
                        </div>
                      ) : (
                        <div className="options-stack">
                          <div className="uqb-answers-header-row">
                            <h3 className="builder-answers-heading">Answer choices</h3>
                            {q.type !== 'true_false' && !isQuestionsLocked && (
                              <OptionFill
                                question={q}
                                onFill={(entries, byPosition) => {
                                  setQuestions((previous) =>
                                    previous.map((question) =>
                                      question.id === q.id ? fillBuilderOptions(question, entries, byPosition) : question
                                    )
                                  );
                                }}
                              />
                            )}
                          </div>

                          {q.options.map((option, optionIndex) => {
                            const letter = String.fromCharCode(65 + optionIndex);
                            const item = optionMedia[optionIndex];
                            const isCorrect =
                              q.type === 'checkboxes'
                                ? q.correctIndexes.includes(optionIndex)
                                : q.correctIndex === optionIndex;
                            const hasMedia = item?.clips.some((clip) => clip.assetId);
                            const mediaPending = item?.clips.some((clip) => clip.uploadState || !clip.assetId);
                            const MediaIcon = item?.clips.some((clip) => clip.kind === 'video')
                              ? Video
                              : item?.clips.some((clip) => clip.kind === 'image')
                                ? ImageIcon
                                : hasMedia
                                  ? Volume2
                                  : Video;

                            return (
                              <div key={item?.optionId || optionIndex} className="builder-option">
                                <div className={`option-item-row${isCorrect ? ' is-correct' : ''}`}>
                                  <button
                                    type="button"
                                    className={`option-check-btn ${q.type === 'checkboxes' ? 'is-checkbox' : 'is-radio'}${isCorrect ? ' checked' : ''}`}
                                    disabled={isQuestionsLocked}
                                    onClick={() => toggleOptionCorrect(qIndex, optionIndex)}
                                    aria-pressed={isCorrect}
                                    aria-label={`Mark option ${letter} as correct`}
                                  >
                                    {isCorrect && <Check size={14} strokeWidth={3} aria-hidden="true" />}
                                  </button>
                                  <span className="option-letter-badge" aria-hidden="true">
                                    {letter}
                                  </span>
                                  {q.type === 'true_false' ? (
                                    <span className="option-text-input">{option}</span>
                                  ) : (
                                    <input
                                      type="text"
                                      className="option-text-input"
                                      aria-label={`Question ${qIndex + 1}, option ${letter} text`}
                                      placeholder={`Option ${letter} text...`}
                                      value={option}
                                      readOnly={isQuestionsLocked}
                                      onChange={(event) => updateOptionText(qIndex, optionIndex, event.target.value)}
                                    />
                                  )}
                                  {isCorrect && <span className="builder-correct-badge">Correct</span>}
                                  {item && (
                                    <button
                                      type="button"
                                      className={`builder-media-button builder-option-media${hasMedia ? ' has-attachment' : ''}`}
                                      id={`media-trigger-${item.key}`}
                                      aria-label={`Media for ${item.label}${mediaPending ? ', needs attention' : ''}`}
                                      aria-expanded={mediaTarget === item.key}
                                      aria-controls="builder-media-inspector"
                                      onClick={(event) => openMedia(item, event.currentTarget)}
                                    >
                                      <MediaIcon size={16} aria-hidden="true" /> <span>Media</span>
                                      {mediaPending && <span className="builder-media-dot" aria-hidden="true" />}
                                    </button>
                                  )}
                                  {!isQuestionsLocked && item && (
                                    <BuilderActions label={`Option ${letter} actions for Question ${qIndex + 1}`}>
                                      <button
                                        type="button"
                                        disabled={optionIndex === 0}
                                        onClick={() => moveOption(q.id, item.optionId, -1)}
                                      >
                                        <MoveUp size={15} /> Move up
                                      </button>
                                      <button
                                        type="button"
                                        disabled={optionIndex === q.options.length - 1}
                                        onClick={() => moveOption(q.id, item.optionId, 1)}
                                      >
                                        <MoveDown size={15} /> Move down
                                      </button>
                                      {q.type !== 'true_false' && (
                                        <button
                                          type="button"
                                          className="builder-danger-action"
                                          disabled={q.options.length <= 2}
                                          onClick={() => removeOptionFromQuestion(qIndex, optionIndex)}
                                        >
                                          <Trash2 size={15} /> Remove option
                                        </button>
                                      )}
                                    </BuilderActions>
                                  )}
                                </div>
                                {hasMedia && item && <BuilderMediaPreview item={item} />}
                              </div>
                            );
                          })}

                          {q.type !== 'true_false' && !isQuestionsLocked && (
                            <button type="button" className="add-option-btn" onClick={() => addOptionToQuestion(qIndex)}>
                              <Plus size={16} /> Add option
                            </button>
                          )}
                        </div>
                      )}

                      {/* Inline Explanation & Independent Explanation Media */}
                      <div className="uqb-explanation-block">
                        <div className="uqb-explanation-header">
                          <label htmlFor={`q-explanation-${q.id}`}>
                            Explanation &amp; Solution Steps (Optional)
                          </label>
                          {explanationMediaItem && (
                            <button
                              type="button"
                              className="builder-media-button"
                              id={`media-trigger-${explanationMediaItem.key}`}
                              aria-label={`${explanationMediaItem.clips.length > 0 ? 'Edit' : 'Add'} explanation media for Question ${qIndex + 1}`}
                              aria-expanded={mediaTarget === explanationMediaItem.key}
                              aria-controls="builder-media-inspector"
                              onClick={(event) => openMedia(explanationMediaItem, event.currentTarget)}
                            >
                              <Plus size={15} aria-hidden="true" />{' '}
                              {explanationMediaItem.clips.length > 0 ? 'Edit explanation media' : 'Add explanation media'}
                            </button>
                          )}
                        </div>
                        <textarea
                          id={`q-explanation-${q.id}`}
                          className="q-prompt-textarea"
                          rows={2}
                          placeholder="Explain the solution or add derivation notes shown after submission..."
                          value={q.explanation}
                          onChange={(e) => updateQuestionField(qIndex, 'explanation', e.target.value)}
                        />
                        {explanationMediaItem?.clips.some((clip) => clip.assetId) && (
                          <BuilderMediaPreview item={explanationMediaItem} />
                        )}
                      </div>

                      {/* Optional Question Tags & Extra Controls */}
                      <div className="uqb-extra-meta-row">
                        <div className="setting-field">
                          <label htmlFor={`q-neg-${q.id}`}>Negative Marks</label>
                          <input
                            id={`q-neg-${q.id}`}
                            type="number"
                            min="0"
                            max="50"
                            step="0.25"
                            value={q.negativeMarks}
                            readOnly={isQuestionsLocked}
                            onChange={(e) =>
                              updateQuestionField(qIndex, 'negativeMarks', Math.max(0, parseFloat(e.target.value) || 0))
                            }
                          />
                        </div>

                        <div className="setting-field">
                          <label htmlFor={`q-tags-${q.id}`}>Question Tags (comma separated)</label>
                          <input
                            id={`q-tags-${q.id}`}
                            type="text"
                            placeholder="e.g. exam, formulas"
                            value={Array.isArray(q.tags) ? q.tags.join(', ') : ''}
                            onCompositionEnd={onCompositionEnd}
                            onKeyDown={(e) => {
                              if (isImeConfirmation(e)) return;
                            }}
                            onChange={(e) =>
                              updateQuestionField(
                                qIndex,
                                'tags',
                                e.target.value
                                  .split(',')
                                  .map((t) => t.trim())
                                  .filter(Boolean)
                              )
                            }
                          />
                        </div>

                        <div className="setting-field">
                          <label htmlFor={`q-img-url-${q.id}`}>Diagram URL (Optional)</label>
                          <div className="media-url-input-group">
                            <input
                              id={`q-img-url-${q.id}`}
                              type="url"
                              placeholder="https://example.com/diagram.png"
                              value={q.mediaUrl}
                              onChange={(e) => updateQuestionField(qIndex, 'mediaUrl', e.target.value)}
                              onBlur={(e) => {
                                void validateRemoteImageUrl(e.target.value);
                              }}
                            />
                            {q.mediaUrl && (
                              <a
                                className="media-preview-pill"
                                href={q.mediaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <ExternalLink size={13} /> View
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Bottom Quick Add Bar */}
              <div className="bottom-add-bar">
                <button
                  type="button"
                  className="add-main-btn"
                  onClick={() => addQuestion('multiple_choice')}
                  disabled={isQuestionsLocked || (isChallengeBuilder && questions.length >= 10)}
                >
                  <Plus size={18} />
                  <span>Add Question</span>
                  <span className="btn-shortcut-hint">Ctrl + Enter</span>
                </button>
                <div className="quick-type-presets">
                  <span className="preset-label">Quick Add:</span>
                  <button
                    type="button"
                    className="preset-btn"
                    onClick={() => addQuestion('checkboxes')}
                    disabled={isQuestionsLocked || (isChallengeBuilder && questions.length >= 10)}
                  >
                    + Multi-Select
                  </button>
                  <button
                    type="button"
                    className="preset-btn"
                    onClick={() => addQuestion('true_false')}
                    disabled={isQuestionsLocked || (isChallengeBuilder && questions.length >= 10)}
                  >
                    + True/False
                  </button>
                  <button
                    type="button"
                    className="preset-btn"
                    onClick={() => addQuestion('short_answer')}
                    disabled={isQuestionsLocked || (isChallengeBuilder && questions.length >= 10)}
                  >
                    + Short Answer
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Contextual Slide-In Media Inspector */}
        <aside
          id="builder-media-inspector"
          className="builder-media-inspector"
          hidden={!activeMedia || canvasView === 'media'}
          aria-labelledby="builder-media-title"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              closeMedia();
            }
          }}
        >
          <div className="builder-media-header">
            <div>
              <h2 id="builder-media-title" ref={mediaHeadingRef} tabIndex={-1}>
                {activeMedia?.title || 'Media'}
              </h2>
              {activeMedia && <p>{activeMedia.label}</p>}
            </div>
            <button
              type="button"
              className="builder-media-button builder-media-close"
              aria-label="Close media panel"
              onClick={closeMedia}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          <div ref={mediaBodyRef} className="builder-media-scroll">
            {mediaItems
              .filter((item) => openedMedia.has(item.key) || item.clips.some((clip) => clip.pendingAssetId))
              .map((item) => (
                <MediaEditor
                  key={item.key}
                  active={item.key === activeMedia?.key}
                  clips={item.clips}
                  contextLabel={item.label}
                  text={item.text}
                  onChange={(clips) => updateItemMedia(item.questionId, item.optionId, clips, item.targetRole)}
                />
              ))}
          </div>
          <div className="builder-media-footer">
            <p role="status">
              {activeMedia?.clips.length ? (
                firstMediaIssue(activeMedia.clips, activeMedia.text) ? (
                  <>
                    <AlertCircle size={17} aria-hidden="true" /> Needs review
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={17} aria-hidden="true" /> Reviewed
                  </>
                )
              ) : (
                'No attachments'
              )}
            </p>
            <button type="button" className="builder-media-done" onClick={closeMedia}>
              Done
            </button>
          </div>
        </aside>
      </div>

      <ParticipantPreviewModal
        isOpen={showPreviewModal}
        quizData={builderQuizData}
        mode={builderMode}
        quizId={editQuizId || activeDraftId}
        initialQuestionId={questions[qIndex]?.id ?? null}
        onClose={() => setShowPreviewModal(false)}
      />
    </div>
  );
}
