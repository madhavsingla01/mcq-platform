import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { type ApplicationState, type SellerDecisionInput } from '@quizfocus/contracts/v1/seller.js';
import SellerApplication from '../models/SellerApplication.model.js';
import SellerAccount from '../models/SellerAccount.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { applicationView, registrationPolicy } from './seller-registration.service.js';
import { assertApplicationTransition, submissionRequirements } from './seller-application-policy.service.js';
import { decryptSellerFields, encryptSellerNote } from './seller-pii.service.js';
import { providerVerificationEvidence, reviewEmailVerified } from './seller-submission-evidence.service.js';
import { createSellerReceipt } from './seller-events.service.js';

type ApplicationDocument = mongoose.HydratedDocument<mongoose.InferSchemaType<typeof SellerApplication.schema>>;
export async function assertApprovalEvidence(application: ApplicationDocument) {
  if (!application.encryptedFields) throw new AppError('Application submission is unavailable', 409);
  const submitted = application.submissions.find(item => item.number === application.currentSubmission);
  if (!submitted || application.currentSubmission < 1 || submitted.fields.ciphertext !== application.encryptedFields.ciphertext ||
      submitted.agreementVersion !== application.agreementVersion || submitted.policyVersion !== application.policyVersion) {
    throw new AppError('A current immutable seller submission is required before approval', 409);
  }
  const ownerId = String(application.userId), policy = registrationPolicy();
  const fields = decryptSellerFields(application.encryptedFields, String(application._id), ownerId);
  const evidence = await providerVerificationEvidence(ownerId, fields);
  const requirements = submissionRequirements(fields, policy.countries.find(item => item.country === fields.country), {
    ...evidence, emailVerified: await reviewEmailVerified(ownerId), sessionRiskCleared: true,
    policyVersion: application.policyVersion || '', agreementVersion: application.agreementVersion || '', agreementAccepted: Boolean(application.agreementAcceptedAt),
  }, { policyVersion: policy.version, agreementVersion: policy.agreementVersion });
  if (!requirements.eligible) throw new AppError('Applicant verification or agreement must be updated before approval', 422, requirements);
  const owner = await mongoose.connection.db?.collection('users').findOne({ _id: application.userId, isActive: { $ne: false }, isDeleted: { $ne: true }, isSuspended: { $ne: true } }, { projection: { _id: 1 } });
  if (!owner) throw new AppError('Applicant account is unavailable', 409);
}
async function ensureApprovedAccount(application: ApplicationDocument) {
  if (application.state !== 'APPROVED' || !application.decidedBy || !application.decidedAt || !application.approvalEventId) throw new AppError('Seller approval receipt is incomplete', 409);
  const existing = await SellerAccount.findOne({ userId: application.userId });
  if (!existing) await assertApprovalEvidence(application);
  const account = await SellerAccount.findOneAndUpdate({ userId: application.userId }, { $setOnInsert: {
    schemaVersion: 1, applicationId: application._id, approvalEventId: application.approvalEventId,
    approvedBy: application.decidedBy, approvedAt: application.decidedAt, state: 'ACTIVE', reason: '',
  } }, { upsert: true, new: true, runValidators: true });
  if (String(account.applicationId) !== String(application._id) || account.approvalEventId !== application.approvalEventId) throw new AppError('Seller account approval does not match this application', 409);
  // Never update an existing state: a replay cannot reactivate a later restriction or suspension.
}
export async function sellerReviewQueue(state: ApplicationState, page: number) {
  const rows = await SellerApplication.find({ state }).select('_id userId state __v submittedAt updatedAt')
    .sort({ submittedAt: 1, _id: 1 }).skip((page - 1) * 25).limit(26).lean();
  return { hasNext: rows.length > 25, items: rows.slice(0, 25).map(row => ({ applicationId: String(row._id), applicantId: String(row.userId),
    state: row.state, version: row.__v, submittedAt: row.submittedAt?.toISOString() || null, updatedAt: row.updatedAt.toISOString() })) };
}
export async function readSellerReview(id: string) {
  const application = await SellerApplication.findById(id).select('+encryptedFields +decisionReasonEncrypted +appeals');
  if (!application) throw new AppError('Seller application not found', 404);
  return applicationView(application);
}
export async function decideSellerApplication(id: string, actorId: string, input: SellerDecisionInput) {
  const application = await SellerApplication.findById(id).select('+encryptedFields +decisionReasonEncrypted +history +submissions +appeals +pendingSellerEvents');
  if (!application || !application.encryptedFields) throw new AppError('Seller application not found', 404);
  const ownerId = String(application.userId);
  if (ownerId === actorId) throw new AppError('Seller applications require an independent reviewer', 403);
  if (application.state === 'APPROVED' && input.decision === 'APPROVED' && application.__v === input.expectedVersion + 1 &&
      String(application.decidedBy) === actorId && applicationView(application)?.decisionReason === input.reason) {
    await ensureApprovedAccount(application); return applicationView(application);
  }
  if (application.__v !== input.expectedVersion) throw new AppError('Seller application changed. Reload before reviewing.', 409);
  if (application.state === 'REJECTED' && input.decision === 'UNDER_REVIEW') throw new AppError('A rejected application needs a recorded appeal before review can reopen', 409);
  const appeal = application.appeals.at(-1);
  if (appeal && !appeal.resolvedAt && String(appeal.previousReviewer) === actorId) throw new AppError('An appeal requires a different independent reviewer', 403);
  assertApplicationTransition(application.state, input.decision, ownerId, { kind: 'reviewer', userId: actorId });
  if (input.decision === 'APPROVED') await assertApprovalEvidence(application);
  const eventId = randomUUID();
  application.state = input.decision; application.decisionReason = ''; application.decisionReasonEncrypted = encryptSellerNote(input.reason, id, ownerId); application.missingFields = input.missingFields;
  application.decidedBy = new mongoose.Types.ObjectId(actorId); application.decidedAt = new Date();
  if (input.decision === 'APPROVED') application.approvalEventId = eventId;
  if (appeal && !appeal.resolvedAt) { appeal.resolvedAt = application.decidedAt; appeal.resolvedBy = application.decidedBy; appeal.decision = input.decision; }
  application.history.push({ eventId, action: input.decision, actorId: new mongoose.Types.ObjectId(actorId), at: new Date(), reasonEncrypted: application.decisionReasonEncrypted, missingFields: input.missingFields });
  application.pendingSellerEvents.push(createSellerReceipt({ subjectType: 'application', recipientId: ownerId,
    applicationId: id, action: input.decision, revision: application.__v + 1 }, actorId, eventId, application.decidedAt));
  try { await application.save(); } catch (error: unknown) {
    if (error instanceof Error && error.name === 'VersionError') throw new AppError('Seller application changed. Reload before reviewing.', 409);
    throw error;
  }
  if (input.decision === 'APPROVED') await ensureApprovedAccount(application);
  return applicationView(application);
}
