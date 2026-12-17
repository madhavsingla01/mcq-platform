import type { Types } from 'mongoose';
import type { QuestionFields } from './IQuestionRepository.js';

export type QuizId = string | Types.ObjectId;
export type IdentifiedQuiz = { _id: QuizId; id?: QuizId } | { _id?: QuizId; id: QuizId };

export type QuizSnapshot = IdentifiedQuiz & {
  title: string;
  uploader?: QuizId | null;
  version?: number;
  isChallenge?: boolean;
  durationMinutes?: number | null;
  deadlineAt?: Date | string | null;
  challengeStatus?: string | null;
  metadata?: unknown;
  toObject?: () => unknown;
};

export interface QuizEdit extends Record<string, unknown> {
  expectedVersion?: string | number | null;
  questions?: QuestionFields[];
  visibility?: string;
  settings?: Record<string, unknown> | null;
  durationMinutes?: number | null;
  deadlineAt?: Date | string | null;
  accessType?: string;
  inviteAccessType?: string | null;
}

export interface IQuizRepository<Quiz extends QuizSnapshot = QuizSnapshot> {
  findById(id: QuizId): Promise<Quiz | null>;
  fenceForAuthoring(id: QuizId): Promise<void>;
  save(quiz: Record<string, unknown>): Promise<Quiz | null>;
  update(id: QuizId, changes: Record<string, unknown>): Promise<Quiz | null>;
  validateUpdate(quiz: QuizSnapshot, changes: Record<string, unknown>): Promise<void>;
  delete(id: QuizId): Promise<unknown>;
}
