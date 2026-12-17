import { delegatedAccount } from './integrationDelegation.js';
import { verifySessionToken, isCurrentSession } from '../utils/sessionToken.js';
import env from '../config/env.js';
import User from '../models/User.model.js';
import type { UserDocument } from '../models/User.model.js';
import type { Request, RequestHandler } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { AppError } from './error.middleware.js';
import { cookiesFrom } from '../utils/requestValues.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: UserDocument;
    authSessionId?: string;
    integrationActorId?: string;
  }
}

type ChallengeMiddleware = RequestHandler<ParamsDictionary, unknown, unknown>;

function accessToken(req: Request) {
  const token = cookiesFrom(req).accessToken;
  if (token) return token;
  const authorization = req.get('authorization');
  return authorization?.startsWith('Bearer ') ? authorization.split(' ')[1] : undefined;
}

export const protect: ChallengeMiddleware = async (req, _res, next) => {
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
      return next(new AppError('Authentication required. Please log in.', 401));
    }

    const decoded = verifySessionToken(token, env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password -refreshToken +sessions');

    if (!user || user.isDeleted || user.isActive === false) {
      return next(new AppError('User account not found or has been deactivated.', 401));
    }

    if (user.isSuspended) {
      return next(new AppError(`Account is suspended: ${user.suspensionReason || 'Contact support'}`, 403));
    }

    if (!isCurrentSession(user, decoded)) {
      return next(new AppError('Session has been revoked. Please log in again.', 401));
    }

    if (decoded.sid !== undefined) req.authSessionId = decoded.sid;
    user.set('sessions', undefined);
    req.user = user;
    next();
  } catch {
    return next(new AppError('Invalid or expired authentication session.', 401));
  }
};

export const optionalAuth: ChallengeMiddleware = async (req, _res, next) => {
  try {
    const token = accessToken(req);
    if (token) {
      const decoded = verifySessionToken(token, env.JWT_SECRET);
      const user = await User.findById(decoded.id).select('-password -refreshToken +sessions');
      if (user && !user.isDeleted && user.isActive !== false && !user.isSuspended &&
          isCurrentSession(user, decoded)) {
        user.set('sessions', undefined);
        req.user = user;
      }
    }
  } catch {}
  next();
};
