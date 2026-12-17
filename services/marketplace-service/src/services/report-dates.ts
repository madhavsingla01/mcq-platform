import { AppError } from '../middleware/error.middleware.js';

const dayMs = 86_400_000;
function utcDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
}

export function readReportDates(from: unknown, to: unknown) {
  const start = utcDate(from);
  const last = utcDate(to);
  if (!Number.isFinite(start) || !Number.isFinite(last) || last < start ||
      last - start >= 366 * dayMs || last > Date.now()) {
    throw new AppError('Choose a date range of up to 366 days ending today or earlier', 400);
  }
  return { start: new Date(start), end: new Date(last + dayMs), range: {
    from: new Date(start).toISOString().slice(0, 10), to: new Date(last).toISOString().slice(0, 10),
  } };
}
