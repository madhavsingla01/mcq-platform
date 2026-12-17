import mongoose from 'mongoose';
import SellerAccount from '../models/SellerAccount.model.js';
import SellerApplication from '../models/SellerApplication.model.js';
import { AppError } from '../middleware/error.middleware.js';
import SellerProfile from '../models/SellerProfile.model.js';
import { SellerCapabilitiesResponse, type SellerCapabilitiesData } from '@quizfocus/contracts/v1/seller.js';

/** A legacy creator profile, provider account or client role is never a seller approval receipt. */
export async function approvedSellerAccount(ownerId: string) {
  if (!/^[a-f\d]{24}$/i.test(ownerId)) throw new AppError('Seller approval is required', 403);
  const account = await SellerAccount.findOne({ userId: ownerId }).lean();
  const application = account && await SellerApplication.findOne({ _id: account.applicationId, userId: account.userId, state: 'APPROVED',
    approvalEventId: account.approvalEventId }).select('decidedBy decidedAt').lean();
  if (!account || !account.approvalEventId || !application || !application.decidedBy || !(application.decidedAt instanceof Date) || !(account.approvedAt instanceof Date) ||
      String(account.approvedBy) !== String(application.decidedBy) || account.approvedAt.getTime() !== application.decidedAt.getTime()) {
    throw new AppError('Seller registration approval is required before using the Seller Center', 403, { code: 'SELLER_APPROVAL_REQUIRED' });
  }
  const owner = await mongoose.connection.db?.collection('users').findOne({ _id: account.userId,
    isActive: { $ne: false }, isDeleted: { $ne: true }, isSuspended: { $ne: true } }, { projection: { _id: 1 } });
  if (!owner) throw new AppError('Seller account is unavailable', 403);
  return account;
}
export async function assertApprovedActiveSeller(ownerId: string) {
  const account = await approvedSellerAccount(ownerId);
  if (account.state !== 'ACTIVE') throw new AppError('Seller account must be active for this action', 403, { code: 'SELLER_ACCOUNT_RESTRICTED' });
  if (await SellerProfile.exists({ userId: account.userId, status: 'suspended' })) throw new AppError('Marketplace seller access is suspended', 403);
  return account;
}
export async function sellerCapabilities(ownerId: string) {
  let account;
  try { account = await approvedSellerAccount(ownerId); } catch (error: unknown) {
    if (!(error instanceof AppError) || error.statusCode !== 403) throw error;
    return SellerCapabilitiesResponse.parse({ success: true, data: { approved: false, accountState: null,
      canCreateListing: false, canSubmitListing: false, canStartPayoutOnboarding: false, reasons: ['APPROVAL_REQUIRED'] } });
  }
  const profile = await SellerProfile.findOne({ userId: account.userId }).select('status accountType').lean();
  const reasons: SellerCapabilitiesData['reasons'] = [];
  const canCreateListing = account.state === 'ACTIVE' && profile?.status !== 'suspended';
  const organizationPending = profile?.accountType === 'organization' && profile.status !== 'verified';
  if (!canCreateListing) reasons.push('ACCOUNT_RESTRICTED');
  if (organizationPending) reasons.push('ORGANIZATION_VERIFICATION_REQUIRED');
  return SellerCapabilitiesResponse.parse({ success: true, data: { approved: true, accountState: account.state, canCreateListing,
    canSubmitListing: canCreateListing && !organizationPending, canStartPayoutOnboarding: canCreateListing, reasons } });
}

/** Same receipt invariant for public collection queries, evaluated before pagination/counts. */
export function approvedSellerLookupStages(ownerField: string) {
  return [
    { $lookup: { from: SellerAccount.collection.name, localField: ownerField, foreignField: 'userId', pipeline: [
      { $match: { state: 'ACTIVE', approvalEventId: { $type: 'string', $ne: '' }, approvedBy: { $type: 'objectId' }, approvedAt: { $type: 'date' } } },
      // Anchor both joins on indexed identity fields before comparing the immutable receipt.
      { $lookup: { from: SellerApplication.collection.name, localField: 'applicationId', foreignField: '_id', pipeline: [
        { $match: { state: 'APPROVED', decidedBy: { $type: 'objectId' }, decidedAt: { $type: 'date' } } }, { $project: { userId: 1, approvalEventId: 1, decidedBy: 1, decidedAt: 1 } },
      ], as: 'approval' } }, { $unwind: '$approval' },
      { $match: { $expr: { $and: [{ $eq: ['$approval.userId', '$userId'] }, { $eq: ['$approval.approvalEventId', '$approvalEventId'] },
        { $eq: ['$approval.decidedBy', '$approvedBy'] }, { $eq: ['$approval.decidedAt', '$approvedAt'] }] } } },
      { $lookup: { from: SellerProfile.collection.name, localField: 'userId', foreignField: 'userId', pipeline: [{ $match: { status: 'suspended' } }, { $project: { _id: 1 } }], as: 'legacyRestriction' } },
      { $match: { 'legacyRestriction.0': { $exists: false } } }, { $project: { _id: 1 } },
    ], as: 'approvedSellerGrant' } },
    { $match: { 'approvedSellerGrant.0': { $exists: true } } }, { $unset: 'approvedSellerGrant' },
  ] satisfies mongoose.PipelineStage[];
}
