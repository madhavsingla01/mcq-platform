import type { Types } from 'mongoose';
import type { Challenge } from '../domain/entities/Challenge.js';
import type { RankingService } from '../domain/services/RankingService.js';

export type RecordId = string | Types.ObjectId;
type Timestamp = Date | string | number;
type TimerMode = 'none' | 'soft' | 'strict';
type ChallengeFields = Required<ConstructorParameters<typeof Challenge>[0]>;
type RankingAttempt = NonNullable<Parameters<typeof RankingService.calculateRankings>[0]>[number];

interface RecordIdentity {
  _id?: RecordId;
  id?: RecordId;
}

export function recordId(record: RecordIdentity): RecordId {
  const id = record._id || record.id;
  if (!id) throw new Error('Repository record is missing its identifier');
  return id;
}

export function uploaderId(uploader: QuizRecord['uploader']) {
  return uploader && typeof uploader === 'object' && '_id' in uploader ? uploader._id : uploader;
}

export interface QuestionInput extends Record<string, unknown> {
  questionNumber?: number;
}

interface QuestionRecord extends QuestionInput, RecordIdentity {
  marks?: number;
  correctOption?: string | number | null;
  correctOptionIndex?: string | number | null;
}

export interface QuizRecord extends RecordIdentity, Record<string, unknown> {
  title?: string;
  description?: string;
  uploader?: RecordId | { _id: RecordId } | null;
  isChallenge?: boolean;
  isPublic?: boolean;
  visibility?: 'public' | 'private' | 'unlisted';
  durationMinutes?: ChallengeFields['durationMinutes'];
  deadlineAt?: ChallengeFields['deadlineAt'];
  challengeStatus?: ChallengeFields['challengeStatus'];
  accessType?: ChallengeFields['accessType'];
  inviteAccessType?: ChallengeFields['inviteAccessType'];
  settings?: (Record<string, unknown> & {
    timeLimit?: number | string;
    timerMode?: string;
    instantFeedback?: boolean;
  }) | null;
  tags?: string[];
  questionCount?: number;
  totalMarks?: number;
  questions?: QuestionInput[];
}

export interface ClientAnswer {
  questionId?: RecordId;
  selectedAnswer?: string | number | null | undefined;
  timeTakenMs?: number;
}

interface AttemptAnswer extends ClientAnswer {
  questionId: RecordId;
  isCorrect?: boolean;
  isLocked?: boolean;
  marksAwarded?: number;
  answeredAt?: Timestamp | null;
  orderIndex?: number;
}

interface AttemptRecord extends RecordIdentity {
  quizId: RecordId;
  userId?: RecordId | null;
  sessionId?: string | null;
  status: 'in_progress' | 'completed' | 'abandoned';
  syncStatus?: 'synced';
  answers?: AttemptAnswer[];
  totalQuestions?: number;
  totalMarks?: number;
  score?: number;
  percentage?: number;
  correctCount?: number;
  wrongCount?: number;
  unansweredCount?: number;
  startedAt?: Timestamp;
  deadlineAt?: Timestamp | null;
  completed?: boolean;
  completedAt?: Date;
  abandonedAt?: Date;
  totalTime?: number;
  totalTimeMs?: number;
  allowedDurationMs?: number;
  lastServerSyncAt?: Date;
  isPractice?: boolean;
  isQuickMode?: boolean;
  instantFeedback?: boolean;
  timerMode?: TimerMode;
  progress?: {
    currentQuestionId: RecordId | null;
    answeredCount: number;
    markedForReviewCount: number;
    totalQuestions: number;
    percentage: number;
    updatedAt: Date;
  };
  suspiciousActivity?: {
    flags?: Array<{ code: string; message: string; createdAt: Date }>;
  };
}

interface AttemptScope {
  quizId: RecordId;
  userId: RecordId | null;
  sessionId: string | null;
}

interface AttemptQuery {
  quizId: RecordId;
  isPractice?: { $ne: boolean };
}

interface QuestionWrite extends QuestionInput {
  quizId: RecordId;
  questionNumber: number;
  orderIndex: number;
}

interface QuizRepository {
  findById(id: RecordId): Promise<QuizRecord | null>;
  save(record: QuizRecord): Promise<QuizRecord>;
  update(id: RecordId, record: QuizRecord): Promise<QuizRecord>;
  delete(id: RecordId): Promise<unknown>;
}

interface AttemptRepository {
  findById(id: RecordId): Promise<AttemptRecord | null>;
  findPriorAttempt(scope: AttemptScope): Promise<RecordIdentity | null>;
  findActiveAttempt(scope: AttemptScope): Promise<AttemptRecord | null>;
  findCompletedByQuizId(id: RecordId, options: { limit: number }): Promise<RankingAttempt[]>;
  countAttempts(query: AttemptQuery): Promise<number>;
  deleteMany(query: AttemptQuery): Promise<unknown>;
  save(record: AttemptRecord): Promise<AttemptRecord>;
}

interface QuestionRepository {
  findByQuizId(id: RecordId): Promise<QuestionRecord[]>;
  saveMany(records: QuestionWrite[]): Promise<unknown>;
  deleteByQuizId(id: RecordId): Promise<unknown>;
}

export interface UseCaseRepositories {
  quizRepository: QuizRepository;
  attemptRepository: AttemptRepository;
  questionRepository: QuestionRepository;
}
