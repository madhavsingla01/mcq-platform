import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import env from '../../config/env.js';

const audience = 'quizfocus-attempt-attribution-v1';
const key = createHmac('sha256', env.JWT_SECRET).update(audience).digest();

export function readAttemptSource(token: unknown, viewerId: string, quizId: string) {
  if (!viewerId || typeof token !== 'string' || token.length > 1024) return undefined;
  try {
    const claim = jwt.verify(token, key, {
      algorithms: ['HS256'], audience, issuer: 'quiz-service', subject: viewerId, maxAge: '10m',
    });
    if (typeof claim === 'string' || claim.quizId !== quizId) return undefined;
    if (claim.source === 'explore' || claim.source === 'search') return claim.source;
  } catch {
    // Invalid or expired attribution leaves the attempt unattributed.
  }
  return undefined;
}
