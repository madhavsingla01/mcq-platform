import mongoose, { Types } from 'mongoose';
import Quiz from '../../models/Quiz.model.js';
import { AppError } from '../../middleware/error.middleware.js';
import { readStudioDateRange } from './studioDateRange.js';

type RankedAttempt = {
  startedAt?: Date;
  completedAt?: Date;
  abandonedAt?: Date;
  status?: string;
  completed?: boolean;
  percentage?: unknown;
  totalTimeMs?: unknown;
  totalTime?: unknown;
};

const millis = (value: unknown) => value instanceof Date ? value.getTime() : NaN;
const positive = (value: unknown) =>
  typeof value === 'number' && value > 0 && value <= Number.MAX_SAFE_INTEGER ? value : 0;
const minute = 60_000;

function histogram(labels: string[], upperBounds: number[]) {
  const buckets = labels.map(range => ({ range, count: 0 }));
  return {
    buckets,
    record(value: number) {
      const index = upperBounds.findIndex(bound => value < bound);
      const bucket = buckets[index === -1 ? buckets.length - 1 : index];
      if (bucket) bucket.count += 1;
    },
  };
}

export async function readChallengeReport(challengeId: string, creatorId: string, query: { from?: unknown; to?: unknown }) {
  const now = Date.now();
  const { start: from, cutoff } = readStudioDateRange(query.from, query.to, now);
  const challenge = await Quiz.findOne({
    _id: challengeId, uploader: creatorId, isChallenge: true,
    challengeStatus: { $in: ['active', 'ended'] },
    'metadata.savedAsDraft': { $ne: true },
  }).select('title deadlineAt').lean().maxTimeMS(1500);
  if (!challenge) throw new AppError('Challenge report not found', 404);
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Attempt storage is unavailable', 503);

  const deadline = millis(challenge.deadlineAt);
  const hasDeadline = Number.isFinite(deadline);
  const isQuarantined = !hasDeadline || now < deadline;
  const startBefore = hasDeadline ? Math.min(cutoff, deadline) : cutoff;
  // Keep match and ordering fields inside MongoDB. Return one row per ranked learner.
  const attemptFields = {
    startedAt: '$startedAt', completedAt: '$completedAt', abandonedAt: '$abandonedAt',
    status: '$status', completed: '$completed',
    ...(!isQuarantined ? { percentage: '$percentage', totalTimeMs: '$totalTimeMs', totalTime: '$totalTime' } : {}),
  };
  const cursor = db.collection('attempts').aggregate<RankedAttempt>([
    { $match: {
      quizId: new Types.ObjectId(challengeId),
      userId: { $type: 'objectId', $ne: new Types.ObjectId(creatorId) },
      isPractice: { $ne: true },
      challengeAttempt: { $ne: false },
      startedAt: { $lt: new Date(startBefore) },
    } },
    { $project: { userId: 1, challengeAttempt: 1, startedAt: 1, attempt: attemptFields } },
    { $sort: { challengeAttempt: -1, startedAt: 1, _id: 1 } },
    { $group: { _id: '$userId', attempt: { $first: '$attempt' } } },
    { $replaceWith: '$attempt' },
  ], { batchSize: 100, maxTimeMS: 3200 });

  const score = histogram(['0–<20%', '20–<40%', '40–<60%', '60–<80%', '80–100%'], [20, 40, 60, 80]);
  const duration = histogram(['Under 1 min', '1–<5 min', '5–<15 min', '15–<30 min', '30 min or more'],
    [minute, 5 * minute, 15 * minute, 30 * minute]);
  const days = new Map<string, { date: string; joins: number; submissions: number }>();
  const dayRow = (time: number) => {
    const date = new Date(time).toISOString().slice(0, 10);
    const row = days.get(date) ?? { date, joins: 0, submissions: 0 };
    days.set(date, row);
    return row;
  };
  let joins = 0, activeAttempts = 0, submissions = 0, onTimeCohortSubmissions = 0, lateSubmissions = 0;
  let scored = 0, timed = 0, scoreTotal = 0, durationTotal = 0;
  const stop = performance.now() + 3500;
  try {
    for await (const attempt of cursor) {
      if (performance.now() > stop) throw new AppError('Challenge report is temporarily unavailable', 503);
      const started = millis(attempt.startedAt);
      if (!Number.isFinite(started)) continue;
      const completed = millis(attempt.completedAt);
      const abandoned = millis(attempt.abandonedAt);
      const wasCompleted = attempt.status === 'completed' || (attempt.status === undefined && attempt.completed === true);
      const validSubmission = wasCompleted && completed >= started;
      const submittedByCutoff = validSubmission && completed < cutoff;
      if (started >= from) {
        joins += 1;
        dayRow(started).joins += 1;
        if (validSubmission && completed <= deadline) onTimeCohortSubmissions += 1;
      }
      if ((!hasDeadline || cutoff < deadline) && !submittedByCutoff && !(abandoned >= started && abandoned < cutoff) &&
          (attempt.status === 'in_progress' || (wasCompleted && completed >= cutoff) ||
            (attempt.status === 'abandoned' && abandoned >= cutoff))) activeAttempts += 1;
      if (!submittedByCutoff || completed < from) continue;
      submissions += 1;
      dayRow(completed).submissions += 1;
      if (isQuarantined) continue;
      if (completed > deadline) lateSubmissions += 1;
      if (typeof attempt.percentage === 'number' && attempt.percentage >= 0 && attempt.percentage <= 100) {
        scoreTotal += attempt.percentage;
        scored += 1;
        score.record(attempt.percentage);
      }
      const elapsed = positive(attempt.totalTimeMs) || positive(attempt.totalTime) * 1000;
      if (Number.isFinite(elapsed) && elapsed > 0) {
        durationTotal += elapsed;
        timed += 1;
        duration.record(elapsed);
      }
    }
  } finally {
    await cursor.close().catch(() => {});
  }

  const data = {
    challengeId, title: challenge.title,
    deadlineAt: hasDeadline ? new Date(deadline).toISOString() : null,
    observedThrough: new Date(cutoff).toISOString(),
    joins, activeAttempts, submissions,
    daily: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
  if (isQuarantined) return { ...data, isQuarantined: true };
  return { ...data, isQuarantined: false, results: {
    deadlineCompletionRate: joins ? 100 * onTimeCohortSubmissions / joins : null,
    onTimeCohortSubmissions, lateSubmissions, scored, timed,
    averageScorePercent: scored ? scoreTotal / scored : null,
    averageDurationMs: timed ? durationTotal / timed : null,
    scoreDistribution: score.buckets, durationDistribution: duration.buckets,
  } };
}
