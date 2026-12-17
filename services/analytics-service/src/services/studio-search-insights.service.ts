import { createHmac } from 'node:crypto';
import mongoose, { type mongo } from 'mongoose';
import { z } from 'zod';
import type { StudioSearchInsights } from '@quizfocus/contracts/v1/analytics.js';
import { AppError } from '../middleware/error.middleware.js';
import env from '../config/env.js';
import logger from '../utils/logger.js';

export const searchPrivacyMinimum = 5;
const day = 86_400_000;
const dayKey = (value: number) => new Date(value).toISOString().slice(0, 10);
const topicPattern = /^[a-z][a-z ]{1,39}$/i;
const cohortPattern = /^[\w-]{43}$/;
const objectIdPattern = /^[a-f\d]{24}$/i;
const learnerBatchSize = 256;
const audienceBudgetMs = 4500;
export const searchTopic = z.string().regex(topicPattern);
export const searchCohortKey = z.string().regex(cohortPattern);
const querySchema = z.strictObject({ to: z.iso.date().optional() });

const committed = [
  { $lookup: {
    from: 'processed_events', localField: 'eventId', foreignField: 'eventId',
    pipeline: [{ $match: { status: 'processed', fingerprint: { $type: 'string' } } }, { $project: { _id: 1 } }],
    as: 'receipt',
  } },
  { $match: { 'receipt.0': { $exists: true } } },
];
const topicDemandMatch = (timestamp: { $gte: Date; $lt: Date }) => ({
  producer: 'quiz-service', eventType: 'quiz.search.topic-demand.v1', timestamp,
  'data.topic': topicPattern, 'data.cohortKey': cohortPattern,
  'data.foundResults': { $type: 'bool' },
});

// Matches Quiz Core's existing topic-specific platform pseudonym without storing a cross-event identity.
function platformSearchKey(topic: string, learnerId: string) {
  return createHmac('sha256', env.JWT_SECRET)
    .update('studio-search-cohort/platform/' + topic).update('\0').update(learnerId).digest('base64url');
}

async function readAudienceTopics(
  db: mongo.Db, creatorId: string, timestamp: { $gte: Date; $lt: Date }, topics: string[],
) {
  if (!topics.length) return [];
  const deadline = performance.now() + audienceBudgetMs;
  const events = db.collection('analytics_events');
  const learners = events.aggregate<{ _id: string }>([
    { $match: {
      creatorId, timestamp, producer: 'attempt-service',
      eventType: { $in: ['quiz.started.v1', 'quiz.attempt.started.v1'] },
      'data.isChallenge': false, 'data.userId': { $regex: objectIdPattern, $ne: creatorId },
    } },
    ...committed,
    { $group: { _id: '$data.userId' } },
  ], { batchSize: learnerBatchSize, maxTimeMS: audienceBudgetMs });

  const counts = new Map<string, { searches: number; distinct: number }>();
  try {
    let hasMore = true;
    while (hasMore) {
      const batch: string[] = [];
      for (let index = 0; index < learnerBatchSize; index += 1) {
        const row = await learners.next();
        if (!row) {
          hasMore = false;
          break;
        }
        batch.push(row._id);
      }
      if (!batch.length) break;
      const cohorts = topics.map(topic => ({
        'data.topic': topic,
        'data.cohortKey': { $in: batch.map(learnerId => platformSearchKey(topic, learnerId)) },
      }));
      const remaining = Math.floor(deadline - performance.now());
      if (remaining <= 0) throw new Error('Audience search report exceeded its time budget');
      const rows = await events.aggregate<{ _id: string; searches: number; distinct: number }>([
        { $match: { ...topicDemandMatch(timestamp), $or: cohorts } },
        ...committed,
        { $group: { _id: { topic: '$data.topic', key: '$data.cohortKey' }, searches: { $sum: 1 } } },
        { $group: { _id: '$_id.topic', searches: { $sum: '$searches' }, distinct: { $sum: 1 } } },
      ], { maxTimeMS: remaining }).toArray();
      for (const row of rows) {
        const count = counts.get(row._id) ?? { searches: 0, distinct: 0 };
        count.searches += row.searches;
        count.distinct += row.distinct;
        counts.set(row._id, count);
      }
    }
  } finally {
    await learners.close().catch(() => {});
  }
  const eligible = [...counts].filter(([, value]) => value.distinct >= searchPrivacyMinimum)
    .sort((a, b) => b[1].searches - a[1].searches || a[0].localeCompare(b[0])).slice(0, 30);
  const peak = eligible[0]?.[1].searches ?? 1;
  return eligible.map(([topic, { searches }]) => ({ topic, searches, relativeVolume: Math.round(100 * searches / peak) }));
}

export async function readStudioSearchInsights(creatorId: string, input: unknown): Promise<StudioSearchInsights> {
  const { db, readyState } = mongoose.connection;
  if (!db || readyState !== 1) throw new AppError('Analytics storage is unavailable', 503);
  const query = querySchema.safeParse(input);
  const today = dayKey(Date.now());
  if (!query.success || (query.data.to && query.data.to > today)) throw new AppError('Choose a valid report end date', 400);
  const last = Date.parse(query.data.to ?? today);
  const start = last - 27 * day;
  const timestamp = { $gte: new Date(start), $lt: new Date(last + day) };
  const topicRows = await db.collection('analytics_events').aggregate<{
    _id: string;
    searches: number;
    misses: number;
    distinctMisses: number;
  }>([
    { $match: topicDemandMatch(timestamp) },
    ...committed,
    { $group: {
      _id: { topic: '$data.topic', cohortKey: '$data.cohortKey' },
      searches: { $sum: 1 },
      misses: { $sum: { $cond: ['$data.foundResults', 0, 1] } },
    } },
    { $group: {
      _id: '$_id.topic',
      searches: { $sum: '$searches' },
      distinct: { $sum: 1 },
      misses: { $sum: '$misses' },
      distinctMisses: { $sum: { $cond: [{ $gt: ['$misses', 0] }, 1, 0] } },
    } },
    { $match: { distinct: { $gte: searchPrivacyMinimum } } },
    { $sort: { searches: -1, _id: 1 } },
  ], { maxTimeMS: 5000 }).toArray();

  const audienceTopics = await readAudienceTopics(db, creatorId, timestamp, topicRows.map(row => row._id))
    .catch(() => {
      logger.warn('Studio audience search report is temporarily unavailable');
      return null;
    });
  const peak = topicRows[0]?.searches ?? 1;
  return {
    range: { from: dayKey(start), to: dayKey(last) },
    topics: topicRows.slice(0, 30).map(row => ({
      topic: row._id, searches: row.searches,
      relativeVolume: Math.round(100 * row.searches / peak),
      searchesWithoutResults: row.distinctMisses >= searchPrivacyMinimum ? row.misses : null,
    })),
    audienceTopics,
  };
}
