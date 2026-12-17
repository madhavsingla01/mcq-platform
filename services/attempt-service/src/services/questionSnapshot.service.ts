import Attempt from '../models/Attempt.model.js';
import Question from '../models/Question.model.js';
import type { HydratedDocument, Types } from 'mongoose';
import type { AttemptFields } from '../models/Attempt.model.js';
import type { QuestionFields, QuestionRecord } from '../models/Question.model.js';
import { randomInt } from 'node:crypto';

type QuestionDocument = HydratedDocument<QuestionFields>;
type SnapshotOwner = Pick<HydratedDocument<AttemptFields>, '_id' | 'questionSnapshot'>;
type QuizId = Types.ObjectId | string;
interface ShuffleSettings {
  shuffleOptions?: boolean;
  shuffleQuestions?: boolean;
}

function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    const current = copy[index];
    const chosen = copy[other];
    if (current === undefined || chosen === undefined) continue;
    copy[index] = chosen;
    copy[other] = current;
  }
  return copy;
}

export function createQuestionSnapshot(questions: readonly (QuestionRecord | QuestionDocument)[], settings: ShuffleSettings = {}) {
  const snapshot = questions.map(question => 'toObject' in question ? question.toObject<QuestionRecord>() : { ...question });
  if (settings.shuffleOptions) {
    for (const question of snapshot) {
      if (['multiple_choice', 'checkboxes', 'dropdown'].includes(question.questionType) && question.options && question.options.length > 1) {
        question.options = shuffled(question.options);
      }
    }
  }
  return settings.shuffleQuestions ? shuffled(snapshot) : snapshot;
}

export function questionsForAttempt(quizId: QuizId): Promise<QuestionDocument[]>;
export function questionsForAttempt(quizId: QuizId, attempt: SnapshotOwner | null): Promise<unknown[]>;
export async function questionsForAttempt(quizId: QuizId, attempt: SnapshotOwner | null = null) {
  if (attempt) {
    if (attempt.questionSnapshot?.length) return attempt.questionSnapshot;
    const stored = await Attempt.findById(attempt._id).select('+questionSnapshot').lean();
    if (stored?.questionSnapshot?.length) return stored.questionSnapshot;
  }
  const questions = await Question.find({ quizId }).select('-metadata -createdAt -updatedAt -__v').sort({ orderIndex: 1, questionNumber: 1 });
  if (!attempt) return questions;
  const snapshot = createQuestionSnapshot(questions);
  // Legacy attempts can only freeze the current version at their first use.
  const result = await Attempt.updateOne({ _id: attempt._id, questionSnapshot: { $exists: false } }, { $set: { questionSnapshot: snapshot } });
  if (result.modifiedCount) return snapshot;
  return (await Attempt.findById(attempt._id).select('+questionSnapshot').lean())?.questionSnapshot || snapshot;
}
