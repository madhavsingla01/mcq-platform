import type { UserDocument, UserFields } from '../models/User.model.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: UserDocument;
    authSessionId?: string | undefined;
    activeSessions?: NonNullable<UserFields['sessions']>;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function cookiesFrom(request: { cookies?: unknown }): Record<string, unknown> {
  return isRecord(request.cookies) ? request.cookies : {};
}
