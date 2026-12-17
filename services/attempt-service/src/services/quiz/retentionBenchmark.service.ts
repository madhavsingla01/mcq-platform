import mongoose, { Types } from 'mongoose';
import { AppError } from '../../middleware/error.middleware.js';
import { isRecord } from '../../utils/requestValues.js';
import { observationWindow, observedActivity, type AttemptTimeline, type QuestionActivity } from './retentionActivity.js';
import { utcDayMs } from './studioDateRange.js';

const maxPositions = 50;
const minimumCreators = 5;
const minimumLearners = 50;
const minimumQuizLearners = 20;
const lengthBands = [5, 10, 20, 40, 80, 10_000];
const comparable = {
  isChallenge: { $ne: true },
  'metadata.savedAsDraft': { $ne: true },
  contentKind: { $in: ['quiz', null] },
  challengeStatus: { $nin: ['draft', 'publishing'] },
};

type CatalogQuiz = { questionCount?: number; category?: string; difficulty?: string };
type PeerAttempt = AttemptTimeline & {
  quizId: Types.ObjectId;
  creatorId: Types.ObjectId;
  learnerId: Types.ObjectId;
  totalQuestions?: number;
  answers?: QuestionActivity[];
  questionSnapshot?: { _id?: Types.ObjectId }[];
};
type Peer = {
  creatorId: string;
  learners: Map<string, number>;
  eligible: number[];
  reached: number[];
};

export function publiclyListedQuiz(quiz: {
  isChallenge?: boolean; metadata?: unknown; contentKind?: string;
  challengeStatus?: string; visibility?: string | null; isPublic?: boolean; accessType?: string; isRestricted?: boolean;
}) {
  const savedAsDraft = isRecord(quiz.metadata) && quiz.metadata.savedAsDraft === true;
  return quiz.isChallenge !== true && !savedAsDraft &&
    (!quiz.contentKind || quiz.contentKind === 'quiz') && !['draft', 'publishing'].includes(quiz.challengeStatus ?? '') &&
    (quiz.visibility === 'public' || (quiz.visibility == null && quiz.isPublic === true)) &&
    quiz.accessType !== 'invite_only' && quiz.isRestricted !== true;
}

