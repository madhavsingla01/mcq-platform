import { createHmac } from 'node:crypto';
import env from '../../config/env.js';
import { stageOutboxEvent } from '../outbox/outbox.service.js';
import { isPublicQuiz } from './activity.service.js';

export async function recordQuizEngagement({ quiz, actorId, kind, timestamp = new Date(), commentId }) {
  if (!isPublicQuiz(quiz) || !quiz.uploader) return;
  const creatorId = String(quiz.uploader._id ?? quiz.uploader);
  if (creatorId === String(actorId)) return;
  const quizId = String(quiz._id);
  // A comment is a unique action. Likes and shares count at most once per actor and UTC day.
  const action = kind === 'comment' ? String(commentId) : timestamp.toISOString().slice(0, 10);
  const hash = createHmac('sha256', env.JWT_SECRET)
    .update('quizfocus-studio-engagement-v1:')
    .update(JSON.stringify([kind, quizId, String(actorId), action]))
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x80;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  const eventId = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  await stageOutboxEvent({
    eventId,
    timestamp,
    eventType: 'quiz.social_engagement.v1',
    data: { quizId, creatorId, isChallenge: Boolean(quiz.isChallenge), kind },
  });
}
