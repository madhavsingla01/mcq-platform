import Quiz from '../../models/Quiz.model.js';
import Question from '../../models/Question.model.js';
import { AppError } from '../../middleware/error.middleware.js';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reuse persistence validators before destructive replacement, including on standalone MongoDB. */
export async function validateQuizEdit(snapshot: unknown, changes: unknown): Promise<void> {
  if (!record(snapshot) || !record(changes)) throw new AppError('Invalid quiz edit', 400);
  const prospective = Quiz.hydrate(snapshot);
  prospective.set(changes);
  await prospective.validate();
}

export async function validateQuestionReplacement(questions: readonly unknown[]): Promise<void> {
  for (const fields of questions) {
    if (!record(fields)) throw new AppError('Invalid replacement question', 400);
    await new Question(fields).validate();
  }
}
