import { AppError } from './error.middleware.js';
import type { MediaHandler } from '../utils/requestValues.js';

const windows = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 120;
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of windows) if (entry.resetAt <= now) windows.delete(key);
}, WINDOW_MS);
cleanup.unref?.();

export const limitAssetAccess: MediaHandler = (req, res, next) => {
  const key = `${req.user?.id || 'anonymous'}:${req.params.id}:${req.path.endsWith('/access') ? 'grant' : 'stream'}`;
  const now = Date.now();
  const entry = windows.get(key);
  const current = entry && entry.resetAt > now ? entry : { count: 0, resetAt: now + WINDOW_MS };
  current.count += 1;
  windows.set(key, current);
  res.set('RateLimit-Limit', String(MAX_REQUESTS));
  res.set('RateLimit-Remaining', String(Math.max(0, MAX_REQUESTS - current.count)));
  if (current.count > MAX_REQUESTS) {
    res.set('Retry-After', String(Math.ceil((current.resetAt - now) / 1000)));
    return next(new AppError('Asset access rate limit reached', 429));
  }
  next();
};
