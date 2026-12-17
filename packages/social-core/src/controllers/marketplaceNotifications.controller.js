import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { MarketplaceNotificationEvent } from '@quizfocus/contracts/v1/marketplace.js';
import env from '../config/env.js';
import Notification from '../models/Notification.model.js';
import User from '../models/User.model.js';

export async function receiveMarketplaceNotification(req, res) {
  const key = env.MARKETPLACE_NOTIFICATION_SIGNING_KEY;
  if (!key || Buffer.byteLength(key) < 32 || key === env.JWT_SECRET) return res.status(503).json({ success: false, message: 'Notification delivery is not configured' });
  try {
    const claims = jwt.verify((req.get('authorization') || '').replace(/^Bearer /, ''), key, {
      algorithms: ['HS256'], issuer: 'quizfocus-marketplace-service', audience: 'quizfocus-social-events', maxAge: '30s',
    });
    if (!claims || typeof claims !== 'object' || claims.scope !== 'marketplace-notifications' ||
      claims.requestHash !== createHash('sha256').update(JSON.stringify(req.body)).digest('hex')) throw new Error('Invalid service scope');
  } catch { return res.status(401).json({ success: false, message: 'Invalid notification service authorization' }); }
  const parsed = MarketplaceNotificationEvent.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: 'Invalid Marketplace notification' });
  const event = parsed.data;
  const fingerprint = createHash('sha256').update(JSON.stringify(event)).digest('hex');
  try {
    const previous = await Notification.findOne({ sourceEventId: event.eventId }).select('sourceDigest').lean();
    if (previous) return res.status(previous.sourceDigest === fingerprint ? 200 : 409).json({ success: previous.sourceDigest === fingerprint });
    const recipient = await User.exists({ _id: event.data.recipientId, isDeleted: { $ne: true } });
    // A deleted account is a terminal delivery, without creating an orphan notification.
    if (!recipient) return res.status(200).json({ success: true });
    const moderation = event.eventType === 'marketplace.moderation.v1';
    const seller = event.eventType === 'marketplace.seller.v1';
    const metadata = seller ? { applicationId: event.data.applicationId, subjectType: event.data.subjectType, action: event.data.action,
      revision: event.data.revision }
      : moderation
      ? { subjectId: event.data.subjectId, subjectType: event.data.subjectType, title: event.data.title,
        decision: event.data.decision, notes: event.data.notes }
      : { listingId: event.data.listingId, orderId: event.data.orderId, title: event.data.title, role: event.data.role,
        decision: event.data.decision, amountMinor: event.data.amountMinor, currency: event.data.currency, mode: event.data.mode };
    await Notification.updateOne({ sourceEventId: event.eventId }, { $setOnInsert: {
      sourceEventId: event.eventId, sourceDigest: fingerprint, recipient: event.data.recipientId,
      actor: moderation ? event.data.actorId : event.data.recipientId,
      verb: seller ? 'marketplace_seller' : moderation ? 'marketplace_moderation' : 'marketplace_commerce', quiz: null, comment: null, readAt: null, createdAt: new Date(event.timestamp),
      metadata,
    } }, { upsert: true, runValidators: true, timestamps: false });
    const stored = await Notification.findOne({ sourceEventId: event.eventId }).select('sourceDigest').lean();
    if (stored?.sourceDigest !== fingerprint) return res.status(409).json({ success: false });
    return res.set('Cache-Control', 'no-store').json({ success: true });
  } catch (error) {
    if (error?.code === 11000) {
      try {
        const stored = await Notification.findOne({ sourceEventId: event.eventId }).select('sourceDigest').lean();
        if (stored?.sourceDigest === fingerprint) return res.status(200).json({ success: true });
        return res.status(409).json({ success: false });
      } catch { /* Retry after a temporary storage failure. */ }
    }
    return res.status(503).json({ success: false, message: 'Notification delivery is unavailable' });
  }
}
