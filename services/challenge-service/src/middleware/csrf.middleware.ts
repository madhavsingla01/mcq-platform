import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import { AppError } from './error.middleware.js';
import { cookiesFrom } from '../utils/requestValues.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const safeEqual = (left: unknown, right: string | undefined) => {
  if (typeof left !== 'string' || !left || !right) return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

export const csrfProtection: RequestHandler = (req, _res, next) => {
  const cookies = cookiesFrom(req);
  if (SAFE_METHODS.has(req.method) || !cookies.accessToken) return next();

  if (!safeEqual(cookies.csrfToken, req.get('x-csrf-token'))) {
    return next(new AppError('Invalid CSRF token', 403));
  }

  return next();
};
