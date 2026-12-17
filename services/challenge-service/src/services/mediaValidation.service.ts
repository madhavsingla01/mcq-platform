import type { Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { AppError } from '../middleware/error.middleware.js';
import { delegateMediaValidation } from '../middleware/integrationDelegation.js';
import { isRecord } from '../utils/requestValues.js';

function needsMediaValidation(value: unknown): boolean {
  return isRecord(value) && value.accessibilityMedia != null &&
    (!Array.isArray(value.accessibilityMedia) || value.accessibilityMedia.length > 0);
}

function quizOrigin(): URL {
  try {
    const origin = new URL(process.env.QUIZ_SERVICE_URL || 'http://127.0.0.1:5002');
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password ||
        origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Invalid origin');
    return origin;
  } catch {
    throw new AppError('Quiz service configuration is invalid', 503);
  }
}

// Quiz owns authoring accessibility policy; Challenge retains contest rules.
export async function validateChallengeMedia(
  req: Request<ParamsDictionary, unknown, unknown>, questions: unknown, draft: boolean,
): Promise<unknown> {
  if (!Array.isArray(questions) || !questions.some((q: unknown) => isRecord(q) &&
      (needsMediaValidation(q) || (Array.isArray(q.options) && q.options.some(needsMediaValidation))))) return questions;

  const url = new URL('/api/v1/quiz/media-validation', quizOrigin());
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const key of ['cookie', 'authorization', 'x-csrf-token', 'x-request-id']) {
    const value = req.get(key);
    if (value) headers.set(key, value);
  }
  if (req.integrationActorId) {
    for (const [key, value] of Object.entries(delegateMediaValidation(req.integrationActorId))) headers.set(key, value);
  }

  let response: globalThis.Response;
  try {
    response = await fetch(url, {
      method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ questions, draft }),
    });
  } catch {
    throw new AppError('Question media validation is temporarily unavailable', 503);
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = isRecord(body) && typeof body.message === 'string' ? body.message : 'Review question media before publishing';
    throw new AppError(message, response.status);
  }
  if (!isRecord(body) || !isRecord(body.data) || !Array.isArray(body.data.questions)) {
    throw new AppError('Question media validation returned an invalid response', 502);
  }
  return body.data.questions;
}
