import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { SellerApplicationResponse, SellerRegistrationPolicy, type SellerSubmissionInput, type SellerFields } from '@quizfocus/contracts/v1/seller.js';
import SellerApplication from '../models/SellerApplication.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { decryptSellerFields, encryptSellerFields, decryptSellerNote, encryptSellerNote } from './seller-pii.service.js';
import { assertApplicationTransition, submissionRequirements } from './seller-application-policy.service.js';
import { submissionEvidence } from './seller-submission-evidence.service.js';
import { createSellerReceipt } from './seller-events.service.js';

export function applicationView(application: mongoose.HydratedDocument<mongoose.InferSchemaType<typeof SellerApplication.schema>>) {
  const encrypted = application.encryptedFields;
  if (!encrypted) throw new AppError('Seller registration details are unavailable', 503);
  const appeal = application.appeals?.at(-1);
  return SellerApplicationResponse.parse({ success: true, data: { application: {
    applicationId: String(application._id), schemaVersion: application.schemaVersion, version: application.__v,
    state: application.state, fields: decryptSellerFields(encrypted, String(application._id), String(application.userId)),
    missingFields: application.missingFields, decisionReason: application.decisionReasonEncrypted
      ? decryptSellerNote(application.decisionReasonEncrypted, String(application._id), String(application.userId)) : application.decisionReason,
    policyVersion: application.policyVersion, agreementVersion: application.agreementVersion,
    submittedAt: application.submittedAt?.toISOString() || null, updatedAt: application.updatedAt.toISOString(),
    appeal: appeal ? { eventId: appeal.eventId, reason: decryptSellerNote(appeal.reasonEncrypted, String(application._id), String(application.userId)),
      openedAt: appeal.openedAt.toISOString(), resolvedAt: appeal.resolvedAt?.toISOString() || null, decision: appeal.decision } : null,
  } } }).data.application;
}
async function submissionContext(ownerId: string, token: string, sessionId: string | undefined) {
  const application = await SellerApplication.findOne({ userId: ownerId }).select('+encryptedFields +decisionReasonEncrypted +history +submissions +appeals +pendingSellerEvents');
  if (!application || !application.encryptedFields) throw new AppError('Save a seller registration draft first', 404);
  const policy = registrationPolicy();
  const fields = decryptSellerFields(application.encryptedFields, String(application._id), ownerId);
  const evidence = await submissionEvidence(ownerId, token, sessionId, fields);
  return { application, policy, fields, evidence };
}
export async function sellerRequirements(ownerId: string, token: string, sessionId: string | undefined) {
  const { application, policy, fields, evidence } = await submissionContext(ownerId, token, sessionId);
  return { ...submissionRequirements(fields, policy.countries.find(item => item.country === fields.country), {
    ...evidence, policyVersion: policy.version, agreementVersion: policy.agreementVersion, agreementAccepted: true,
  }, { policyVersion: policy.version, agreementVersion: policy.agreementVersion }),
  applicationVersion: application.__v, policyVersion: policy.version, agreementVersion: policy.agreementVersion, agreementUrl: policy.agreementUrl };
}
export async function submitSellerApplication(ownerId: string, token: string, sessionId: string | undefined,
  input: SellerSubmissionInput) {
  const { application, policy, fields, evidence } = await submissionContext(ownerId, token, sessionId);
  if (application.__v !== input.expectedVersion) throw new AppError('Registration changed. Reload before submitting.', 409);
  assertApplicationTransition(application.state, 'SUBMITTED', ownerId, { kind: 'applicant', userId: ownerId });
  const requirements = submissionRequirements(fields, policy.countries.find(item => item.country === fields.country), {
    ...evidence, ...input,
  }, { policyVersion: policy.version, agreementVersion: policy.agreementVersion });
  if (!requirements.eligible) throw new AppError('Complete seller verification before submitting', 422, requirements);
  const now = new Date();
  application.currentSubmission += 1; application.state = 'SUBMITTED'; application.submittedAt = now;
  application.policyVersion = policy.version; application.agreementVersion = policy.agreementVersion; application.agreementAcceptedAt = now;
  application.missingFields = []; application.decisionReason = ''; application.decisionReasonEncrypted = null;
  application.submissions.push({ number: application.currentSubmission, fields: application.encryptedFields,
    policyVersion: policy.version, agreementVersion: policy.agreementVersion, agreementAcceptedAt: now, submittedAt: now });
  const eventId = randomUUID();
  application.history.push({ eventId, action: 'SUBMITTED', actorId: new mongoose.Types.ObjectId(ownerId), at: now });
  application.pendingSellerEvents.push(createSellerReceipt({ subjectType: 'application', recipientId: ownerId,
    applicationId: String(application._id), action: 'SUBMITTED', revision: application.__v + 1 }, ownerId, eventId, now));
  try { await application.save(); } catch (error: unknown) {
    if (error instanceof Error && error.name === 'VersionError') throw new AppError('Registration changed. Reload before submitting.', 409);
    throw error;
  }
  return applicationView(application);
}
export async function withdrawSellerApplication(ownerId: string, expectedVersion: number) {
  const application = await SellerApplication.findOne({ userId: ownerId }).select('+encryptedFields +decisionReasonEncrypted +history +appeals +pendingSellerEvents');
  if (!application) throw new AppError('Seller registration not found', 404);
  if (application.__v !== expectedVersion) throw new AppError('Registration changed. Reload before withdrawing.', 409);
  assertApplicationTransition(application.state, 'WITHDRAWN', ownerId, { kind: 'applicant', userId: ownerId });
  application.state = 'WITHDRAWN';
  const appeal = application.appeals.at(-1);
  if (appeal && !appeal.resolvedAt) { appeal.resolvedAt = new Date(); appeal.resolvedBy = application.userId; appeal.decision = 'WITHDRAWN'; }
  const eventId = randomUUID(), now = new Date();
  application.history.push({ eventId, action: 'WITHDRAWN', actorId: new mongoose.Types.ObjectId(ownerId), at: now });
  application.pendingSellerEvents.push(createSellerReceipt({ subjectType: 'application', recipientId: ownerId,
    applicationId: String(application._id), action: 'WITHDRAWN', revision: application.__v + 1 }, ownerId, eventId, now));
  try { await application.save(); } catch (error: unknown) {
    if (error instanceof Error && error.name === 'VersionError') throw new AppError('Registration changed. Reload before withdrawing.', 409);
    throw error;
  }
  return applicationView(application);
}
export async function restartSellerApplication(ownerId: string, expectedVersion: number) {
  const application = await SellerApplication.findOne({ userId: ownerId }).select('+encryptedFields +decisionReasonEncrypted +history +appeals');
  if (!application) throw new AppError('Seller registration not found', 404);
  if (application.__v !== expectedVersion || !['REJECTED', 'WITHDRAWN'].includes(application.state)) throw new AppError('This registration cannot be restarted. Reload its status.', 409);
  assertApplicationTransition(application.state, 'DRAFT', ownerId, { kind: 'applicant', userId: ownerId });
  application.state = 'DRAFT';
  application.history.push({ eventId: randomUUID(), action: 'DRAFT_RESTARTED', actorId: new mongoose.Types.ObjectId(ownerId), at: new Date() });
  try { await application.save(); } catch (error: unknown) {
    if (error instanceof Error && error.name === 'VersionError') throw new AppError('Registration changed. Reload before restarting.', 409);
    throw error;
  }
  return applicationView(application);
}
export async function appealSellerApplication(ownerId: string, expectedVersion: number, reason: string) {
  const application = await SellerApplication.findOne({ userId: ownerId }).select('+encryptedFields +decisionReasonEncrypted +history +appeals +pendingSellerEvents');
  if (!application) throw new AppError('Seller registration not found', 404);
  if (application.__v !== expectedVersion || application.state !== 'REJECTED' || !application.decidedBy || !application.currentSubmission) {
    throw new AppError('Only a current rejected application can be appealed. Reload its status.', 409);
  }
  const now = new Date(), eventId = randomUUID(), reasonEncrypted = encryptSellerNote(reason, String(application._id), ownerId);
  // The appeal and reopened state are one atomic document update; no separate grant or hidden approval.
  application.appeals.push({ eventId, submissionNumber: application.currentSubmission, reasonEncrypted,
    openedAt: now, previousReviewer: application.decidedBy });
  application.state = 'UNDER_REVIEW';
  application.history.push({ eventId, action: 'APPEALED', actorId: application.userId, at: now, reasonEncrypted });
  application.pendingSellerEvents.push(createSellerReceipt({ subjectType: 'application', recipientId: ownerId,
    applicationId: String(application._id), action: 'APPEALED', revision: application.__v + 1 }, ownerId, eventId, now));
  try { await application.save(); } catch (error: unknown) {
    if (error instanceof Error && error.name === 'VersionError') throw new AppError('Registration changed. Reload before appealing.', 409);
    throw error;
  }
  return applicationView(application);
}
export function registrationPolicy() {
  try {
    const raw: unknown = JSON.parse(process.env.SELLER_REGISTRATION_POLICY || 'null');
    const result = SellerRegistrationPolicy.safeParse(raw);
    if (!result.success) throw new Error('Unconfigured');
    const countries = result.data.countries.map(item => item.country);
    if (new Set(countries).size !== countries.length) throw new Error('Duplicate country');
    return result.data;
  } catch { throw new AppError('Seller regional registration policy is not configured', 503); }
}
export function registrationAvailability() {
  try { registrationPolicy(); return { available: true }; }
  catch (error: unknown) {
    if (error instanceof AppError && error.statusCode === 503) return { available: false };
    throw error;
  }
}
export async function readSellerApplication(ownerId: string) {
  const application = await SellerApplication.findOne({ userId: ownerId }).select('+encryptedFields +decisionReasonEncrypted +appeals');
  return application ? applicationView(application) : null;
}
export async function saveSellerDraft(ownerId: string, expectedVersion: number, fields: SellerFields) {
  let application = await SellerApplication.findOne({ userId: ownerId }).select('+encryptedFields +decisionReasonEncrypted +history +writeWindowAt +writeWindowCount +appeals');
  const now = new Date();
  if (!application) {
    if (expectedVersion !== 0) throw new AppError('Seller registration changed. Reload before saving.', 409);
    const applicationId = new mongoose.Types.ObjectId();
    application = new SellerApplication({ _id: applicationId, userId: ownerId,
      encryptedFields: encryptSellerFields(fields, String(applicationId), ownerId) });
  } else {
    if (application.__v !== expectedVersion) throw new AppError('Seller registration changed. Reload before saving.', 409);
    if (!['DRAFT', 'ACTION_REQUIRED'].includes(application.state)) throw new AppError('This application cannot be edited in its current state', 409);
    application.encryptedFields = encryptSellerFields(fields, String(application._id), ownerId);
  }
  if (!application.writeWindowAt || now.getTime() - application.writeWindowAt.getTime() >= 60000) {
    application.writeWindowAt = now; application.writeWindowCount = 0;
  }
  if (application.writeWindowCount >= 20) throw new AppError('Please wait before saving registration again', 429);
  application.writeWindowCount++;
  // PUT replaces the draft snapshot, allowing an applicant to clear optional fields.
  application.set('storeSlug', fields.storeSlug);
  application.history.push({ eventId: randomUUID(), actorId: new mongoose.Types.ObjectId(ownerId), action: 'DRAFT_SAVED', at: now });
  try { await application.save(); }
  catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 11000) throw new AppError('Store URL or seller registration already exists. Reload or choose another URL.', 409);
    if (error instanceof Error && error.name === 'VersionError') throw new AppError('Seller registration changed. Reload before saving.', 409);
    throw error;
  }
  return applicationView(application);
}
