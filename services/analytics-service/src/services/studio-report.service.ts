import mongoose, { type mongo } from 'mongoose';
import { z } from 'zod';
import {
  StudioDeviceSchema, StudioFollowerStatusSchema, StudioReportQuerySchema, StudioTrafficSourceSchema,
  type StudioAudienceSchema, type StudioReport,
} from '@quizfocus/contracts/v1/analytics.js';
import { AppError } from '../middleware/error.middleware.js';
import env from '../config/env.js';
import { searchCohortKey, searchPrivacyMinimum, searchTopic } from './studio-search-insights.service.js';

const day = 86_400_000;
const hour = 3_600_000;
const timestamp = (value: number) => new Date(value).toISOString();
const date = (value: number) => timestamp(value).slice(0, 10);
const readCount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
const readSeconds = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
const activity = (): StudioReport['summary'] => ({
  starts: 0, completions: 0, abandonments: 0, participants: 0, submissions: 0, seconds: 0, timedCompletions: 0,
  quizzesPublished: 0, challengesPublished: 0,
  gradedAnswers: 0, correctAnswers: 0,
  likesReceived: 0, commentsReceived: 0, linkSharesRecorded: 0,
  impressions: 0, attributedViews: 0,
});

const starts = ['quiz.started.v1', 'quiz.attempt.started.v1'];
const completions = ['quiz.completed.v1', 'quiz.attempt.completed.v1'];
const abandonment = 'quiz.abandoned.v1';
const ranked = ['challenge.participated.v1', 'challenge.submitted.v1'];
const discovery = ['audience.discovery_source_logged.v1', 'search.query.executed.v1'];
const historyEvents = [...starts, ...completions, ...ranked];
const attemptEvents = [...historyEvents, abandonment];
const impressions = 'quiz.discovery.impression.v1';
const opened = 'quiz.discovery.opened.v1';
const searchOpened = 'quiz.search.result-opened.v1';
const socialEngagement = 'quiz.social_engagement.v1';
const recognizedEvents = [...attemptEvents, ...discovery, impressions, opened, searchOpened, socialEngagement];
const validId = z.string().regex(/^[a-f\d]{24}$/i);

const catalogResponse = z.object({ data: z.object({
  quizzes: z.array(z.object({
    _id: validId, title: z.string(), category: z.string().optional(),
    isChallenge: z.boolean().optional(), challengeStatus: z.string().nullish(), contentKind: z.string().nullish(),
    likeCount: z.number().optional(), commentCount: z.number().optional(), shareCount: z.number().optional(),
    publishedAt: z.iso.datetime().nullish(),
  })),
  pagination: z.object({ pages: z.int().positive() }),
}) });

export async function readStudioCatalog(token: string) {
  const service = env.QUIZ_SERVICE_URL;
  const items: StudioReport['items'] = [];
  const signal = AbortSignal.timeout(3000);
  try {
    for (let page = 1; ; page += 1) {
      const url = new URL('/api/v1/quiz/my', service);
      url.search = new URLSearchParams({ scope: 'studio', page: String(page), limit: '100' }).toString();
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal, redirect: 'error' });
      if (!response.ok) {
        await response.body?.cancel();
        return null;
      }
      const result = catalogResponse.safeParse(await response.json());
      if (!result.success) return null;
      for (const quiz of result.data.data.quizzes) {
        if (['draft', 'publishing'].includes(quiz.challengeStatus ?? '')) continue;
        items.push({
          ...activity(), id: quiz._id, title: quiz.title, category: quiz.category || 'General',
          format: quiz.isChallenge ? 'challenge' : 'quiz',
          likes: readCount(quiz.likeCount), comments: readCount(quiz.commentCount), shares: readCount(quiz.shareCount),
          publishedAt: quiz.publishedAt ?? null,
          inCatalog: true,
          retentionEligible: quiz.isChallenge !== true && (!quiz.contentKind || quiz.contentKind === 'quiz'),
        });
      }
      if (page >= result.data.data.pagination.pages) return items;
    }
  } catch {
    return null;
  }
}

