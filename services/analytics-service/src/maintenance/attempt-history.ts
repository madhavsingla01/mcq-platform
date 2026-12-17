import { createHash } from 'node:crypto';
import { mongo } from 'mongoose';
import { z } from 'zod';
import { StudioDeviceSchema, StudioFollowerStatusSchema, StudioTrafficSourceSchema } from '@quizfocus/contracts/v1/analytics.js';
import type { IngestionEnvelope } from '../validators/events.validator.js';

const id = z.instanceof(mongo.ObjectId).transform(value => value.toHexString());
const questionCount = z.int().nonnegative().max(10_000);
const attemptSchema = z.object({
  _id: id,
  quizId: id,
  userId: id.nullish(),
  startedAt: z.date().nullish(),
  completedAt: z.date().nullish(),
  abandonedAt: z.date().nullish(),
  status: z.enum(['in_progress', 'completed', 'abandoned']).optional(),
  completed: z.boolean().optional(),
  isPractice: z.boolean().optional(),
  challengeAttempt: z.boolean().optional(),
  analyticsFollowerStatus: StudioFollowerStatusSchema.optional().catch(undefined),
  analyticsStartDevice: StudioDeviceSchema.optional().catch(undefined),
  analyticsSource: StudioTrafficSourceSchema.exclude(['unattributed']).optional().catch(undefined),
  totalQuestions: questionCount.optional(),
  score: z.number().optional(),
  totalMarks: z.number().optional(),
  percentage: z.number().optional(),
  correctCount: z.int().nonnegative().optional(),
  totalTime: z.number().nonnegative().optional(),
  totalTimeMs: z.number().nonnegative().optional(),
  progress: z.object({ answeredCount: z.int().nonnegative().optional() }).nullish(),
});

const quizSchema = z.object({
  uploader: id,
  isChallenge: z.boolean().optional(),
  challengeStatus: z.string().optional(),
  deadlineAt: z.date().nullish(),
  questionCount: questionCount.nullish(),
});

export interface HistoryWindow {
  from: Date;
  to: Date;
}

type AttemptEventType = 'quiz.started.v1' | 'quiz.completed.v1' | 'quiz.abandoned.v1' |
  'challenge.participated.v1' | 'challenge.submitted.v1';
export type HistoricalAttemptEvent = IngestionEnvelope & { eventType: AttemptEventType };

export function parseHistoryWindow(fromText: string | undefined, toText: string | undefined): HistoryWindow {
  const date = z.iso.date();
  const from = new Date(date.parse(fromText));
  const to = new Date(date.parse(toText));
  if (from >= to || to.getTime() > Date.now()) throw new Error('Expected a past UTC date range with FROM before TO');
  return { from, to };
}

