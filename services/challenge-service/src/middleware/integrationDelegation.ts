import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { AppError } from './error.middleware.js';
import { isRecord } from '../utils/requestValues.js';

const header = 'x-internal-quizfocus-delegation';
type DelegationRequest = Request<ParamsDictionary, unknown, unknown>;

function configuredSecret() {
  const secret = process.env.INTEGRATION_DELEGATION_SECRET;
  return secret && Buffer.byteLength(secret) >= 32 && secret !== process.env.JWT_SECRET ? secret : undefined;
}

export function delegateMediaValidation(userId: string) {
  const secret = configuredSecret();
  if (!secret) throw new AppError('Question media validation is temporarily unavailable', 503);
  const payload = Buffer.from(JSON.stringify({
    userId, method: 'POST', target: '/api/v1/quiz/media-validation', expires: Math.floor(Date.now() / 1000) + 20,
  })).toString('base64url');
  return { [header]: payload + '.' + createHmac('sha256', secret).update(payload).digest('base64url') };
}

function permits(req: DelegationRequest) {
  const pathname = req.originalUrl.split('?', 1)[0] ?? '';
  const method = req.method;
  if (method === 'POST' && pathname === '/api/v1/challenges') {
    return req.query.scope === 'integration' && isRecord(req.body) && req.body.isDraft === true;
  }
  return method === 'POST' && /^\/api\/v1\/challenges\/drafts\/[a-f\d]{24}\/validate$/i.test(pathname);
}

export function delegatedAccount(req: DelegationRequest) {
  const value = req.get(header);
  if (value === undefined) return undefined;
  const secret = configuredSecret();
  if (!secret || !permits(req)) return null;
  if (!/^[a-zA-Z0-9_-]{1,2048}\.[a-zA-Z0-9_-]{43}$/.test(value)) return null;
  const [payload, signature] = value.split('.');
  if (!payload || !signature) return null;
  const expected = createHmac('sha256', secret).update(payload).digest();
  const provided = Buffer.from(signature, 'base64url');
  if (provided.length !== expected.length || !timingSafeEqual(expected, provided)) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!isRecord(claims)) return null;
    const now = Math.floor(Date.now() / 1000);
    if (claims.method !== req.method || claims.target !== req.originalUrl ||
        typeof claims.expires !== 'number' || !Number.isInteger(claims.expires) || claims.expires <= now || claims.expires > now + 21 ||
        typeof claims.userId !== 'string' || !/^[a-f\d]{24}$/i.test(claims.userId)) return null;
    return claims.userId;
  } catch {
    return null;
  }
}
