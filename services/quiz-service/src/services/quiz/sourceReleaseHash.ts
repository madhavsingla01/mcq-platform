import { createHash } from 'node:crypto';
import type { QuizSourcePayload } from '@quizfocus/contracts/v1/quiz-source-release.js';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) return `{${Object.entries(value)
    .filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error('Invalid source release value');
  return encoded;
}
export function quizSourceHash(payload: QuizSourcePayload): string {
  return createHash('sha256').update(canonical(payload)).digest('hex');
}
export function quizReleaseId(hash: string): string { return hash.slice(0, 24); }
