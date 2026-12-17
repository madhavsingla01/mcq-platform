import type { Types } from 'mongoose';

export type QuestionActivity = {
  questionId?: Types.ObjectId;
  firstVisitedAt?: Date;
  lastVisitedAt?: Date;
  visitedAt?: Date;
  answeredAt?: Date;
  submittedAt?: Date;
  visitTimestamps?: Date[];
  submissionTimestamps?: Date[];
};

export type AttemptTimeline = {
  startedAt?: Date;
  completedAt?: Date;
  abandonedAt?: Date;
  status?: string;
  completed?: boolean;
};

export const dateValue = (value: unknown) => value instanceof Date ? value.getTime() : NaN;

function latestBefore(values: unknown[], start: number, end: number) {
  let latest = -Infinity;
  for (const value of values) {
    const time = dateValue(value);
    if (time >= start && time < end && time > latest) latest = time;
  }
  return latest;
}

export function observationWindow(attempt: AttemptTimeline, cutoff: number) {
  const start = dateValue(attempt.startedAt);
  const complete = dateValue(attempt.completedAt);
  const finished = (attempt.status === 'completed' || (attempt.status === undefined && attempt.completed === true)) &&
    complete >= start && complete < cutoff;
  const abandonedAt = dateValue(attempt.abandonedAt);
  const abandoned = !finished && abandonedAt >= start && abandonedAt < cutoff;
  const end = finished ? complete + 1 : abandoned ? abandonedAt + 1 : cutoff;
  return { start, end, finished, abandoned };
}

export function observedActivity(answer: QuestionActivity, start: number, end: number) {
  const answeredAt = latestBefore([
    answer.answeredAt, answer.submittedAt,
    ...(Array.isArray(answer.submissionTimestamps) ? answer.submissionTimestamps : []),
  ], start, end);
  const visitedAt = latestBefore([
    answer.firstVisitedAt, answer.lastVisitedAt, answer.visitedAt,
    ...(Array.isArray(answer.visitTimestamps) ? answer.visitTimestamps : []),
  ], start, end);
  const touched = Math.max(answeredAt, visitedAt);
  return Number.isFinite(touched) ? { touched, answered: Number.isFinite(answeredAt) } : null;
}