function historyEventId(attemptId: string, type: AttemptEventType): string {
  const bytes = createHash('sha256').update(`quizfocus-attempt-history-v1:${type}:${attemptId}`).digest().subarray(0, 16);
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x80, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function includesDate(date: Date | null | undefined, { from, to }: HistoryWindow): date is Date {
  return date instanceof Date && date >= from && date < to;
}

export async function* scanAttemptHistory(db: mongo.Db, window: HistoryWindow) {
  const date = { $gte: window.from, $lt: window.to };
  const rows = db.collection('attempts').aggregate([
    { $match: { $or: [{ startedAt: date }, { completedAt: date }, { abandonedAt: date }] } },
    { $sort: { _id: 1 } },
    { $project: {
      quizId: 1, userId: 1, startedAt: 1, completedAt: 1, abandonedAt: 1, status: 1, completed: 1, isPractice: 1,
      challengeAttempt: 1, totalQuestions: 1, score: 1, totalMarks: 1, percentage: 1, correctCount: 1,
      analyticsStartDevice: 1, analyticsFollowerStatus: 1, analyticsSource: 1,
      totalTime: 1, totalTimeMs: 1, 'progress.answeredCount': 1,
    } },
    { $lookup: {
      from: 'quizzes', localField: 'quizId', foreignField: '_id',
      pipeline: [{ $project: { uploader: 1, isChallenge: 1, challengeStatus: 1, deadlineAt: 1, questionCount: 1 } }],
      as: 'quiz',
    } },
  ], { batchSize: 100, maxTimeMS: 120_000, allowDiskUse: true });

  for await (const row of rows) {
    const attempt = attemptSchema.safeParse(row);
    const quiz = quizSchema.safeParse(Array.isArray(row.quiz) ? row.quiz[0] : undefined);
    if (!attempt.success || !quiz.success) {
      yield { skip: 'malformedOrMissingQuiz' } as const;
      continue;
    }
    const record = attempt.data;
    const content = quiz.data;
    // A stored ranked-attempt flag survives changes to the quiz.
    const isChallenge = content.isChallenge === true || record.challengeAttempt === true;
    if (isChallenge && ['draft', 'publishing'].includes(content.challengeStatus ?? '')) {
      yield { skip: 'unpublishedChallenge' } as const;
      continue;
    }
    const ranked = isChallenge && record.isPractice !== true && Boolean(record.userId) &&
      record.userId !== content.uploader && record.challengeAttempt !== false;
    const totalQuestions = record.totalQuestions || content.questionCount;
    if (!totalQuestions) {
      yield { skip: 'questionCountUnavailable' } as const;
      continue;
    }
    const base = {
      attemptId: record._id,
      quizId: record.quizId,
      creatorId: content.uploader,
      isPractice: record.isPractice === true,
      isChallenge,
      totalQuestions,
      ...(record.analyticsFollowerStatus ? { followerStatus: record.analyticsFollowerStatus } : {}),
      ...(record.analyticsSource ? { trafficSource: record.analyticsSource } : {}),
    };
    const event = (eventType: AttemptEventType, timestamp: Date, data: Record<string, unknown>): HistoricalAttemptEvent => ({
      eventId: historyEventId(record._id, eventType),
      eventType,
      producer: 'attempt-service',
      version: '1.0.0',
      timestamp: timestamp.toISOString(),
      data: { ...base, ...data },
    });

    if (includesDate(record.startedAt, window)) {
      const startedAt = record.startedAt.toISOString();
      yield { event: event('quiz.started.v1', record.startedAt, { startedAt }) };
      if (ranked) {
        yield { event: event('challenge.participated.v1', record.startedAt, {
          challengeId: record.quizId, joinedAt: startedAt,
        }) };
      }
      if (record.status === 'abandoned' && !record.abandonedAt) {
        yield { skip: 'abandonmentTimestampUnavailable' } as const;
      }
    }
    if (!record.startedAt) yield { skip: 'startTimestampUnavailable' } as const;
    if (!isChallenge && includesDate(record.abandonedAt, window)) {
      if (record.startedAt && record.abandonedAt < record.startedAt) {
        yield { skip: 'abandonmentTimestampInvalid' } as const;
      } else {
        yield { event: event('quiz.abandoned.v1', record.abandonedAt, {
          reason: 'restart', abandonedAt: record.abandonedAt.toISOString(),
          ...(record.analyticsStartDevice ? { deviceClass: record.analyticsStartDevice } : {}),
        }) };
      }
    }

    if (record.status !== 'completed' && !(record.status === undefined && record.completed)) continue;
    if (!record.completedAt) {
      yield { skip: 'completionTimestampUnavailable' } as const;
      continue;
    }
    if (!includesDate(record.completedAt, window)) continue;
    const completedAt = record.completedAt.toISOString();
    const countsOnly = isChallenge && (!content.deadlineAt || content.deadlineAt > window.to);
    const scores = countsOnly ? { countsOnly: true } : {
      score: record.score,
      totalMarks: record.totalMarks,
      percentage: record.percentage,
      correctCount: record.correctCount,
      answeredCount: record.progress?.answeredCount,
      totalTimeSeconds: record.totalTime,
      totalTimeMs: record.totalTimeMs,
    };
    yield { event: event('quiz.completed.v1', record.completedAt, { completedAt, ...scores }) };
    if (ranked) {
      yield { event: event('challenge.submitted.v1', record.completedAt, {
        challengeId: record.quizId, submittedAt: completedAt, countsOnly: true,
      }) };
    }
  }
}
