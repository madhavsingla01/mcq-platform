import mongoose, { Types, type mongo } from 'mongoose';
import Question from '../../models/Question.model.js';
import Quiz from '../../models/Quiz.model.js';
import { AppError } from '../../middleware/error.middleware.js';
import { readStudioDateRange } from './studioDateRange.js';
import { observationWindow, observedActivity, type QuestionActivity } from './retentionActivity.js';

const maxQuestions = 10_000;
const objectId = /^[a-f\d]{24}$/i;
type GradedActivity = QuestionActivity & {
  hasAnswer?: boolean;
  isCorrect?: boolean;
};
type StoredAttempt = {
  quizId: Types.ObjectId;
  userId?: Types.ObjectId | null;
  challengeAttempt?: boolean;
  analyticsStartDevice?: string;
  analyticsFollowerStatus?: string;
  analyticsSource?: string;
  startedAt: Date;
  completedAt?: Date;
  abandonedAt?: Date;
  status?: string;
  completed?: boolean;
  totalQuestions?: number;
  answers?: GradedActivity[];
  questionSnapshot?: { _id?: Types.ObjectId; questionNumber?: number; questionText?: string }[];
};
type RetentionQuery = {
  from?: unknown;
  to?: unknown;
  audience?: unknown;
  device?: unknown;
  follower?: unknown;
  source?: unknown;
};
const devices = ['desktop', 'phone', 'tablet'];
const followers = ['follower', 'non-follower', 'guest', 'creator'];
const sources = ['explore', 'search'];

function selectedSegment(value: unknown, categories: string[]) {
  if (value === undefined || value === 'all') return undefined;
  if (typeof value !== 'string' || !categories.includes(value)) {
    throw new AppError('Choose a valid retention filter', 400);
  }
  return value;
}
type QuestionTotals = {
  question: number;
  eligible: number;
  recordedEligible: number;
  reached: number;
  answered: number;
  lastReachedUnsubmitted: number;
  lastReachedAbandoned: number;
};
type GradedQuestion = { questionNumber: number | null; prompt: string; graded: number; correct: number };

function labelGradedQuestion(grade: GradedQuestion, question?: { questionNumber?: unknown; questionText?: unknown }) {
  const number = question?.questionNumber;
  if (grade.questionNumber === null && typeof number === 'number' && Number.isSafeInteger(number) && number > 0) {
    grade.questionNumber = number;
  }
  if (!grade.prompt && typeof question?.questionText === 'string') {
    grade.prompt = question.questionText.trim().slice(0, 180);
  }
}