function parseRange(from: string | undefined, to: string | undefined, defaults: { from: number; to: number }) {
  if (!from && !to) return defaults;
  if (!from || !to) throw new AppError('Enter both dates for the report', 400);
  const result = { from: Date.parse(from), to: Date.parse(to) + day };
  if (result.to <= result.from || result.to - result.from > 366 * day ||
      result.to > Date.parse(date(Date.now())) + day) {
    throw new AppError('Choose a date range of up to 366 days ending today or earlier', 400);
  }
  return result;
}

const publicRange = (range: { from: number; to: number }) => ({ from: date(range.from), to: date(range.to - day) });
const contains = (range: { from: number; to: number }, time: number) => time >= range.from && time < range.to;

async function readHistoricalDb() {
  const name = process.env.ANALYTICS_STUDIO_HISTORY_DB;
  if (!name || !/^quizfocus_analytics_backfill_[a-z0-9_]+$/.test(name)) return null;
  const db = mongoose.connection.getClient().db(name);
  try {
    const manifest = await db.collection<{ _id: string; from: string; to: string }>('analytics_backfill_scope').findOne(
      { _id: { $eq: 'attempt-history-v1' } }, { projection: { from: 1, to: 1 }, maxTimeMS: 1000 },
    );
    if (!manifest) return null;
    const from = Date.parse(manifest.from);
    const to = Date.parse(manifest.to);
    return Number.isFinite(from) && to > from ? { db, range: { from, to } } : null;
  } catch {
    return null;
  }
}

function stream(db: mongo.Db, creatorId: string, from: number, to: number, types: string[]) {
  return db.collection('analytics_events').aggregate([
    { $match: { creatorId, timestamp: { $gte: new Date(from), $lt: new Date(to) }, eventType: { $in: types } } },
    { $sort: { timestamp: 1, _id: 1 } },
    { $lookup: {
      from: 'processed_events', localField: 'eventId', foreignField: 'eventId',
      pipeline: [{ $match: { status: 'processed', fingerprint: { $type: 'string' } } }, { $project: { _id: 1 } }],
      as: 'receipt',
    } },
    { $match: { 'receipt.0': { $exists: true } } },
    { $project: {
      eventType: 1, timestamp: 1, quizId: 1, challengeId: 1,
      'data.userId': 1, 'data.isChallenge': 1, 'data.isPractice': 1, 'data.countsOnly': 1,
      'data.deviceClass': 1,
      'data.followerStatus': 1,
      'data.trafficSource': 1,
      'data.attemptId': 1, 'data.questionActivity': 1, 'data.reason': 1,
      'data.totalTimeSeconds': 1, 'data.totalTimeMs': 1,
      'data.correctCount': 1, 'data.wrongCount': 1, 'data.answeredCount': 1,
      'data.sourceType': 1, 'data.source': 1, 'data.topic': 1, 'data.cohortKey': 1,
      'data.kind': 1,
    } },
  ], { batchSize: 100, maxTimeMS: 5000 });
}

type Counter = keyof StudioReport['summary'];
function socialCounter(kind: unknown): Counter | undefined {
  switch (kind) {
    case 'like': return 'likesReceived';
    case 'comment': return 'commentsReceived';
    case 'share': return 'linkSharesRecorded';
    default: return undefined;
  }
}
const countField = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
function accuracyCounts(correct: unknown, answered: unknown, wrong: unknown) {
  if (typeof correct !== 'number' || !countField(correct)) return null;
  const graded = typeof wrong === 'number' && countField(wrong) ? correct + wrong : answered;
  if (typeof graded !== 'number' || !countField(graded) || graded < correct || graded === 0) return null;
  if (typeof answered === 'number' && countField(answered) && answered !== graded) return null;
  return { graded, correct };
}
const sourceNames: Record<string, string> = {
  browse: 'Browse', explore: 'Explore', suggested: 'Recommendations', search: 'QuizFocus search',
  external: 'External sites', direct: 'Direct', notification: 'Notifications', profile: 'Creator profile',
};
const increment = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1);
const breakdown = (map: Map<string, number>, minimum = 1) => [...map]
  .filter(([, count]) => count >= minimum)
  .sort((a, b) => b[1] - a[1]).slice(0, 12).map(([label, count]) => ({ label, count }));
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const averagePerDay = (totals: { starts: number; completions: number }, days: number) => ({
  days, starts: totals.starts / days, completions: totals.completions / days,
});
type AttemptCounts = { starts: number; completions: number };
type TimedAttemptCounts = AttemptCounts & { seconds: number; timedCompletions: number };
function countAttempt<K extends string>(counts: Map<K, AttemptCounts>, segment: K, field: keyof AttemptCounts) {
  const count = counts.get(segment) ?? { starts: 0, completions: 0 };
  count[field] += 1;
  counts.set(segment, count);
}
function countTimedAttempt<K extends string>(
  counts: Map<K, TimedAttemptCounts>, segment: K, field: keyof AttemptCounts, duration: number,
) {
  const count = counts.get(segment) ?? { starts: 0, completions: 0, seconds: 0, timedCompletions: 0 };
  count[field] += 1;
  if (duration > 0) {
    count.seconds += duration;
    count.timedCompletions += 1;
  }
  counts.set(segment, count);
}

