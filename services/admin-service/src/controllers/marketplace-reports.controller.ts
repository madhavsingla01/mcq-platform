import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import type { Request } from 'express';
import { MarketplaceComplaintInput, MarketplaceAppealInput, MarketplaceRestrictionAppealInput, MarketplaceCaseDecisionInput, MarketplaceCaseResponse, MarketplaceCasesResponse,
  MarketplaceDetailsResponse, MarketplaceReviewDecisionResponse, MarketplaceCaseContextResponse, MarketplaceCaseNoticeResponse, MarketplaceCaseNoticeProofResponse } from '@quizfocus/contracts/v1/marketplace.js';
import ModerationReport from '../models/ModerationReport.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { requireAdminUser } from '../middleware/request.js';
import env from '../config/env.js';
import { marketplaceRequest } from '../services/marketplace-client.js';
import { reserveReportQuota } from '../services/marketplace-report-quota.js';

type Report = InstanceType<typeof ModerationReport>;
const oid = (value: unknown): value is string => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
function actor(req: Request) { if (!req.user) throw new AppError('Sign in to submit or appeal a Marketplace report', 401); return req.user; }
function validateOrigin(req: Request) { const origin = req.get('origin'); if (origin && !env.CLIENT_URL.includes(origin)) throw new AppError('Request origin is not allowed', 403); }
function dto(report: Report) {
  return { caseId: String(report._id), listingId: report.targetId, title: report.targetTitle || '', version: report.__v ?? 0,
    category: report.category, reason: report.reason, description: report.description || '', status: report.status,
    resolutionNotes: report.resolutionNotes || '', notificationPending: Boolean(report.marketplaceNotice),
    createdAt: report.createdAt.toISOString(), updatedAt: report.updatedAt.toISOString(),
    appeals: report.appeals.map(appeal => ({ statement: appeal.statement, submittedAt: appeal.submittedAt.toISOString(), outcome: appeal.outcome,
      notes: appeal.notes, decidedAt: appeal.decidedAt?.toISOString() || null })) };
}
async function owned(req: Request, listingId: string) {
  actor(req); if (!oid(listingId)) throw new AppError('Listing not found', 404);
  const result = MarketplaceReviewDecisionResponse.safeParse(await marketplaceRequest(req, 'creator/listings/' + listingId));
  if (!result.success || result.data.data.listing.listingId !== listingId) throw new AppError('Invalid Marketplace ownership response', 502);
  return result.data.data.listing;
}
async function reportFor(id: unknown) {
  if (!oid(id)) throw new AppError('Report not found', 404);
  const report = await ModerationReport.findOne({ _id: id, targetType: 'marketplace_listing' });
  if (!report) throw new AppError('Report not found', 404);
  if (!oid(report.targetId)) throw new AppError('Invalid Marketplace case reference', 502);
  return report;
}
async function context(req: Request, listingId: string) {
  const result = MarketplaceCaseContextResponse.safeParse(await marketplaceRequest(req, 'moderation/cases/' + listingId + '/context'));
  if (!result.success || result.data.data.listing.listingId !== listingId) throw new AppError('Invalid Marketplace case context', 502);
  return result.data.data.listing;
}
function appendHistory(report: Report, actorId: mongoose.Types.ObjectId, action: string, notes: string) {
  if (report.marketplaceHistory.length >= 100) throw new AppError('Case history limit reached. Contact platform administration.', 409);
  report.marketplaceHistory.push({ actorId, action, notes, occurredAt: new Date() });
}
async function notify(req: Request, report: Report): Promise<boolean> {
  const pending = report.marketplaceNotice;
  if (!pending) return true;
  try {
    const result = MarketplaceCaseNoticeResponse.safeParse(await marketplaceRequest(req, 'moderation/cases/' + report.targetId + '/notice', {
      eventId: pending.eventId, caseId: pending.caseId, decision: pending.decision, notes: pending.notes,
    }));
    if (!result.success) return false;
    await ModerationReport.updateOne({ _id: report._id, 'marketplaceNotice.eventId': pending.eventId }, { $set: { marketplaceNotice: null } });
    report.marketplaceNotice = null; return true;
  } catch { return false; } // Decision remains committed, with an explicit, retryable durable handoff.
}
export const submitMarketplaceReport = catchAsync(async (req, res) => {
  validateOrigin(req); const user = actor(req), input = MarketplaceComplaintInput.safeParse(req.body);
  if (!input.success) throw new AppError('Listing, category and reason are required; reason is limited to 500 and details to 2000 characters', 400);
  const details = MarketplaceDetailsResponse.safeParse(await marketplaceRequest(req, 'listings/' + input.data.listingId));
  if (!details.success || details.data.data.listing.listingId !== input.data.listingId) throw new AppError('Invalid Marketplace listing response', 502);
  const key = createHash('sha256').update(`${user._id}:${input.data.listingId}:${input.data.category}`).digest('hex');
  let report = await ModerationReport.findOne({ listingComplaintKey: key }); let created = false;
  if (!report) {
    await reserveReportQuota(String(user._id));
    try {
      report = await ModerationReport.create({ targetType: 'marketplace_listing', targetId: input.data.listingId, targetTitle: details.data.data.listing.title,
        reporterId: user._id, reporterName: user.username || 'User', category: input.data.category, reason: input.data.reason, description: input.data.description,
        listingComplaintKey: key, marketplaceHistory: [{ actorId: user._id, action: 'marketplace_report_submitted', notes: input.data.reason, occurredAt: new Date() }] });
      created = true;
    } catch (error: unknown) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000)) throw error;
      report = await ModerationReport.findOne({ listingComplaintKey: key });
    }
  }
  if (!report) throw new AppError('Report could not be saved. Try again.', 503);
  res.status(created ? 201 : 200).set('Cache-Control', 'private, no-store').json(MarketplaceCaseResponse.parse({ success: true, data: { report: dto(report) } }));
});
export const ownerMarketplaceReports = catchAsync(async (req, res) => {
  const listingId = String(req.query.listingId || ''); await owned(req, listingId);
  const page = Math.min(10000, Math.max(1, Number.parseInt(String(req.query.page || 1), 10) || 1));
  const filter = { targetType: 'marketplace_listing', targetId: listingId, status: { $in: ['action_taken', 'appealed', 'closed'] } };
  const [reports, total] = await Promise.all([ModerationReport.find(filter).sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * 20).limit(20), ModerationReport.countDocuments(filter)]);
  res.set('Cache-Control', 'private, no-store').json(MarketplaceCasesResponse.parse({ success: true, data: { reports: reports.map(dto), pagination: {
    page, limit: 20, total, totalPages: Math.ceil(total / 20), hasNext: page * 20 < total,
  } } }));
});
export const appealMarketplaceReport = catchAsync(async (req, res) => {
  validateOrigin(req); const user = actor(req), input = MarketplaceAppealInput.safeParse(req.body);
  if (!input.success) throw new AppError('Current case version and an appeal of 1–2000 characters are required', 400);
  const report = await reportFor(req.params.id); await owned(req, report.targetId);
  if ((report.__v ?? 0) !== input.data.expectedVersion) throw new AppError('This report changed. Refresh before appealing.', 409);
  if (report.status !== 'action_taken' || report.appeals.some(appeal => appeal.outcome === 'pending') || report.appeals.length >= 10) throw new AppError('This case is not eligible for another appeal', 409);
  report.appeals.push({ statement: input.data.statement, submittedAt: new Date(), outcome: 'pending', notes: '', decidedAt: null });
  report.status = 'appealed'; appendHistory(report, user._id, 'marketplace_appeal_submitted', 'Creator submitted a private appeal');
  await report.save();
  res.set('Cache-Control', 'private, no-store').json(MarketplaceCaseResponse.parse({ success: true, data: { report: dto(report) } }));
});
export const appealMarketplaceRestriction = catchAsync(async (req, res) => {
  validateOrigin(req); const user = actor(req), input = MarketplaceRestrictionAppealInput.safeParse(req.body);
  if (!input.success) throw new AppError('Listing, current version and an appeal of 1–2000 characters are required', 400);
  const listing = await owned(req, input.data.listingId);
  if (listing.version !== input.data.expectedVersion) throw new AppError('Listing changed. Refresh before appealing.', 409);
  if (!listing.restriction || listing.restriction.state === 'none') throw new AppError('Listing is not restricted', 409);
  const key = createHash('sha256').update(`appeal:${user._id}:${listing.listingId}:${listing.restriction.changedAt}`).digest('hex');
  let report = await ModerationReport.findOne({ listingComplaintKey: key }); let created = false;
  if (!report) {
    await reserveReportQuota(String(user._id));
    try {
      report = await ModerationReport.create({ targetType: 'marketplace_listing', targetId: listing.listingId, targetTitle: listing.title,
        reporterId: user._id, reporterName: user.username || 'Creator', category: listing.restriction.category === 'copyright' ? 'copyright' : 'other',
        reason: listing.restriction.reason, description: '', resolutionNotes: listing.restriction.reason, status: 'appealed',
        resolutionAction: listing.restriction.state === 'suspended' ? 'suspended' : 'restricted', listingComplaintKey: key,
        appeals: [{ statement: input.data.statement, submittedAt: new Date(), outcome: 'pending', notes: '', decidedAt: null }],
        marketplaceHistory: [{ actorId: user._id, action: 'marketplace_appeal_submitted', notes: 'Creator appealed a direct listing restriction', occurredAt: new Date() }] }); created = true;
    } catch (error: unknown) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000)) throw error;
      report = await ModerationReport.findOne({ listingComplaintKey: key });
    }
  }
  if (!report) throw new AppError('Appeal could not be saved. Try again.', 503);
  res.status(created ? 201 : 200).set('Cache-Control', 'private, no-store').json(MarketplaceCaseResponse.parse({ success: true, data: { report: dto(report) } }));
});
export const listMarketplaceReports = catchAsync(async (req, res) => {
  requireAdminUser(req); const page = Math.min(10000, Math.max(1, Number.parseInt(String(req.query.page || 1), 10) || 1));
  const status = String(req.query.status || 'pending');
  if (!['all', 'pending', 'in_review', 'action_taken', 'dismissed', 'appealed', 'closed'].includes(status)) throw new AppError('Invalid case status', 400);
  const filter = { targetType: 'marketplace_listing', ...(status === 'all' ? {} : { status }) };
  const [reports, total] = await Promise.all([ModerationReport.find(filter).sort({ updatedAt: 1, _id: 1 }).skip((page - 1) * 20).limit(20), ModerationReport.countDocuments(filter)]);
  res.set('Cache-Control', 'private, no-store').json(MarketplaceCasesResponse.parse({ success: true, data: { reports: reports.map(dto), pagination: {
    page, limit: 20, total, totalPages: Math.ceil(total / 20), hasNext: page * 20 < total,
  } } }));
});
export const decideMarketplaceReport = catchAsync(async (req, res) => {
  validateOrigin(req); const admin = requireAdminUser(req), input = MarketplaceCaseDecisionInput.safeParse(req.body);
  if (!input.success) throw new AppError('Current version, decision and notes of 1–500 characters are required', 400);
  const report = await reportFor(req.params.id);
  if ((report.__v ?? 0) !== input.data.expectedVersion) throw new AppError('This report changed. Refresh before deciding.', 409);
  if (report.marketplaceNotice) throw new AppError('Retry the pending creator notification before making another decision.', 409);
  const { decision, notes } = input.data, listing = await context(req, report.targetId);
  const restricted = listing.restriction && listing.restriction.state !== 'none';
  if (decision === 'investigate') {
    if (!['pending', 'in_review'].includes(report.status)) throw new AppError('This case is no longer awaiting investigation', 409);
    report.status = 'in_review';
  } else if (decision === 'dismiss') {
    if (!['pending', 'in_review'].includes(report.status)) throw new AppError('Only an open complaint can be dismissed', 409);
    report.status = 'dismissed'; report.resolutionAction = 'dismissed'; report.set('listingComplaintKey', undefined);
  } else if (decision === 'resolve') {
    if (!['pending', 'in_review'].includes(report.status) || !restricted) throw new AppError('Apply the Marketplace restriction before recording action taken', 409);
    report.status = 'action_taken'; report.resolutionAction = listing.restriction?.state === 'suspended' ? 'suspended' : 'restricted';
  } else {
    const appeal = report.appeals.at(-1);
    if (report.status !== 'appealed' || !appeal || appeal.outcome !== 'pending') throw new AppError('No pending creator appeal', 409);
    if (decision === 'accept_appeal' && restricted) throw new AppError('Reinstate the listing in Marketplace before accepting this appeal', 409);
    if (decision === 'reject_appeal' && !restricted) throw new AppError('Listing is no longer restricted. Refresh the case before rejecting.', 409);
    appeal.outcome = decision === 'accept_appeal' ? 'accepted' : 'rejected'; appeal.notes = notes; appeal.decidedAt = new Date();
    report.status = decision === 'accept_appeal' ? 'closed' : 'action_taken';
    if (decision === 'accept_appeal') report.set('listingComplaintKey', undefined);
  }
  report.resolutionNotes = notes; report.resolvedBy = admin._id; report.resolvedByName = admin.name || admin.username || 'Admin'; report.resolvedAt = new Date();
  appendHistory(report, admin._id, 'marketplace_report_' + decision, notes);
  if (['resolve', 'accept_appeal', 'reject_appeal'].includes(decision)) report.marketplaceNotice = { eventId: randomUUID(), caseId: String(report._id),
    decision: decision === 'accept_appeal' ? 'appeal_accepted' : decision === 'reject_appeal' ? 'appeal_rejected' : 'report_resolved', notes };
  await report.save(); await notify(req, report);
  res.set('Cache-Control', 'private, no-store').json(MarketplaceCaseResponse.parse({ success: true, data: { report: dto(report) } }));
});
export const retryMarketplaceNotice = catchAsync(async (req, res) => {
  validateOrigin(req); requireAdminUser(req); const report = await reportFor(req.params.id);
  await notify(req, report);
  res.set('Cache-Control', 'private, no-store').json(MarketplaceCaseResponse.parse({ success: true, data: { report: dto(report) } }));
});
export const marketplaceNoticeProof = catchAsync(async (req, res) => {
  requireAdminUser(req); const report = await reportFor(req.params.id), pending = report.marketplaceNotice;
  if (!pending) throw new AppError('No pending creator notification', 404);
  res.set('Cache-Control', 'private, no-store').json(MarketplaceCaseNoticeProofResponse.parse({ success: true, data: { listingId: report.targetId,
    notice: { eventId: pending.eventId, caseId: String(report._id), decision: pending.decision, notes: pending.notes },
  } }));
});
