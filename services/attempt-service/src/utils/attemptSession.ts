import type { Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { isRecord } from './requestValues.js';

type SessionRequest = Pick<Request<ParamsDictionary, unknown, unknown>, 'get' | 'body' | 'query'>;

export function getRequestSessionId(req: SessionRequest): string | null {
  const bodySession = isRecord(req.body) ? req.body.sessionId : undefined;
  const session = req.get('x-quiz-session-id') || req.get('x-client-session-id') || bodySession || req.query?.sessionId;
  return typeof session === 'string' && session ? session : null;
}
