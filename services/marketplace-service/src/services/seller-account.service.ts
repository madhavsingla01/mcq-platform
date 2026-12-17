import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { SellerAccountView, type AccountState, type SellerAccountDecisionInput } from '@quizfocus/contracts/v1/seller.js';
import SellerAccount from '../models/SellerAccount.model.js';
import SellerApplication from '../models/SellerApplication.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { decryptSellerNote, encryptSellerNote } from './seller-pii.service.js';
import { assertApprovalEvidence } from './seller-review.service.js';
import { createSellerReceipt } from './seller-events.service.js';

type AccountDocument = mongoose.HydratedDocument<mongoose.InferSchemaType<typeof SellerAccount.schema>>;
const transitions: Record<AccountState, readonly AccountState[]> = {
  ACTIVE: ['RESTRICTED', 'SUSPENDED', 'CLOSED'], RESTRICTED: ['ACTIVE', 'SUSPENDED', 'CLOSED'],
  SUSPENDED: ['ACTIVE', 'RESTRICTED', 'CLOSED'], CLOSED: [],
};
function view(account: AccountDocument) {
  return SellerAccountView.parse({ accountId: String(account._id), applicationId: String(account.applicationId), version: account.__v,
    state: account.state, reason: account.reasonEncrypted ? decryptSellerNote(account.reasonEncrypted, String(account._id), String(account.userId)) : account.reason,
    approvedAt: account.approvedAt.toISOString(), updatedAt: account.updatedAt.toISOString() });
}
export async function readSellerAccount(ownerId: string) {
  const account = await SellerAccount.findOne({ userId: ownerId }).select('+reasonEncrypted');
  return account ? view(account) : null;
}
export async function reviewSellerAccount(applicationId: string) {
  const account = await SellerAccount.findOne({ applicationId }).select('+reasonEncrypted');
  return account ? view(account) : null;
}
export async function decideSellerAccount(applicationId: string, actorId: string, input: SellerAccountDecisionInput) {
  const account = await SellerAccount.findOne({ applicationId }).select('+reasonEncrypted +history +pendingSellerEvents');
  if (!account) throw new AppError('Approved seller account not found', 404);
  if (String(account.userId) === actorId) throw new AppError('Seller account changes require an independent administrator', 403);
  if (account.__v !== input.expectedVersion) throw new AppError('Seller account changed. Reload before reviewing.', 409);
  if (!transitions[account.state].includes(input.state)) throw new AppError('Seller account cannot move to this state', 409);
  if (input.state === 'ACTIVE') {
    const application = await SellerApplication.findById(applicationId).select('+encryptedFields +submissions');
    if (!application || application.state !== 'APPROVED' || String(application.userId) !== String(account.userId) ||
        !account.approvalEventId || application.approvalEventId !== account.approvalEventId) throw new AppError('Seller approval receipt does not match this account', 409);
    await assertApprovalEvidence(application);
  }
  const previousState = account.state;
  account.state = input.state; account.reason = '';
  account.reasonEncrypted = encryptSellerNote(input.reason, String(account._id), String(account.userId));
  const eventId = randomUUID(), now = new Date();
  account.history.push({ eventId, previousState, state: input.state, actorId: new mongoose.Types.ObjectId(actorId),
    at: now, reasonEncrypted: account.reasonEncrypted });
  account.pendingSellerEvents.push(createSellerReceipt({ subjectType: 'account', recipientId: String(account.userId),
    applicationId, accountId: String(account._id), action: input.state, revision: account.__v + 1 }, actorId, eventId, now));
  try { await account.save(); } catch (error: unknown) {
    if (error instanceof Error && error.name === 'VersionError') throw new AppError('Seller account changed. Reload before reviewing.', 409);
    throw error;
  }
  // These actions never delete orders, entitlements or payment-provider records.
  return view(account);
}