export async function readQuizRetention(quizId: string, creatorId: string, query: RetentionQuery) {
  const { start: firstDay, cutoff } = readStudioDateRange(query.from, query.to, Date.now());
  const audience = selectedSegment(query.audience, ['signed-in', 'guest', 'unknown']);
  const device = selectedSegment(query.device, [...devices, 'unknown']);
  const follower = selectedSegment(query.follower, [...followers, 'unknown']);
  const source = selectedSegment(query.source, [...sources, 'unattributed']);
  const quiz = await Quiz.exists({
    _id: quizId, uploader: creatorId, isChallenge: { $ne: true },
    'metadata.savedAsDraft': { $ne: true }, contentKind: { $in: ['quiz', null] },
  }).maxTimeMS(1500);
  if (!quiz) throw new AppError('Quiz retention report not found', 404);

  const db = mongoose.connection.db;
  if (!db) throw new AppError('Attempt storage is unavailable', 503);
  const match: mongo.Filter<StoredAttempt> = {
    quizId: new Types.ObjectId(quizId),
    startedAt: { $gte: new Date(firstDay), $lt: new Date(cutoff) },
    challengeAttempt: { $ne: true },
  };
  if (audience === 'signed-in') match.userId = { $type: 'objectId' };
  else if (audience === 'guest') match.userId = { $type: 'null' };
  else if (audience === 'unknown') match.$nor = [{ userId: { $type: 'objectId' } }, { userId: { $type: 'null' } }];
  if (device) match.analyticsStartDevice = device === 'unknown' ? { $nin: devices } : device;
  if (follower) match.analyticsFollowerStatus = follower === 'unknown' ? { $nin: followers } : follower;
  if (source) match.analyticsSource = source === 'unattributed' ? { $nin: sources } : source;

  const cursor = db.collection<StoredAttempt>('attempts').aggregate<StoredAttempt>([
    { $match: match },
    { $project: {
      _id: 0, startedAt: 1, completedAt: 1, abandonedAt: 1, status: 1, completed: 1, totalQuestions: 1,
      'questionSnapshot._id': 1, 'questionSnapshot.questionNumber': 1, 'questionSnapshot.questionText': 1,
      answers: { $map: {
        input: { $cond: [{ $isArray: '$answers' }, '$answers', []] }, as: 'answer',
        in: {
          questionId: '$$answer.questionId', firstVisitedAt: '$$answer.firstVisitedAt',
          lastVisitedAt: '$$answer.lastVisitedAt', visitedAt: '$$answer.visitedAt', answeredAt: '$$answer.answeredAt',
          submittedAt: '$$answer.submittedAt', visitTimestamps: '$$answer.visitTimestamps',
          submissionTimestamps: '$$answer.submissionTimestamps',
          isCorrect: '$$answer.isCorrect',
          // Derive presence in MongoDB so the report never reads the learner's answer text.
          hasAnswer: { $and: [
            { $ne: ['$$answer.isSkipped', true] },
            { $or: [
              { $eq: [{ $type: '$$answer.selectedOptionId' }, 'objectId'] },
              { $cond: [
                { $eq: [{ $type: '$$answer.selectedAnswer' }, 'string'] },
                { $ne: [{ $trim: { input: '$$answer.selectedAnswer' } }, ''] },
                { $and: [
                  { $eq: [{ $type: '$$answer.selectedAnswer' }, 'missing'] },
                  { $eq: ['$$answer.isSkipped', false] },
                ] },
              ] },
            ] },
          ] },
        },
      } },
    } },
  ], { batchSize: 75, maxTimeMS: 3200 });

  const totals: QuestionTotals[] = [];
  const gradedQuestions = new Map<string, GradedQuestion>();
  let attempts = 0, submitted = 0, explicitlyAbandoned = 0, withoutProgress = 0;
  const deadline = performance.now() + 3500;
  try {
    for await (const attempt of cursor) {
      if (performance.now() > deadline) throw new AppError('Quiz retention report is temporarily unavailable', 503);
      const { start, end, finished, abandoned } = observationWindow(attempt, cutoff);
      attempts += 1;
      if (finished) submitted += 1;
      if (abandoned) explicitlyAbandoned += 1;
      const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
      const snapshot = Array.isArray(attempt.questionSnapshot) ? attempt.questionSnapshot : [];
      const storedCount = attempt.totalQuestions ?? 0;
      const questionCount = Math.min(maxQuestions, snapshot.length ||
        (Number.isSafeInteger(storedCount) && storedCount > 0 ? storedCount : answers.length));
      for (let index = 0; index < questionCount; index += 1) {
        const row = totals[index] ?? {
          question: index + 1, eligible: 0, recordedEligible: 0, reached: 0, answered: 0,
          lastReachedUnsubmitted: 0, lastReachedAbandoned: 0,
        };
        row.eligible += 1;
        totals[index] = row;
      }

      const positions = new Map<string, number>();
      for (const [index, question] of snapshot.entries()) {
        if (question?._id) positions.set(String(question._id), index);
      }
      const activity = new Map<number, { touched: number; answered: boolean }>();
      const gradedOnAttempt = new Set<string>();
      for (const [index, answer] of answers.entries()) {
        if (!answer) continue;
        const questionId = answer.questionId ? String(answer.questionId) : '';
        const position = positions.size ? positions.get(questionId) : index;
        if (finished && objectId.test(questionId) && (!positions.size || position !== undefined) &&
            answer.hasAnswer === true && typeof answer.isCorrect === 'boolean' && !gradedOnAttempt.has(questionId)) {
          gradedOnAttempt.add(questionId);
          const savedQuestion = position === undefined ? undefined : snapshot[position];
          const grade = gradedQuestions.get(questionId) ?? { questionNumber: null, prompt: '', graded: 0, correct: 0 };
          labelGradedQuestion(grade, savedQuestion);
          grade.graded += 1;
          if (answer.isCorrect) grade.correct += 1;
          gradedQuestions.set(questionId, grade);
        }
        if (position === undefined || position >= questionCount) continue;
        const observed = observedActivity(answer, start, end);
        if (!observed) continue;
        const previous = activity.get(position);
        activity.set(position, {
          touched: Math.max(previous?.touched ?? -Infinity, observed.touched),
          answered: previous?.answered === true || observed.answered,
        });
      }
      if (!activity.size) withoutProgress += 1;
      else for (let index = 0; index < questionCount; index += 1) {
        const row = totals[index];
        if (row) row.recordedEligible += 1;
      }
      let latest = -Infinity, lastPosition = -1;
      for (const [position, item] of activity) {
        const row = totals[position];
        if (!row) continue;
        row.reached += 1;
        if (item.answered) row.answered += 1;
        if (item.touched > latest || (item.touched === latest && position > lastPosition)) {
          latest = item.touched;
          lastPosition = position;
        }
      }
      const last = totals[lastPosition];
      if (!finished && last) last.lastReachedUnsubmitted += 1;
      if (abandoned && last) last.lastReachedAbandoned += 1;
    }
  } finally {
    await cursor.close().catch(() => {});
  }

  const unlabeled = [...gradedQuestions].filter(([, grade]) => grade.questionNumber === null && !grade.prompt)
    .slice(0, maxQuestions).map(([id]) => id);
  if (unlabeled.length) {
    const current = await Question.find({ quizId, _id: { $in: unlabeled } })
      .select('questionNumber questionText').lean().maxTimeMS(750);
    for (const question of current) {
      const grade = gradedQuestions.get(String(question._id));
      if (grade) labelGradedQuestion(grade, question);
    }
  }
  const orderedGrades = [...gradedQuestions.values()].sort((a, b) =>
    a.correct / a.graded - b.correct / b.graded || b.graded - a.graded ||
    (a.questionNumber ?? Infinity) - (b.questionNumber ?? Infinity) || a.prompt.localeCompare(b.prompt),
  );
  const grades = orderedGrades.reduce((sum, question) => ({
    graded: sum.graded + question.graded, correct: sum.correct + question.correct,
  }), { graded: 0, correct: 0 });
  return {
    attempts, submitted, explicitlyAbandoned, withoutProgress,
    observedThrough: new Date(cutoff).toISOString(),
    questions: totals,
    accuracy: {
      ...grades, questions: orderedGrades.slice(0, maxQuestions), omitted: Math.max(0, orderedGrades.length - maxQuestions),
    },
  };
}
