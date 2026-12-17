/**
 * JWT Authentication middleware.
 * Reads tokens from httpOnly cookies.
 */

import type { Request, RequestHandler } from 'express';
import { verifySessionToken, isCurrentSession } from '../utils/sessionToken.js';
import { cookiesFrom } from '../utils/requestValues.js';
import { AppError } from './error.middleware.js';
import env from '../config/env.js';
import User from '../models/User.model.js';
import type { UserDocument } from '../models/User.model.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: UserDocument;
    authSessionId?: string | undefined;
  }
}

function sessionToken(req: Request): unknown {
  const cookie = cookiesFrom(req).accessToken;
  if (cookie) return cookie;
  const authorization = req.headers.authorization;
  return authorization?.startsWith('Bearer ') ? authorization.split(' ')[1] : undefined;
}

export function requireAttemptActor(req: Pick<Request, 'user'>): UserDocument {
  if (!req.user) throw new AppError('Not authenticated. Please log in.', 401);
  return req.user;
}

/**
 * Protect routes — require valid JWT.
 */
export const protect: RequestHandler = async (req, _res, next) => {
  try {
    const token = sessionToken(req);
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

    // Check token version to invalidate revoked sessions
    if (!isCurrentSession(user, decoded)) {
      return next(new AppError('Session invalidated. Please log in again.', 401));
    }

    req.authSessionId = decoded.sid;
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
export const optionalAuth: RequestHandler = async (req, _res, next) => {
  try {
    const token = sessionToken(req);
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
export const restrictTo = (...roles: string[]): RequestHandler => {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action.', 403));
    }
    next();
  };
};

export default { protect, optionalAuth, restrictTo };
