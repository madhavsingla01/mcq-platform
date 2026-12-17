import { pagination } from '../middleware/request.js';
import AdminAuditLog from '../models/AdminAuditLog.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import ModerationReport from '../models/ModerationReport.model.js';
import { marketplaceRequest } from '../services/marketplace-client.js';
import { MarketplaceAuditResponse } from '@quizfocus/contracts/v1/marketplace.js';
import { z } from 'zod';
import { Types } from 'mongoose';
import { createHash } from 'node:crypto';
import { getAuthDb } from '../config/db.js';

interface SecurityAuditEntry {
  event: string;
  outcome: string;
  actorId?: string;
  requestId?: string;
  createdAt: Date;
  expiresAt: Date;
}

const caseAudit = z.object({ rows: z.array(z.object({ _id: z.instanceof(Types.ObjectId), targetId: z.string(), targetTitle: z.string().default(''),
  historyIndex: z.int().nonnegative(), marketplaceHistory: z.object({ actorId: z.instanceof(Types.ObjectId), action: z.string(), notes: z.string(), occurredAt: z.date() }),
})), totals: z.array(z.object({ count: z.int().nonnegative() })) });

/**
 * GET /api/v1/admin/audit-logs
 * Paginated immutable audit trail with action and target filters.
 */
export const listAuditLogs = catchAsync(async (req, res) => {
  const { page, limit, skip } = pagination(req.query, 25);
  const source = String(req.query.source || 'platform');
  if (!['platform', 'marketplace', 'marketplace_cases', 'security'].includes(source)) throw new AppError('Invalid audit source', 400);
  if (source === 'security') {
    const db = getAuthDb()?.db;
    if (!db) throw new AppError('Security audit records are unavailable', 503);
    const action = String(req.query.action || 'all');
    if (!/^[a-z_]{1,64}$/.test(action)) throw new AppError('Invalid audit action', 400);
    const events = db.collection<SecurityAuditEntry>('authsecurityaudits');
    const filter = { expiresAt: { $gt: new Date() }, ...(action === 'all' ? {} : { event: action }) };
    const [entries, total] = await Promise.all([
      events.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).maxTimeMS(5000).toArray(),
      events.countDocuments(filter, { maxTimeMS: 5000 }),
    ]);
    const logs = entries.map(entry => ({
      _id: String(entry._id),
      actorId: entry.actorId,
      actorName: entry.actorId ? 'Account' : 'Unknown account',
      action: entry.event,
      targetType: entry.actorId ? 'user' : 'system',
      targetId: entry.actorId ?? '',
      reason: entry.outcome,
      createdAt: entry.createdAt,
      metadata: { requestId: entry.requestId, expiresAt: entry.expiresAt },
    }));
    res.set('Cache-Control', 'private, no-store').json({
      success: true, data: { logs, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } },
    });
    return;
  }
  if (source === 'marketplace') {
    const query = new URLSearchParams({ page: String(page), action: String(req.query.action || 'all') });
    const response = MarketplaceAuditResponse.safeParse(await marketplaceRequest(req, 'moderation/audit?' + query));
    if (!response.success) throw new AppError('Invalid Marketplace audit response', 502);
    res.set('Cache-Control', 'private, no-store').json(response.data); return;
  }
  if (source === 'marketplace_cases') {
    const action = String(req.query.action || 'all');
    if (action.length > 80) throw new AppError('Invalid audit action', 400);
    const [result] = await ModerationReport.aggregate([
      { $match: { targetType: 'marketplace_listing' } }, { $unwind: { path: '$marketplaceHistory', includeArrayIndex: 'historyIndex' } },
      ...(action === 'all' ? [] : [{ $match: { 'marketplaceHistory.action': action } }]),
      { $sort: { 'marketplaceHistory.occurredAt': -1, _id: -1, historyIndex: -1 } },
      { $facet: { rows: [{ $skip: skip }, { $limit: limit }, { $project: { _id: 1, targetId: 1, targetTitle: 1, marketplaceHistory: 1, historyIndex: 1 } }], totals: [{ $count: 'count' }] } },
    ]).option({ maxTimeMS: 5000 });
    const parsed = caseAudit.safeParse(result);
    if (!parsed.success) throw new AppError('Case audit unavailable', 503);
    // History is appended in the same atomic document save as each case/appeal transition.
    const logs = parsed.data.rows.map(row => ({ _id: createHash('sha256').update(`${String(row._id)}:${row.historyIndex}`).digest('hex').slice(0, 24), actorId: String(row.marketplaceHistory.actorId), actorName: 'Case participant',
      action: row.marketplaceHistory.action, targetType: 'report', targetId: String(row._id), targetTitle: row.targetTitle,
      reason: row.marketplaceHistory.notes, createdAt: row.marketplaceHistory.occurredAt.toISOString(), ipAddress: null, metadata: { listingId: row.targetId, caseId: String(row._id) } }));
    const total = parsed.data.totals[0]?.count || 0;
    res.set('Cache-Control', 'private, no-store').json(MarketplaceAuditResponse.parse({ success: true, data: { logs, pagination: { page, limit, total, totalPages: Math.ceil(total / limit), hasNext: page * limit < total } } })); return;
  }

  const action = String(req.query.action || 'all').toLowerCase();
  const targetType = String(req.query.targetType || 'all').toLowerCase();

  const filter: { action?: string; targetType?: string } = {};

  if (action !== 'all') {
    filter.action = action;
  }

  if (targetType !== 'all') {
    filter.targetType = targetType;
  }

  const [logs, total] = await Promise.all([
    AdminAuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AdminAuditLog.countDocuments(filter),
  ]);

  res.set('Cache-Control', 'private, no-store').json({
    success: true,
    data: {
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    },
  });
});
