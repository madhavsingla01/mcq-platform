import { delegatedAccount } from './integrationDelegation.js';
/**
 * JWT Authentication middleware.
 * Reads tokens from httpOnly cookies.
 */

import { verifySessionToken, isCurrentSession } from '../utils/sessionToken.js';
import crypto from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { AppError } from './error.middleware.js';
import env from '../config/env.js';
import User, { type UserDocument } from '../models/User.model.js';
import { cookiesFrom } from '../utils/requestValues.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: UserDocument;
    authSessionId?: string;
    integrationActorId?: string;
  }
}

type QuizMiddleware = RequestHandler<ParamsDictionary, unknown, unknown>;

function accessToken(req: Request) {
  const token = cookiesFrom(req).accessToken;
  if (token) return token;
  const authorization = req.get('authorization');
  return authorization?.startsWith('Bearer ') ? authorization.split(' ')[1] : undefined;
}

/**
 * Protect routes — require valid JWT.
 */
export const protect: QuizMiddleware = async (req, _res, next) => {
  try {
    const delegatedUserId = delegatedAccount(req);
    if (delegatedUserId !== undefined) {
      if (!delegatedUserId) return next(new AppError('Invalid integration authorization', 401));
      const actor = await User.findById(delegatedUserId).select('-password -refreshToken');
      if (!actor || actor.isDeleted || actor.isActive === false || actor.isSuspended) {
        return next(new AppError('Invalid integration authorization', 401));
      }
      req.user = actor;
      req.integrationActorId = delegatedUserId;
      return next();
    }
    const token = accessToken(req);

    if (!token) {
      return next(new AppError('Not authenticated. Please log in.', 401));
    }

    const decoded = verifySessionToken(token, env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password -refreshToken +sessions');

    if (!user || user.isDeleted || user.isActive === false) {
      return next(new AppError('User no longer exists or account has been deleted.', 401));
    }

    if (user.isSuspended) {
      return next(new AppError(`Account is suspended: ${user.suspensionReason || 'Please contact platform administration.'}`, 403));
    }

    // Auto-backfill userCode for existing accounts if missing
    if (!user.userCode) {
      user.userCode = `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      user.save({ validateBeforeSave: false }).catch(() => {});
    }

    // Check token version to invalidate revoked sessions
    if (!isCurrentSession(user, decoded)) {
      return next(new AppError('Session invalidated. Please log in again.', 401));
    }

    if (decoded.sid !== undefined) req.authSessionId = decoded.sid;
    user.set('sessions', undefined);
    req.user = user;
    next();
  } catch {
    return next(new AppError('Invalid or expired token.', 401));
  }
};

/**
 * Optional auth — attach user if token exists, but don't block.
 * Used for routes that work for both guests and authenticated users.
 */
export const optionalAuth: QuizMiddleware = async (req, _res, next) => {
  try {
    const token = accessToken(req);

    if (!token) {
      return next();
    }

    const decoded = verifySessionToken(token, env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password -refreshToken +sessions');

    if (user && !user.isDeleted && user.isActive !== false && !user.isSuspended &&
        isCurrentSession(user, decoded)) {
      user.set('sessions', undefined);
      req.user = user;
    }

    return next();
  } catch {
    // If the access token is expired or invalid, we simply proceed as a guest.
    // We shouldn't throw a 401 for optional routes, otherwise it breaks guest access
    // when an old cookie is present.
    return next();
  }
};

/**
 * Role-based access control.
 * @param  {...string} roles - Allowed roles
 */
export const restrictTo = (...roles: string[]): QuizMiddleware => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action.', 403));
    }
    next();
  };
};

export default { protect, optionalAuth, restrictTo };
