import type { mongo } from 'mongoose';
import type { HistoricalAttemptEvent, HistoryWindow } from './attempt-history.js';

interface Counts {
  starts: number;
  completions: number;
  abandonments: number;
  participants: number;
  submissions: number;
}

const emptyCounts = (): Counts => ({ starts: 0, completions: 0, abandonments: 0, participants: 0, submissions: 0 });

export function attemptCountBaseline() {
  const quizzes = new Map<string, Counts>();
  const creators = new Map<string, Counts>();
  const challenges = new Map<string, Counts>();

  function increment(map: Map<string, Counts>, key: string, field: keyof Counts) {
    const counts = map.get(key) ?? emptyCounts();
    counts[field] += 1;
    map.set(key, counts);
  }

  return {
    quizzes,
    creators,
    challenges,
    record(event: HistoricalAttemptEvent) {
      const day = event.timestamp.slice(0, 10);
      const creator = `${day}/${event.data.creatorId}`;
      if (event.eventType === 'quiz.started.v1' || event.eventType === 'quiz.completed.v1' ||
          event.eventType === 'quiz.abandoned.v1') {
        const field = event.eventType === 'quiz.started.v1' ? 'starts'
          : event.eventType === 'quiz.completed.v1' ? 'completions' : 'abandonments';
        increment(quizzes, `${day}/${event.data.quizId}`, field);
        increment(creators, creator, field);
      } else {
        const field = event.eventType === 'challenge.participated.v1' ? 'participants' : 'submissions';
        increment(challenges, String(event.data.challengeId), field);
        increment(creators, creator, field);
      }
    },
  };
}

type Baseline = ReturnType<typeof attemptCountBaseline>;
type Fields = Partial<Record<keyof Counts, string>>;

async function compare(
  collection: mongo.Collection, filter: mongo.Filter<mongo.Document>, expected: Map<string, Counts>,
  idField: string, fields: Fields, daily = true,
) {
  const missing = new Map(expected);
  const mismatches: Array<{ key: string; expected: Counts; actual: Counts }> = [];
  let differingRows = 0;
  const check = (key: string, baseline: Counts, actual: Counts) => {
    if (Object.keys(fields).every(field => Reflect.get(baseline, field) === Reflect.get(actual, field))) return;
    differingRows += 1;
    if (mismatches.length < 20) mismatches.push({ key, expected: baseline, actual });
  };
  const projection = Object.fromEntries([idField, 'date', ...Object.values(fields)].map(key => [key, 1]));
  for await (const row of collection.find(filter, { projection, batchSize: 100 })) {
    const key = daily ? `${row.date}/${row[idField]}` : String(row[idField]);
    const actual = emptyCounts();
    for (const [field, name] of Object.entries(fields)) {
      const value: unknown = row[name];
      if (typeof value === 'number') Reflect.set(actual, field, value);
    }
    check(key, missing.get(key) ?? emptyCounts(), actual);
    missing.delete(key);
  }
  for (const [key, counts] of missing) check(key, counts, emptyCounts());
  return { differingRows, examples: mismatches };
}

export async function reconcileAttemptCounts(db: mongo.Db, baseline: Baseline, window: HistoryWindow, rebuilt = false) {
  const filter = { date: { $gte: window.from.toISOString().slice(0, 10), $lt: window.to.toISOString().slice(0, 10) } };
  const quizzes = await compare(db.collection('daily_quiz_metrics'), filter, baseline.quizzes, 'quizId', {
    starts: 'starts', completions: 'completions', abandonments: 'abandonments',
  });
  const creators = await compare(db.collection('daily_creator_metrics'), filter, baseline.creators, 'creatorId', {
    starts: 'totalStarts', completions: 'totalCompletions', abandonments: 'totalAbandonments',
    participants: 'challengeParticipants', submissions: 'totalSubmissions',
  });
  // Existing challenge rows are cumulative, so compare them only in the database built for this window.
  const challenges = rebuilt ? await compare(db.collection('daily_challenge_metrics'), {}, baseline.challenges, 'challengeId', {
    participants: 'totalParticipants', submissions: 'totalSubmissions',
  }, false) : undefined;
  return { quizzes, creators, ...(challenges ? { challenges } : {}) };
}