export async function readStudioReport(creatorId: string, token: string, input: unknown): Promise<StudioReport> {
  if (!mongoose.connection.db || mongoose.connection.readyState !== 1) throw new AppError('Analytics storage is unavailable', 503);
  const query = StudioReportQuerySchema.safeParse(input);
  if (!query.success) throw new AppError('Check the analytics filters and date format', 400);
  const filters = query.data;
  const segmented = filters.device !== 'all' || filters.audience !== 'all' || filters.follower !== 'all';
  const now = Date.now();
  const today = Date.parse(date(now));
  const range = parseRange(filters.from, filters.to, { from: today - 27 * day, to: today + day });
  const comparison = parseRange(filters.compareFrom, filters.compareTo, { from: range.from - (range.to - range.from), to: range.from });
  const typicalRange = { from: range.from - 28 * day, to: range.from };
  const activityRange = { from: range.to - 28 * day, to: range.to };
  const recentStart = Math.floor(now / hour) * hour - 47 * hour;
  const audienceStart = range.to - 365 * day;
  const from = Math.min(audienceStart, typicalRange.from, comparison.from, recentStart);
  const to = Math.max(range.to, comparison.to, recentStart + 48 * hour);
  const [catalog, historical] = await Promise.all([readStudioCatalog(token), readHistoricalDb()]);
  const items = new Map((catalog ?? []).map(item => [item.id, item]));
  const summary = activity();
  const previous = activity();
  const typicalTotals = { starts: 0, completions: 0 };
  const daily = Array.from({ length: (range.to - range.from) / day }, (_, index) => ({
    ...activity(), date: date(range.from + index * day),
  }));
  const socialActivityAvailable = !segmented && filters.source === 'all';
  const publication = catalog && socialActivityAvailable ? { undated: 0 } : null;
  if (publication) {
    for (const item of items.values()) {
      if ((filters.format !== 'all' && item.format !== filters.format) ||
          (filters.contentId && filters.contentId !== item.id) ||
          (item.format === 'quiz' && !item.retentionEligible)) continue;
      if (!item.publishedAt) {
        publication.undated += 1;
        continue;
      }
      const published = Date.parse(item.publishedAt);
      const field = item.format === 'quiz' ? 'quizzesPublished' : 'challengesPublished';
      if (contains(range, published)) {
        item[field] += 1;
        summary[field] += 1;
        const bucket = daily[Math.floor((published - range.from) / day)];
        if (bucket) bucket[field] += 1;
      }
      if (contains(comparison, published)) previous[field] += 1;
    }
  }
  const recent = Array.from({ length: 48 }, (_, index) => ({ time: timestamp(recentStart + index * hour), starts: 0 }));
  const learners = new Map<string, { first: number; months: Set<string>; inRange: boolean }>();
  const hours = new Map<string, number>();
  const weeklyActivity = weekdays.map(label => ({ label, count: 0 }));
  const hourlyActivity = Array.from({ length: 24 }, (_, index) =>
    ({ label: String(index).padStart(2, '0') + ':00', count: 0 }));
  const activityAttempts = new Set<string>();
  const acquisitions = new Map<string, { quizId: string; time: number; attemptId: string; returned: boolean }>();
  const sources = new Map<string, number>();
  const searches = new Map<string, number>();
  const devices = new Map<z.infer<typeof StudioDeviceSchema>, AttemptCounts>();
  const audiences = new Map<z.infer<typeof StudioAudienceSchema>, AttemptCounts>();
  const followers = new Map<z.infer<typeof StudioFollowerStatusSchema>, TimedAttemptCounts>();
  const traffic = new Map<z.infer<typeof StudioTrafficSourceSchema>, TimedAttemptCounts>();
  const searchViewers = new Map<string, Set<string>>();
  const questions = new Map<number, { reached: number; answered: number }>();
  const processedAttempts = new Set<string>();
  let questionSamples = 0;
  let hasReachTracking = false;

  async function visit(db: mongo.Db, since: number, until: number, backfill: boolean) {
    for await (const row of stream(db, creatorId, since, until, backfill ? attemptEvents : recognizedEvents)) {
      const time = row.timestamp instanceof Date ? row.timestamp.getTime() : NaN;
      if (!Number.isFinite(time)) continue;
      const type: string = row.eventType;
      if (segmented && !attemptEvents.includes(type)) continue;
      if (type === socialEngagement && !socialActivityAvailable) continue;
      const data = row.data ?? {};
      const id = validId.safeParse(row.challengeId ?? row.quizId);
      if (!id.success) continue;
      const item = items.get(id.data);
      const format = data.isChallenge === true || ranked.includes(type) || item?.format === 'challenge' ? 'challenge'
        : data.isChallenge === false || item?.format === 'quiz' ? 'quiz' : null;
      const start = starts.includes(type);
      const complete = completions.includes(type);
      const user = validId.safeParse(data.userId);
      const audience = user.success ? 'signed-in' : data.userId === null && !backfill ? 'guest' : 'unknown';
      const followerValue = StudioFollowerStatusSchema.safeParse(data.followerStatus);
      const follower = followerValue.success ? followerValue.data : 'unknown';
      const deviceValue = StudioDeviceSchema.safeParse(data.deviceClass);
      const device = deviceValue.success ? deviceValue.data : 'unknown';
      const trafficValue = StudioTrafficSourceSchema.safeParse(data.trafficSource);
      const attemptTraffic = trafficValue.success ? trafficValue.data : 'unattributed';
      const source = attemptEvents.includes(type) ? attemptTraffic
        : type === impressions || type === opened ? 'explore' : type === searchOpened ? 'search' : undefined;
      const restart = type === abandonment && data.reason === 'restart';
      if (restart && validId.safeParse(data.attemptId).success) {
        // Live events take precedence, including their audience classification.
        const key = `abandonments/${data.attemptId}`;
        if (processedAttempts.has(key)) continue;
        processedAttempts.add(key);
      }
      const matchesSelection = (!filters.contentId || filters.contentId === id.data) &&
        (filters.format === 'all' || filters.format === format) &&
        (filters.device === 'all' || filters.device === device) &&
        (filters.audience === 'all' || filters.audience === audience) &&
        (filters.follower === 'all' || filters.follower === follower) &&
        (filters.source === 'all' || filters.source === source);

      if (!backfill && start && format === 'quiz' && filters.format !== 'challenge' && time < range.to) {
        const attempt = validId.safeParse(data.attemptId);
        if (user.success && attempt.success) {
          if (!segmented && filters.source === 'all' && time >= audienceStart) {
            const first = acquisitions.get(user.data);
            if (!first) acquisitions.set(user.data, { quizId: id.data, time, attemptId: attempt.data, returned: false });
            else if (first.attemptId !== attempt.data && Math.floor(time / day) > Math.floor(first.time / day)) {
              first.returned = true;
            }
          }
          if (matchesSelection && contains(activityRange, time) && !activityAttempts.has(attempt.data)) {
            activityAttempts.add(attempt.data);
            const eventDate = new Date(time);
            const weekday = weeklyActivity[eventDate.getUTCDay()];
            const hourOfDay = hourlyActivity[eventDate.getUTCHours()];
            if (weekday) weekday.count += 1;
            if (hourOfDay) hourOfDay.count += 1;
          }
        }
      }

      if (!matchesSelection || (!backfill && historical && historyEvents.includes(type) && contains(historical.range, time))) continue;
      const selected = contains(range, time);
      const field: Counter | undefined = start ? 'starts' : complete ? 'completions'
        : restart ? 'abandonments'
          : type === ranked[0] ? 'participants' : type === ranked[1] ? 'submissions'
          : type === impressions ? 'impressions' : type === opened ? 'attributedViews'
            : type === socialEngagement ? socialCounter(data.kind) : undefined;
      if (field && historyEvents.includes(type) && validId.safeParse(data.attemptId).success) {
        const eventKey = `${field}/${data.attemptId}`;
        if (processedAttempts.has(eventKey)) continue;
        processedAttempts.add(eventKey);
      }

      if (start && time >= recentStart && !backfill) {
        const bucket = recent[Math.floor((time - recentStart) / hour)];
        if (bucket) bucket.starts += 1;
      }

      if ((start || complete) && format === 'quiz' && !backfill) {
        if (user.success) {
          const learner = learners.get(user.data) ?? { first: time, months: new Set<string>(), inRange: false };
          learner.first = Math.min(learner.first, time);
          if (time >= audienceStart && time < range.to) learner.months.add(date(time).slice(0, 7));
          learner.inRange ||= selected;
          learners.set(user.data, learner);
        }
        if (start && selected && user.success) increment(hours, timestamp(time).slice(11, 13) + ':00 UTC');
      }

      if (selected && (discovery.includes(type) || type === opened || type === searchOpened)) {
        const tag: unknown = data.sourceType ?? data.source;
        if (typeof tag === 'string' && Object.hasOwn(sourceNames, tag)) {
          const name = sourceNames[tag];
          if (name) increment(sources, name);
        }
        if (type === searchOpened) {
          const topic = searchTopic.safeParse(data.topic);
          const cohort = searchCohortKey.safeParse(data.cohortKey);
          if (topic.success && cohort.success) {
            const viewers = searchViewers.get(topic.data) ?? new Set<string>();
            viewers.add(cohort.data);
            searchViewers.set(topic.data, viewers);
            increment(searches, topic.data);
          }
        }
      }
      if (selected && complete && format === 'quiz' && filters.contentId &&
          Array.isArray(data.questionActivity?.reached) && Array.isArray(data.questionActivity?.answered)) {
        questionSamples += 1;
        for (const key of ['reached', 'answered'] as const) {
          for (const number of new Set(data.questionActivity[key].map(readCount))) {
            if (typeof number !== 'number' || number < 1 || number > 10_000) continue;
            const tally = questions.get(number) ?? { reached: 0, answered: 0 };
            tally[key] += 1;
            questions.set(number, tally);
          }
        }
      }
      if (!field) continue;
      if ((field === 'starts' || field === 'completions') && contains(typicalRange, time)) typicalTotals[field] += 1;

      const completedQuiz = complete && format === 'quiz' && data.countsOnly !== true;
      const duration = completedQuiz ? readSeconds(data.totalTimeMs) / 1000 || readSeconds(data.totalTimeSeconds) : 0;
      const grades = completedQuiz ? accuracyCounts(data.correctCount, data.answeredCount, data.wrongCount) : null;
      const targets: StudioReport['summary'][] = [];
      if (selected) {
        if (type === impressions || type === opened) hasReachTracking = true;
        if (field === 'starts' || field === 'completions') {
          countAttempt(devices, device, field);
          countAttempt(audiences, audience, field);
          countTimedAttempt(traffic, attemptTraffic, field, duration);
          countTimedAttempt(followers, follower, field, duration);
        }
        targets.push(summary);
        const dailyRow = daily[Math.floor((time - range.from) / day)];
        if (dailyRow) targets.push(dailyRow);
        const content = item ?? { ...activity(), id: id.data, title: format === 'challenge' ? 'Competition' : 'Quiz',
          format: format ?? 'quiz', category: 'General', likes: 0, comments: 0, shares: 0, publishedAt: null, inCatalog: false };
        if (!item) items.set(id.data, content);
        targets.push(content);
      }
      if (contains(comparison, time)) targets.push(previous);
      for (const target of targets) {
        target[field] += 1;
        if (duration) {
          target.seconds += duration;
          target.timedCompletions += 1;
        }
        if (grades) {
          target.gradedAnswers += grades.graded;
          target.correctAnswers += grades.correct;
        }
      }
    }
  }

  await visit(mongoose.connection.db, from, to, false);
  if (historical) {
    const since = Math.max(from, historical.range.from);
    const until = Math.min(to, historical.range.to);
    if (since < until) await visit(historical.db, since, until, true);
  }

  const known = [...learners.values()].filter(record => record.inRange);
  const firstRecorded = known.filter(record => record.first >= range.from).length;
  const fullDays = daily.filter(point => Date.parse(point.date) < today);
  const currentTotals = fullDays.reduce((totals, point) => ({
    starts: totals.starts + point.starts, completions: totals.completions + point.completions,
  }), { starts: 0, completions: 0 });
  const growth = new Map<string, { quizId: string; title: string; newLearners: number; returnedLearners: number }>();
  for (const learner of acquisitions.values()) {
    if (!contains(range, learner.time) || (filters.contentId && filters.contentId !== learner.quizId)) continue;
    const item = items.get(learner.quizId);
    if (!item?.inCatalog || item.format !== 'quiz') continue;
    const counts = growth.get(learner.quizId) ?? {
      quizId: learner.quizId, title: item.title, newLearners: 0, returnedLearners: 0,
    };
    counts.newLearners += 1;
    if (learner.returned) counts.returnedLearners += 1;
    growth.set(learner.quizId, counts);
  }
  return {
    range: publicRange(range), comparison: publicRange(comparison),
    history: historical ? publicRange(historical.range) : null,
    summary, previous, daily, recent,
    attemptSegments: {
      applied: segmented,
      devices: [...devices].map(([segment, counts]) => ({ segment, ...counts })),
      audiences: [...audiences].map(([segment, counts]) => ({ segment, ...counts })),
      followers: [...followers].map(([segment, counts]) => ({ segment, ...counts })),
    },
    traffic: { selection: filters.source, attempts: [...traffic].map(([source, counts]) => ({ source, ...counts })) },
    typicalPerformance: typicalTotals.starts || typicalTotals.completions ? {
      range: publicRange(typicalRange),
      historical: averagePerDay(typicalTotals, 28),
      current: fullDays.length ? averagePerDay(currentTotals, fullDays.length) : null,
    } : null,
    items: [...items.values()].filter(item =>
      (filters.format === 'all' || item.format === filters.format) && (!filters.contentId || item.id === filters.contentId),
    ).sort((a, b) => b.starts - a.starts || a.title.localeCompare(b.title)),
    catalogAvailable: catalog !== null, publication, hasReachTracking, socialActivityAvailable,
    ...(filters.contentId && catalog ? {
      retentionCatalog: catalog.filter(item => item.retentionEligible && item.id !== filters.contentId)
        .map(({ id, title, category }) => ({ id, title, category })),
    } : {}),
    audience: known.length ? {
      known: known.length, firstRecorded, returning: known.length - firstRecorded,
      occasional: known.filter(record => record.first < range.from && record.months.size >= 1 && record.months.size < 6).length,
      regular: known.filter(record => record.first < range.from && record.months.size >= 6).length,
      activeHours: breakdown(hours),
    } : null,
    audienceActivity: {
      range: publicRange(activityRange),
      weekdays: activityAttempts.size ? weeklyActivity : [],
      hours: activityAttempts.size ? hourlyActivity : [],
    },
    audienceGrowth: [...growth.values()].filter(row => row.returnedLearners >= 5)
      .sort((a, b) => b.returnedLearners - a.returnedLearners || b.newLearners - a.newLearners ||
        a.title.localeCompare(b.title) || a.quizId.localeCompare(b.quizId)).slice(0, 12),
    reach: { sources: breakdown(sources), searches: breakdown(new Map([...searches].filter(([topic]) =>
      (searchViewers.get(topic)?.size ?? 0) >= searchPrivacyMinimum,
    ))) },
    questionSamples,
    funnel: [...questions].sort((a, b) => a[0] - b[0]).map(([question, tally]) => ({ question, ...tally })),
  };
}
