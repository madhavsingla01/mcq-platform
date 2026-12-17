import { Router, type RequestHandler } from 'express';
import { MarketplaceRestrictionRequest, MarketplaceRestrictionResponse, MarketplaceRestrictionsResponse, MarketplaceCaseContextResponse,
  MarketplaceCaseNoticeInput, MarketplaceCaseNoticeResponse, MarketplaceAuditResponse } from '@quizfocus/contracts/v1/marketplace.js';
import mongoose from 'mongoose';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { protect } from '../middleware/auth.middleware.js';
import { assertMarketplacePermission, assertMarketplaceCaseNotice } from '../services/reviewer-permissions.service.js';
import { createModerationReceipt, flushModerationReceipts } from '../services/moderation-delivery.service.js';
import { OutboxEvent } from '../services/outbox.service.js';

type Listing = InstanceType<typeof MarketplaceListing>;
function dto(listing: Listing) {
  return { listingId: String(listing._id), title: listing.title, status: listing.status, version: listing.__v ?? 0,
    restriction: listing.restriction ? { state: listing.restriction.state, reason: listing.restriction.reason,
      category: listing.restriction.category, changedAt: listing.restriction.changedAt.toISOString() } : null };
}

export function restrictionRoutes(activeAccount: RequestHandler, mutationGuard: RequestHandler): Router {
  const router = Router();
  router.get('/audit', protect, activeAccount, catchAsync(async (req, res) => {
    await assertMarketplacePermission(req, 'view_audit_logs');
    const db = mongoose.connection.db;
    if (!db) throw new AppError('Marketplace unavailable', 503);
    const page = Math.min(10000, Math.max(1, Number.parseInt(String(req.query.page || 1), 10) || 1));
    const action = String(req.query.action || 'all');
    if (action.length > 80) throw new AppError('Invalid audit action filter', 400);
    const filter = action === 'all' ? {} : { action };
    const [records, total] = await Promise.all([db.collection('marketplaceauditlogs').find(filter).sort({ occurredAt: -1, _id: -1 }).skip((page - 1) * 25).limit(25).maxTimeMS(5000).toArray(),
      db.collection('marketplaceauditlogs').countDocuments(filter, { maxTimeMS: 5000 })]);
    const logs = records.map(row => ({ _id: String(row._id), actorId: String(row.actorId), actorName: 'Marketplace actor', action: row.action,
      targetType: row.listingId ? 'marketplace_listing' : 'organization',
      targetId: String(row.listingId || row.sellerId || (row.action === 'seller_identity_updated' ? row.actorId : '')), targetTitle: '',
      reason: typeof row.notes === 'string' ? row.notes : '', createdAt: row.occurredAt instanceof Date ? row.occurredAt.toISOString() : row.occurredAt, ipAddress: null,
      metadata: { ...(row.fromStatus === undefined ? {} : { fromStatus: row.fromStatus }), ...(row.toStatus === undefined ? {} : { toStatus: row.toStatus }),
        ...(row.revisionNumber === undefined || row.revisionNumber === null ? {} : { revisionNumber: row.revisionNumber }), ...(row.category ? { category: row.category } : {}), ...(row.caseId ? { caseId: row.caseId } : {}) },
    }));
    const result = MarketplaceAuditResponse.safeParse({ success: true, data: { logs, pagination: { page, limit: 25, total, totalPages: Math.ceil(total / 25), hasNext: page * 25 < total } } });
    if (!result.success) throw new AppError('Marketplace audit records could not be read', 502);
    res.set('Cache-Control', 'private, no-store').json(result.data);
  }));
  router.get('/cases/:id/context', protect, activeAccount, catchAsync(async (req, res) => {
    await assertMarketplacePermission(req, 'manage_reports');
    if (!/^[a-f\d]{24}$/i.test(req.params.id || '')) throw new AppError('Listing not found', 404);
    const listing = await MarketplaceListing.findOne({ _id: req.params.id, deletedAt: null });
    if (!listing) throw new AppError('Listing not found', 404);
    res.set('Cache-Control', 'private, no-store').json(MarketplaceCaseContextResponse.parse({ success: true, data: { listing: dto(listing) } }));
  }));
  router.post('/cases/:id/notice', protect, mutationGuard, catchAsync(async (req, res) => {
    await assertMarketplacePermission(req, 'manage_reports');
    const actorId = req.user?.id;
    if (!actorId) throw new AppError('Authentication required', 401);
    const input = MarketplaceCaseNoticeInput.safeParse(req.body);
    if (!input.success) throw new AppError('Invalid report notification', 400);
    if (!/^[a-f\d]{24}$/i.test(req.params.id || '')) throw new AppError('Listing not found', 404);
    const listing = await MarketplaceListing.findOne({ _id: req.params.id, deletedAt: null });
    if (!listing) throw new AppError('Listing not found', 404);
    const queued = await OutboxEvent.findOne({ eventId: input.data.eventId }).lean();
    if (queued && queued.eventType !== 'marketplace.moderation.v1') throw new AppError('Conflicting report notification', 409);
    const pending = listing.pendingModerationEvents.find(event => event.eventId === input.data.eventId);
    const prior: unknown = queued?.data || pending;
    if (prior) {
      if (typeof prior !== 'object' || !('subjectId' in prior) || prior.subjectId !== String(listing._id) ||
          !('caseId' in prior) || prior.caseId !== input.data.caseId || !('decision' in prior) || prior.decision !== input.data.decision ||
          !('notes' in prior) || prior.notes !== input.data.notes) throw new AppError('Conflicting report notification', 409);
    } else {
      await assertMarketplaceCaseNotice(req, String(listing._id), input.data);
      if (listing.pendingModerationEvents.length >= 100) throw new AppError('Moderation delivery is busy. Try again shortly.', 503);
      listing.pendingModerationEvents.push(createModerationReceipt({ subjectId: String(listing._id), subjectType: 'listing', recipientId: String(listing.sellerId),
        title: listing.title, actorId, caseId: input.data.caseId, decision: input.data.decision, notes: input.data.notes }, input.data.eventId));
      await listing.save();
    }
    await flushModerationReceipts().catch(() => { console.error('[Marketplace] Moderation delivery deferred'); });
    res.set('Cache-Control', 'private, no-store').json(MarketplaceCaseNoticeResponse.parse({ success: true, data: { queued: true } }));
  }));
  router.get('/listings', protect, activeAccount, catchAsync(async (req, res) => {
    await assertMarketplacePermission(req, 'restrict_content');
    const page = Math.min(10000, Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1));
    const state = String(req.query.state || 'restricted');
    if (!['all', 'restricted', 'suspended', 'taken_down'].includes(state)) throw new AppError('Invalid restriction filter', 400);
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length > 200) throw new AppError('Search must be at most 200 characters', 400);
    const filter = { deletedAt: null, ...(state === 'all' ? {} : { 'restriction.state': state === 'restricted'
      ? { $in: ['suspended', 'taken_down'] } : state }), ...(q ? { $or: [
        { title: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
        ...(/^[a-f\d]{24}$/i.test(q) ? [{ _id: q }] : []),
      ] } : {}) };
    const [items, total] = await Promise.all([MarketplaceListing.find(filter).sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * 50).limit(50),
      MarketplaceListing.countDocuments(filter)]);
    res.set('Cache-Control', 'private, no-store').json(MarketplaceRestrictionsResponse.parse({ success: true, data: {
      items: items.map(dto), pagination: { page, limit: 50, total, totalPages: Math.ceil(total / 50), hasNext: page * 50 < total },
    } }));
  }));
  router.post('/listings/:id', protect, mutationGuard, catchAsync(async (req, res) => {
    await assertMarketplacePermission(req, 'restrict_content');
    const actorId = req.user?.id;
    if (!actorId) throw new AppError('Authentication required', 401);
    const input = MarketplaceRestrictionRequest.safeParse(req.body);
    if (!input.success) throw new AppError('Action, current version, category and a reason of 1–500 characters are required', 400);
    if (!/^[a-f\d]{24}$/i.test(req.params.id || '')) throw new AppError('Listing not found', 404);
    const listing = await MarketplaceListing.findOne({ _id: req.params.id, deletedAt: null });
    if (!listing) throw new AppError('Listing not found', 404);
    if ((listing.__v ?? 0) !== input.data.expectedVersion) throw new AppError('Listing changed. Refresh before deciding.', 409);
    const previous = listing.restriction?.state ?? 'none';
    const next = input.data.action === 'suspend' ? 'suspended' : input.data.action === 'takedown' ? 'taken_down' : 'none';
    if (next === previous || previous === 'taken_down' && next === 'suspended') throw new AppError('Invalid restriction transition. Reinstate a takedown explicitly.', 409);
    if (next === 'none' && previous === 'none') throw new AppError('Listing is not restricted', 409);
    if (listing.pendingModerationEvents.length >= 100) throw new AppError('Moderation delivery is busy. Try again shortly.', 503);
    listing.restriction = { state: next, reason: input.data.reason, category: input.data.category, changedAt: new Date() };
    listing.pendingModerationEvents.push(createModerationReceipt({ recipientId: String(listing.sellerId), actorId,
      subjectType: 'listing', subjectId: String(listing._id), title: listing.title, decision: next === 'none' ? 'reinstated' : next,
      notes: input.data.reason, previousRestriction: previous, category: input.data.category }));
    await listing.save();
    await flushModerationReceipts().catch(() => { console.error('[Marketplace] Moderation delivery deferred'); });
    res.set('Cache-Control', 'private, no-store').json(MarketplaceRestrictionResponse.parse({ success: true, data: { listing: dto(listing) } }));
  }));
  return router;
}
