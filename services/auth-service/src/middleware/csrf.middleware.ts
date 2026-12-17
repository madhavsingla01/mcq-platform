import crypto from 'node:crypto';
import type { CookieOptions, RequestHandler, Response } from 'express';
import env from '../config/env.js';
import { cookiesFrom } from '../utils/requestValues.js';
import { AppError } from './error.middleware.js';

export const CSRF_COOKIE_NAME = 'csrfToken';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const EXEMPT_UNSAFE_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/password-reset/request',
  '/api/v1/auth/password-reset/confirm',
]);
const TOKEN_BYTES = 32;

const csrfCookieOptions: CookieOptions = {
  httpOnly: false,
  secure: env.isProd,
  sameSite: env.isProd ? 'none' : 'lax',
  path: '/',
};

const timingSafeStringEqual = (left: string, right: string) => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

export const createCsrfToken = () => crypto.randomBytes(TOKEN_BYTES).toString('hex');

export const setCsrfCookie = (res: Response, token = createCsrfToken()) => {
  res.cookie(CSRF_COOKIE_NAME, token, { ...csrfCookieOptions, maxAge: 7 * 24 * 60 * 60 * 1000 });
  return token;
};

export const clearCsrfCookie = (res: Response) => {
  res.clearCookie(CSRF_COOKIE_NAME, csrfCookieOptions);
};

export const csrfProtection: RequestHandler = (req, res, next) => {
  const origin = req.get('origin');
  const bootstrap = req.path === '/api/v1/auth/bootstrap';
  if ((!SAFE_METHODS.has(req.method) || bootstrap) &&
      (origin ? !env.CLIENT_URL.includes(origin) : req.get('sec-fetch-site') === 'cross-site')) {
    return next(new AppError('Request origin is not allowed', 403));
  }
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  if (EXEMPT_UNSAFE_PATHS.has(req.path)) {
    return next();
  }

  const cookies = cookiesFrom(req);
  const hasAuthCookie = Boolean(cookies.accessToken || cookies.refreshToken || cookies.registrationToken);
  if (!hasAuthCookie) {
    return next();
  }

  const cookieToken = cookies[CSRF_COOKIE_NAME];
  const headerToken = req.get(CSRF_HEADER_NAME);

  if (typeof cookieToken !== 'string' || !cookieToken || !headerToken || !timingSafeStringEqual(cookieToken, headerToken)) {
    return next(new AppError('Invalid CSRF token', 403));
  }

  next();
};

export default {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  clearCsrfCookie,
  createCsrfToken,
  csrfProtection,
  setCsrfCookie,
};
