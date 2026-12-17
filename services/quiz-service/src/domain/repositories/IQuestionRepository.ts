import type { QuizId } from './IQuizRepository.js';

export interface QuestionFields extends Record<string, unknown> {
  questionNumber?: number;
}

export interface QuizQuestionFields extends QuestionFields {
  quizId: QuizId;
  questionNumber: number;
  orderIndex: number;
}

export interface IQuestionRepository {
  saveMany(questions: QuizQuestionFields[]): Promise<unknown>;
  validateMany(questions: QuizQuestionFields[]): Promise<void>;
  deleteByQuizId(quizId: QuizId): Promise<unknown>;
}
