export interface BuilderMediaClip {
  id?: string;
  mediaId?: string;
  kind?: string;
  type?: string;
  mimeType?: string;
  fileName?: string;
  url?: string;
  src?: string;
  alt?: string;
  altText?: string;
  caption?: string;
  transcript?: string;
  description?: string;
  isDecorative?: boolean;
  decorative?: boolean;
  uploadState?: string;
  status?: string;
  error?: string;
  durationSec?: number;
  [key: string]: unknown;
}

export type BuilderMode = 'quiz' | 'challenge';
export type BuilderOrigin = 'create' | 'draft' | 'edit';

export type BuilderQuestionType =
  | 'multiple_choice'
  | 'checkboxes'
  | 'dropdown'
  | 'true_false'
  | 'short_answer';

export type BuilderDifficulty = 'Beginner' | 'Intermediate' | 'Advanced' | 'All Levels';
export type BuilderVisibility = 'public' | 'private';
export type BuilderTimerMode = 'none' | 'soft' | 'strict';
export type ChallengeAccessType = 'public' | 'invite_only';
export type ChallengeInviteAccessType = 'invitation' | 'approval';

export interface BuilderSection {
  id: string;
  title: string;
  description: string;
  orderIndex: number;
}

export interface BuilderOption {
  id: string;
  label?: string;
  text: string;
  isCorrect: boolean;
  accessibilityMedia?: BuilderMediaClip[];
}

export interface BuilderQuestion {
  id: string;
  type: BuilderQuestionType;
  question: string;
  options: BuilderOption[];
  correctAnswerText: string;
  explanation: string;
  explanationMedia?: BuilderMediaClip[];
  marks: number;
  negativeMarks: number;
  difficulty: BuilderDifficulty;
  category: string;
  sectionId?: string | null;
  tags?: string[];
  accessibilityMedia: BuilderMediaClip[];
  sourceBankQuestionId?: string | null;
}

export interface BuilderSettings {
  timerMode: BuilderTimerMode;
  timeLimit: number;
  instantFeedback: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showExplanation: boolean;
  allowReview: boolean;
}

export interface BuilderChallengeConfig {
  durationMinutes: number;
  deadlineAt: string;
  accessType: ChallengeAccessType;
  inviteAccessType: ChallengeInviteAccessType;
}

export interface BuilderQuizData {
  title: string;
  description: string;
  category: string;
  difficulty: BuilderDifficulty;
  visibility: BuilderVisibility;
  coverUrl: string;
  tags: string[];
  version?: number;
  sections?: BuilderSection[];
  settings: BuilderSettings;
  challenge: BuilderChallengeConfig;
  questions: BuilderQuestion[];
}

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  id: string;
  scope: 'quiz' | 'question' | 'media';
  severity: ValidationSeverity;
  questionId?: string;
  questionIndex?: number;
  field?: string;
  message: string;
}

export interface BuilderValidationReport {
  canPublish: boolean;
  readinessScore: number;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  issuesByQuestionId: Record<string, ValidationIssue[]>;
}

export type RevisionSource = 'autosave' | 'manual_draft' | 'publish' | 'edit' | 'restore';

export interface BuilderRevisionSummary {
  _id: string;
  quizId: string;
  revision: number;
  source: RevisionSource;
  summary: string;
  questionCount: number;
  totalMarks: number;
  createdAt: string;
}

export interface BuilderSyncStatus {
  state: 'idle' | 'saving' | 'saved' | 'offline' | 'conflict' | 'error';
  lastSavedAt: number | null;
  lastError: string | null;
  serverVersion?: number | null;
}

export interface BuilderHistoryState {
  past: BuilderQuizData[];
  present: BuilderQuizData;
  future: BuilderQuizData[];
  activeQuestionId: string | null;
  selectedQuestionIds: string[];
  isDirty: boolean;
  revisionCounter: number;
  lastCoalesceKey: string | null;
}

export const QUESTION_OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;
export const CHALLENGE_MAX_QUESTIONS = 10;
export const MAX_UNDO_HISTORY = 50;
