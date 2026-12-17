/**
 * Rate limiting middleware.
 * Simple in-memory implementation, upgradeable to Redis.
 */

import type { Request, RequestHandler, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { AppError } from './error.middleware.js';
import { isRecord } from '../utils/requestValues.js';

type RateLimitRequest = Request<ParamsDictionary, unknown, unknown>;
interface RateLimitOptions {
  windowMs?: number;
  max?: number;
  message?: string;
  keyPrefix?: string;
  keyGenerator?: (req: RateLimitRequest) => string;
}
interface RateLimitWindow {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitWindow>();
let cleanupStarted = false;

const startCleanupWorker = () => {
  if (cleanupStarted) return;
  cleanupStarted = true;

  setInterval(() => {
    const now = Date.now();
    for (const [key, data] of rateLimitStore) {
      if (now > data.resetAt) {
        rateLimitStore.delete(key);
      }
    }
  }, 60 * 1000).unref();
};

const defaultKeyGenerator = (req: RateLimitRequest) => {
  return req.ip || req.socket?.remoteAddress || 'unknown';
};
const authRoute = (req: RateLimitRequest) => {
  const route: unknown = req.route;
  return isRecord(route) && typeof route.path === 'string' ? route.path : req.path;
};

const setRateLimitHeaders = (res: Response, { limit, remaining, resetAt }: {
  limit: number;
  remaining: number;
  resetAt: number;
}) => {
  res.set('RateLimit-Limit', String(limit));
  res.set('RateLimit-Remaining', String(Math.max(remaining, 0)));
  res.set('RateLimit-Reset', String(Math.ceil(resetAt / 1000)));
};

/**
 * Create a rate limiter.
 */
export const rateLimit = (options: RateLimitOptions = {}): RequestHandler<ParamsDictionary, unknown, unknown> => {
  const {
    windowMs = 15 * 60 * 1000, // 15 minutes
    max = 100,
    message = 'Too many requests, please try again later.',
    keyPrefix = 'global',
    keyGenerator = defaultKeyGenerator,
  } = options;

  startCleanupWorker();

  return (req, res, next) => {
    const key = `${keyPrefix}:${keyGenerator(req)}`;
    const now = Date.now();
    const data = rateLimitStore.get(key);

    if (!data || now > data.resetAt) {
      const resetAt = now + windowMs;
      rateLimitStore.set(key, { count: 1, resetAt });
      setRateLimitHeaders(res, { limit: max, remaining: max - 1, resetAt });
      return next();
    }

    setRateLimitHeaders(res, { limit: max, remaining: max - data.count, resetAt: data.resetAt });

    if (data.count >= max) {
      res.set('Retry-After', String(Math.ceil((data.resetAt - now) / 1000)));
      return next(new AppError(message, 429));
    }

    data.count++;
    setRateLimitHeaders(res, { limit: max, remaining: max - data.count, resetAt: data.resetAt });
    next();
  };
};

/**
 * Strict rate limit for auth endpoints.
 */
export const authRateLimit = rateLimit({
  keyPrefix: 'auth',
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 1000 : 50,
  keyGenerator: (req) => {
    const ip = defaultKeyGenerator(req);
    const route = authRoute(req);
    const body = isRecord(req.body) ? req.body : {};
    const rawId = ['/login', '/register', '/password-reset/request', '/password-reset/confirm'].includes(route)
      ? (body.email ?? body.identifier)
      : req.user?._id.toString();
    const identifier = (rawId && typeof rawId === 'string')
      ? `:${rawId.trim().slice(0, 320).toLowerCase()}`
      : '';
    return `${route}:${ip}${identifier}`;
  },
  message: 'Too many authentication attempts. Please try again in 15 minutes.',
});

export const authAddressLimit = rateLimit({
  keyPrefix: 'auth-address',
  max: process.env.NODE_ENV === 'test' ? 2000 : 150,
  keyGenerator: (req) => `${authRoute(req)}:${defaultKeyGenerator(req)}`,
  message: 'Too many authentication attempts. Please try again in 15 minutes.',
});

/**
 * Upload rate limit.
 */
export const uploadRateLimit = rateLimit({
  keyPrefix: 'upload',
  windowMs: 60 * 60 * 1000,
  max: 50,
  message: 'Upload limit reached. Please try again later.',
});

/**
 * Global API rate limiter.
 */
export const apiRateLimiter = rateLimit({
  keyPrefix: 'api',
  windowMs: 15 * 60 * 1000,
  max: 600,
  message: 'API rate limit exceeded. Please wait a few moments before trying again.',
});

export default { rateLimit, authRateLimit, uploadRateLimit, apiRateLimiter };
