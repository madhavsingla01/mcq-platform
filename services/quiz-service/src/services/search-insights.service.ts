import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import env from '../config/env.js';
import type { QuizId } from '../domain/repositories/IQuizRepository.js';
import { OutboxEvent, stageOutboxEvent } from './outbox/outbox.service.js';

const topics = new Map([
  ['math', 'Mathematics'], ['maths', 'Mathematics'], ['mathematics', 'Mathematics'],
  ['algebra', 'Algebra'], ['geometry', 'Geometry'], ['calculus', 'Calculus'],
  ['science', 'Science'], ['physics', 'Physics'], ['chemistry', 'Chemistry'],
  ['biology', 'Biology'], ['history', 'History'], ['geography', 'Geography'],
  ['technology', 'Technology'], ['coding', 'Programming'], ['programming', 'Programming'],
  ['computer science', 'Computer science'], ['javascript', 'JavaScript'],
  ['python', 'Python'], ['sql', 'SQL'], ['algorithms', 'Algorithms'],
  ['english', 'English'], ['grammar', 'Grammar'], ['economics', 'Economics'],
  ['business', 'Business'], ['general knowledge', 'General knowledge'],
]);
const allowedTopics = new Set(topics.values());
const tokenBody = z.object({
  topic: z.string().refine(value => allowedTopics.has(value)).optional(),
  resultIds: z.array(z.string().regex(/^[\da-f]{24}$/i)).max(30),
  expires: z.int().positive(),
});

function sign(scope: string, value: string) {
  return createHmac('sha256', env.JWT_SECRET).update(scope).update('\0').update(value).digest();
}

export function createSearchInsightToken(query: string, resultIds: readonly string[], viewerId: string | null | undefined) {
  const topic = topics.get(query.normalize('NFKC').toLowerCase().trim().replace(/^#/, '').replace(/\s+/g, ' '));
  if (!viewerId || (!topic && !resultIds.length)) return undefined;
  const body = Buffer.from(JSON.stringify({ topic, resultIds: resultIds.slice(0, 30), expires: Date.now() + 300_000 })).toString('base64url');
  return { proof: body + '.' + sign('studio-search-token/' + viewerId, body).toString('base64url'), hasTopic: Boolean(topic) };
}

export function readSearchInsightToken(token: unknown, viewerId: string) {
  const match = typeof token === 'string' && /^([A-Za-z0-9_-]{1,1500})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return null;
  const [, body, encodedSignature] = match;
  if (!body || !encodedSignature) return null;
  const signature = Buffer.from(encodedSignature, 'base64url');
  const expected = sign('studio-search-token/' + viewerId, body);
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null;
  try {
    const parsed = tokenBody.safeParse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')));
    return parsed.success && parsed.data.expires > Date.now() ? parsed.data : null;
  } catch {
    return null;
  }
}

function searchEventId(scope: string, viewerId: string, timestamp: Date) {
  const bytes = sign('studio-search-event/' + scope, viewerId + '/' + timestamp.toISOString().slice(0, 10)).subarray(0, 16);
  bytes.writeUInt8((bytes.readUInt8(6) & 15) | 128, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 63) | 128, 8);
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

interface SearchInsightInput {
  insight: z.infer<typeof tokenBody>;
  viewerId: string;
  quiz?: { _id: QuizId; uploader?: QuizId | null; isChallenge?: boolean };
}

export async function stageSearchInsight({ insight, viewerId, quiz }: SearchInsightInput) {
  const { topic, resultIds } = insight;
  if (!topic && !quiz) return false;
  const time = new Date();
  const creatorId = quiz ? String(quiz.uploader) : undefined;
  const quizId = quiz ? String(quiz._id) : undefined;
  // Different scopes prevent a direct match between platform demand and creator-attributed opens.
  const visibilityScope = creatorId ? 'creator/' + creatorId : 'platform';
  const scope = `${visibilityScope}/${topic ?? 'unclassified'}`;
  const topicFields = topic ? { topic, cohortKey: sign('studio-search-cohort/' + scope, viewerId).toString('base64url') } : {};
  const eventId = searchEventId(quizId ? `${scope}/${quizId}` : scope, viewerId, time);
  if (await OutboxEvent.exists({ eventId })) return true;
  return Boolean(await stageOutboxEvent({
    eventId,
    eventType: quiz ? 'quiz.search.result-opened.v1' : 'quiz.search.topic-demand.v1',
    data: quiz
      ? { quizId, creatorId, isChallenge: Boolean(quiz.isChallenge), sourceType: 'search', ...topicFields }
      : { foundResults: resultIds.length > 0, ...topicFields },
  }));
}
