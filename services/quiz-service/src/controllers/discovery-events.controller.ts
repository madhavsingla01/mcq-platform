import { createHmac } from 'node:crypto';
import { z } from 'zod';
import type { Request, Response } from 'express';
import env from '../config/env.js';
import { AppError } from '../middleware/error.middleware.js';
import Quiz from '../models/Quiz.model.js';
import { isRecord } from '../utils/requestValues.js';
import { attemptAttribution } from '../services/attempt-attribution.service.js';
import { OutboxEvent, stageOutboxEvent } from '../services/outbox/outbox.service.js';

const kind = z.enum(['impression', 'opened']);
const catalogQuery = z.strictObject({
  ids: z.string().max(2499).transform(value => value.split(','))
    .pipe(z.array(z.string().regex(/^[a-f\d]{24}$/i)).min(1).max(100)),
});
const publicExploreFilter = {
  $or: [{ visibility: 'public' }, { visibility: null, isPublic: true }],
  'metadata.savedAsDraft': { $ne: true },
  isRestricted: { $ne: true },
  accessType: { $ne: 'invite_only' },
  challengeStatus: { $nin: ['draft', 'publishing'] },
};

type DiscoveryRequest = Request<Record<string, string>, unknown, unknown>;

export async function readPublicDiscoveryCatalog(req: DiscoveryRequest, res: Response) {
  if (!req.user) throw new AppError('Authentication required', 401);
  const query = catalogQuery.safeParse(req.query);
  if (!query.success) return res.status(400).json({ success: false, message: 'Provide up to 100 quiz IDs' });
  const rows = await Quiz.find({
    ...publicExploreFilter,
    _id: { $in: query.data.ids },
    uploader: { $exists: true, $nin: [null, req.user._id] },
    isChallenge: { $ne: true },
    contentKind: { $in: ['quiz', null] },
  }).select('_id title category createdAt publishedAt').lean().maxTimeMS(2000);

  const data = rows.flatMap(quiz => quiz.createdAt instanceof Date && Number.isFinite(quiz.createdAt.getTime()) ? [{
    quizId: String(quiz._id), title: quiz.title,
    category: quiz.category || 'General', createdAt: quiz.createdAt.toISOString(),
    publishedAt: quiz.publishedAt instanceof Date && Number.isFinite(quiz.publishedAt.getTime())
      ? quiz.publishedAt.toISOString() : null,
  }] : []);
  return res.set('Cache-Control', 'private, no-store').json({ success: true, data });
}

function eventId(quizId: string, viewerId: string, action: z.infer<typeof kind>) {
  const day = new Date().toISOString().slice(0, 10);
  const bytes = createHmac('sha256', env.JWT_SECRET)
    .update(`studio-explore-v1:${quizId}:${viewerId}:${day}:${action}`).digest().subarray(0, 16);
  bytes.writeUInt8((bytes.readUInt8(6) & 15) | 128, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 63) | 128, 8);
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function recordExploreActivity(req: DiscoveryRequest, res: Response) {
  if (!req.user) throw new AppError('Authentication required', 401);
  const body = isRecord(req.body) ? req.body : {};
  const action = kind.safeParse(body.kind);
  if (!action.success) return res.status(400).json({ success: false, message: 'Choose an Analytics activity' });
  const quiz = await Quiz.findOne({
    ...publicExploreFilter,
    _id: req.params.id,
  }).select('_id uploader isChallenge').lean();
  if (!quiz) return res.sendStatus(204);
  const quizId = String(quiz._id);
  const creatorId = String(quiz.uploader);
  const viewerId = String(req.user._id);
  if (creatorId === viewerId) return res.sendStatus(204);

  const id = eventId(quizId, viewerId, action.data);
  const respond = () => action.data === 'opened' && body.withAttribution === true && quiz.uploader
    ? res.set('Cache-Control', 'private, no-store').json({
        success: true, data: { attribution: attemptAttribution(viewerId, quizId, 'explore') },
      })
    : res.sendStatus(204);
  if (await OutboxEvent.exists({ eventId: id })) return respond();
  if (action.data === 'opened' && !await OutboxEvent.exists({ eventId: eventId(quizId, viewerId, 'impression') })) {
    return res.sendStatus(204);
  }
  const staged = await stageOutboxEvent({
    eventId: id,
    eventType: `quiz.discovery.${action.data}.v1`,
    data: { quizId, creatorId, isChallenge: Boolean(quiz.isChallenge), sourceType: 'explore' },
  });
  return staged ? respond() : res.sendStatus(204);
}
