import type { RequestHandler } from 'express';
import { z } from 'zod';
import env from '../config/env.js';
import { readToken } from './auth.middleware.js';
import { AppError } from './error.middleware.js';

const identityResponse = z.object({
  success: z.literal(true),
  data: z.object({
    user: z.object({
      _id: z.string().regex(/^[a-f\d]{24}$/i),
      role: z.string().min(1),
    }),
  }),
});

export const requireActiveSession: RequestHandler = async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const token = readToken(req);
  if (!req.user || !token) {
    next(new AppError('Not authenticated. Please log in.', 401));
    return;
  }

  try {
    const response = await fetch(env.AUTH_SERVICE_URL + '/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    });
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      next(new AppError('Invalid or expired session.', 401));
      return;
    }
    if (!response.ok) {
      await response.body?.cancel();
      next(new AppError('Session verification is unavailable.', 503));
      return;
    }

    const identity = identityResponse.safeParse(await response.json());
    if (!identity.success || identity.data.data.user._id !== req.user.id) {
      next(new AppError('Session verification is unavailable.', 503));
      return;
    }
    req.user.role = identity.data.data.user.role;
  } catch {
    next(new AppError('Session verification is unavailable.', 503));
    return;
  }
  next();
};
