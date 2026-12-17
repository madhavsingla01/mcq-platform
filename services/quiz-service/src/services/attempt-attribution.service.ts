import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import env from '../config/env.js';

const audience = 'quizfocus-attempt-attribution-v1';
const key = createHmac('sha256', env.JWT_SECRET).update(audience).digest();

export function attemptAttribution(viewerId: string, quizId: string, source: 'search' | 'explore') {
  return jwt.sign({ quizId, source }, key, {
    algorithm: 'HS256', subject: viewerId, audience, issuer: 'quiz-service', expiresIn: '10m',
  });
}