export async function readRetentionBenchmark(contentId: string, creatorId: string) {
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Attempt storage is unavailable', 503);
  const quiz = await db.collection<CatalogQuiz>('quizzes').findOne({
    ...comparable, _id: new Types.ObjectId(contentId), uploader: new Types.ObjectId(creatorId),
  }, { projection: { questionCount: 1, category: 1, difficulty: 1 }, maxTimeMS: 1200 });
  if (!quiz) throw new AppError('Quiz retention report not found', 404);

  const monday = new Date();
  monday.setUTCHours(0, 0, 0, 0);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const cutoff = monday.getTime();
  const start = new Date(cutoff - 28 * utcDayMs);
  const range = { from: start.toISOString().slice(0, 10), to: new Date(cutoff - utcDayMs).toISOString().slice(0, 10) };
  const count = quiz.questionCount ?? 0;
  const band = lengthBands.findIndex(upper => count <= upper);
  if (!Number.isSafeInteger(count) || count < 1 || band === -1) return { range, points: [] };

  const peers = new Map<string, Peer>();
  const cursor = db.collection('quizzes').aggregate<PeerAttempt>([
    { $match: {
      ...comparable,
      $or: [{ visibility: 'public' }, { visibility: null, isPublic: true }],
      accessType: { $ne: 'invite_only' }, isRestricted: { $ne: true }, uploader: { $type: 'objectId' },
      category: quiz.category || 'General', difficulty: quiz.difficulty || 'Intermediate',
      questionCount: { $gt: lengthBands[band - 1] ?? 0, $lte: lengthBands[band] },
    } },
    { $sort: { publishedAt: -1, _id: 1 } },
    { $limit: 48 },
    { $lookup: {
      from: 'attempts', localField: '_id', foreignField: 'quizId', let: { owner: '$uploader' },
      pipeline: [
        { $match: {
          userId: { $type: 'objectId' }, $expr: { $ne: ['$userId', '$$owner'] },
          startedAt: { $gte: start, $lt: monday },
          isPractice: { $ne: true }, challengeAttempt: { $ne: true },
          $or: [
            { analyticsPublicBenchmark: true },
            { analyticsPublicBenchmark: { $exists: false }, analyticsSource: { $in: ['explore', 'search'] } },
          ],
        } },
        { $project: {
          userId: 1, startedAt: 1, status: 1, completed: 1, completedAt: 1, abandonedAt: 1, totalQuestions: 1,
          'questionSnapshot._id': 1,
          'answers.questionId': 1, 'answers.firstVisitedAt': 1, 'answers.lastVisitedAt': 1, 'answers.visitedAt': 1,
          'answers.answeredAt': 1, 'answers.submittedAt': 1, 'answers.visitTimestamps': 1, 'answers.submissionTimestamps': 1,
        } },
        { $sort: { startedAt: 1, _id: 1 } },
        { $group: { _id: '$userId', attempt: { $first: '$$ROOT' } } },
        { $sort: { 'attempt.startedAt': 1, _id: 1 } },
        { $limit: 150 },
        { $replaceWith: '$attempt' },
      ],
      as: 'samples',
    } },
    { $unwind: '$samples' },
    { $replaceWith: { $mergeObjects: ['$samples', { quizId: '$_id', creatorId: '$uploader', learnerId: '$samples.userId' }] } },
    { $unset: ['_id', 'userId'] },
  ], { collation: { locale: 'en', strength: 2 }, batchSize: 75, maxTimeMS: 3500 });
  const stop = performance.now() + 3800;
  try {
    for await (const attempt of cursor) {
      if (performance.now() > stop) throw new AppError('Retention benchmark is temporarily unavailable', 503);
      const { start: started, end } = observationWindow(attempt, cutoff);
      const snapshot = Array.isArray(attempt.questionSnapshot) ? attempt.questionSnapshot : [];
      const answers = Array.isArray(attempt.answers) ? attempt.answers : [];
      const storedCount = attempt.totalQuestions ?? 0;
      const available = snapshot.length || (Number.isSafeInteger(storedCount) && storedCount > 0 ? storedCount : answers.length);
      const eligible = Math.min(maxPositions, available);
      const positions = new Map<string, number>();
      for (const [index, question] of snapshot.entries()) {
        if (question?._id) positions.set(String(question._id), index);
      }
      const reached = new Set<number>();
      let recorded = false;
      for (const [index, answer] of answers.entries()) {
        const position = positions.size ? positions.get(String(answer?.questionId)) : index;
        if (!answer || position === undefined || position >= available || !observedActivity(answer, started, end)) continue;
        recorded = true;
        if (position < eligible) reached.add(position);
      }
      if (!recorded) continue;
      const id = String(attempt.quizId);
      const peer = peers.get(id) ?? { creatorId: String(attempt.creatorId), learners: new Map<string, number>(),
        eligible: Array.from({ length: maxPositions }, () => 0), reached: Array.from({ length: maxPositions }, () => 0) };
      peers.set(id, peer);
      peer.learners.set(String(attempt.learnerId), eligible);
      for (let position = 0; position < eligible; position += 1) {
        peer.eligible[position] = (peer.eligible[position] ?? 0) + 1;
        if (reached.has(position)) peer.reached[position] = (peer.reached[position] ?? 0) + 1;
      }
    }
  } finally {
    await cursor.close().catch(() => {});
  }

  const points: { question: number; reachPercent: number }[] = [];
  for (let position = 0; position < Math.min(count, maxPositions); position += 1) {
    const creators = new Set<string>();
    const learners = new Set<string>();
    let sum = 0;
    for (const peer of peers.values()) {
      const eligible = peer.eligible[position] ?? 0;
      if (eligible < minimumQuizLearners || creators.has(peer.creatorId)) continue;
      creators.add(peer.creatorId);
      sum += 100 * (peer.reached[position] ?? 0) / eligible;
      if (learners.size < minimumLearners) {
        for (const [id, length] of peer.learners) {
          if (length > position) learners.add(id);
        }
      }
    }
    if (creators.size >= minimumCreators && learners.size >= minimumLearners) {
      points.push({ question: position + 1, reachPercent: 5 * Math.round(sum / creators.size / 5) });
    }
  }
  return { range, points };
}
