import { AppError } from '../../middleware/error.middleware.js';

export const utcDayMs = 86_400_000;

function parseDay(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
}

export function readStudioDateRange(from: unknown, to: unknown, now: number) {
  const start = parseDay(from);
  const last = parseDay(to);
  if (!Number.isFinite(start) || !Number.isFinite(last) ||
      last < start || last - start >= 366 * utcDayMs || last > now) {
    throw new AppError('Choose a date range of up to 366 days ending today or earlier', 400);
  }
  return { start, cutoff: Math.min(last + utcDayMs, now) };
}
