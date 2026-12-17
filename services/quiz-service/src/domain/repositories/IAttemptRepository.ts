import type { QuizId } from './IQuizRepository.js';
import type { RankedAttempt } from '../services/RankingService.js';

export type AttemptFilter = Record<string, unknown>;

export interface IAttemptRepository {
  countAttempts(filter?: AttemptFilter): Promise<number>;
  deleteMany(filter?: AttemptFilter): Promise<unknown>;
  findCompletedByQuizId(quizId: QuizId, options?: { limit?: number }): Promise<RankedAttempt[]>;
}
