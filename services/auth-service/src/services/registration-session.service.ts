import jwt from 'jsonwebtoken';
import type { CookieOptions, Request, Response } from 'express';
import type { Types } from 'mongoose';
import env from '../config/env.js';
import { AppError } from '../middleware/error.middleware.js';
import { setCsrfCookie } from '../middleware/csrf.middleware.js';
import { cookiesFrom, isRecord } from '../utils/requestValues.js';

const cookieName = 'registrationToken';
const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.isProd,
  sameSite: env.isProd ? 'none' : 'lax',
  path: '/',
};
const lifetimeMs = 24 * 60 * 60 * 1000;

export function issueRegistrationSession(user: { _id: Types.ObjectId | string }, req: Request, res: Response) {
  const token = jwt.sign(
    { id: String(user._id), scope: 'registration_verification' },
    env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '24h' },
  );
  res.cookie(cookieName, token, { ...cookieOptions, maxAge: lifetimeMs });
  const csrfToken = cookiesFrom(req).csrfToken;
  setCsrfCookie(res, typeof csrfToken === 'string' && /^[a-f\d]{64}$/i.test(csrfToken) ? csrfToken : undefined);
}

export function clearRegistrationSession(res: Response) {
  res.clearCookie(cookieName, cookieOptions);
}

export function readRegistrationAccountId(req: Request) {
  const token = cookiesFrom(req)[cookieName];
  if (typeof token !== 'string' || !token) throw new AppError('Registration verification session expired. Sign in to continue.', 401);

  let claims: unknown;
  try {
    claims = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw new AppError('Registration verification session expired. Sign in to continue.', 401);
  }
  const allowedClaims = new Set(['id', 'scope', 'iat', 'exp']);
  if (!isRecord(claims) ||
      Object.keys(claims).some(key => !allowedClaims.has(key)) ||
      typeof claims.id !== 'string' || !/^[a-f\d]{24}$/i.test(claims.id) ||
      claims.scope !== 'registration_verification' ||
      typeof claims.exp !== 'number' || !Number.isSafeInteger(claims.exp) ||
      typeof claims.iat !== 'number' || !Number.isSafeInteger(claims.iat)) {
    throw new AppError('Invalid registration verification session.', 401);
  }
  return claims.id;
}
