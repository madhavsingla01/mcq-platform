import mongoose from 'mongoose';
import { z } from 'zod';
import { PublicDiscoveryCatalogResponse, type StudioTrends } from '@quizfocus/contracts/v1/analytics.js';
import env from '../config/env.js';
import { AppError } from '../middleware/error.middleware.js';
import { readStudioCatalog } from './studio-report.service.js';

const day = 86_400_000;
const minimumOpens = 5;
const topCount = 10;
const batchSize = 100;
const objectId = /^[a-f\d]{24}$/i;
const utcDate = (value: number) => new Date(value).toISOString().slice(0, 10);
const window = (from: number, end: number) => ({ from: utcDate(from), to: utcDate(end - day) });
const querySchema = z.strictObject({ to: z.iso.date().optional() });
const normalizeCategory = (category: string) => category.trim().toLowerCase();
type OpenCount = { _id: string; opens: number; previous: number };
type Candidate = StudioTrends['recent'][number] & { previous: number };

async function publicCatalog(rows: OpenCount[], token: string, signal: AbortSignal) {
  const url = new URL('/api/v1/quiz/discovery/catalog', env.QUIZ_SERVICE_URL);
  url.searchParams.set('ids', rows.map(row => row._id).join(','));
  try {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal, redirect: 'error' });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('Quiz catalog request failed');
    }
    return PublicDiscoveryCatalogResponse.parse(await response.json()).data;
  } catch {
    throw new AppError('The public quiz catalog is temporarily unavailable', 503);
  }
}

const byOpens = (a: Candidate, b: Candidate) => b.opens - a.opens || a.quizId.localeCompare(b.quizId);
const byGrowth = (a: Candidate, b: Candidate) => (b.opens - b.previous) - (a.opens - a.previous) || byOpens(a, b);

export async function readStudioTrends(creatorId: string, token: string, input: unknown): Promise<StudioTrends> {
  const { db, readyState } = mongoose.connection;
  if (!db || readyState !== 1) throw new AppError('Analytics storage is unavailable', 503);
  const query = querySchema.safeParse(input);
  const today = utcDate(Date.now());
  if (!query.success || (query.data.to && query.data.to > today)) throw new AppError('Choose a valid report end date', 400);
  const end = Math.min(Date.parse(today), Date.parse(query.data.to ?? today) + day);
  const week = end - 7 * day;
  const priorWeek = week - 7 * day;
  const recentStart = end - 28 * day;

  const ownCatalog = await readStudioCatalog(token);
  if (!ownCatalog) throw new AppError('Your quiz catalog is temporarily unavailable', 503);
  const categories = new Map(ownCatalog.filter(item => item.format === 'quiz')
    .map(item => [normalizeCategory(item.category), item.category] as const));

  const cursor = db.collection('analytics_events').aggregate<OpenCount>([
    { $match: {
      producer: 'quiz-service', eventType: 'quiz.discovery.opened.v1',
      timestamp: { $gte: new Date(priorWeek), $lt: new Date(end) },
      creatorId: { $regex: objectId, $ne: creatorId }, quizId: objectId,
      'data.isChallenge': false, 'data.sourceType': 'explore',
    } },
    { $lookup: {
      from: 'processed_events', localField: 'eventId', foreignField: 'eventId',
      pipeline: [{ $match: { status: 'processed', fingerprint: { $type: 'string' } } }, { $project: { _id: 1 } }],
      as: 'receipt',
    } },
    { $match: { 'receipt.0': { $exists: true } } },
    { $group: {
      _id: '$quizId',
      opens: { $sum: { $cond: [{ $gte: ['$timestamp', new Date(week)] }, 1, 0] } },
      previous: { $sum: { $cond: [{ $lt: ['$timestamp', new Date(week)] }, 1, 0] } },
    } },
    { $match: { opens: { $gte: minimumOpens } } },
  ], { batchSize, maxTimeMS: 3500 });

  const signal = AbortSignal.timeout(6500);
  let breakouts: Candidate[] = [];
  let recent: Candidate[] = [];
  try {
    let exhausted = false;
    while (!exhausted) {
      signal.throwIfAborted();
      const batch: OpenCount[] = [];
      for (let index = 0; index < batchSize; index += 1) {
        const row = await cursor.next();
        if (!row) {
          exhausted = true;
          break;
        }
        batch.push(row);
      }
      if (!batch.length) break;
      const counts = new Map(batch.map(row => [row._id, row]));
      for (const quiz of await publicCatalog(batch, token, signal)) {
        const row = counts.get(quiz.quizId);
        const createdAt = Date.parse(quiz.createdAt);
        const publishedAt = quiz.publishedAt ? Date.parse(quiz.publishedAt) : undefined;
        if (!row || createdAt >= end || (publishedAt !== undefined && publishedAt >= end) ||
            (categories.size && !categories.has(normalizeCategory(quiz.category)))) continue;
        const candidate = { ...quiz, opens: row.opens, previous: row.previous };
        if (row.opens > row.previous) breakouts.push(candidate);
        if (publishedAt !== undefined && publishedAt >= recentStart) recent.push(candidate);
      }
      breakouts = breakouts.sort(byGrowth).slice(0, topCount);
      recent = recent.sort(byOpens).slice(0, topCount);
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Quiz trends are temporarily unavailable', 503);
  } finally {
    await cursor.close().catch(() => {});
  }

  return {
    current: window(week, end),
    comparison: window(priorWeek, week),
    recentCreated: window(recentStart, end),
    recentPublished: window(recentStart, end),
    categories: [...categories.values()].sort(),
    breakouts: breakouts.map(({ previous, ...item }) => ({
      ...item, previousOpens: previous >= minimumOpens ? previous : null,
    })),
    recent: recent.map(({ previous: _previous, ...item }) => item),
  };
}
