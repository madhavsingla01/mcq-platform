import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import mongoose from 'mongoose';
import { EmailVerificationStatus } from '@quizfocus/contracts/v1/email-verification.js';
import env from '../config/env.js';
import { AppError } from '../middleware/error.middleware.js';
import { accountEmailDeliveryConfig, deliverAccountEmail } from './account-email.service.js';

interface VerificationAccount {
  _id: mongoose.Types.ObjectId; email: string; tokenVersion?: number; emailVersion?: number; accountStatus?: string;
}
interface VerificationChallenge {
  _id: mongoose.Types.ObjectId; tokenVersion?: number; purgeAt?: Date;
  emailVerification?: { challengeId: string; email: string; digest?: string; expiresAt: Date; attempts: number;
    delivery: 'pending' | 'sent' | 'failed'; usedAt?: Date | null; emailVersion?: number } | null;
  emailVerificationRate?: { lastSentAt: Date; windowAt: Date; count: number } | null;
}
function users() {
  if (!mongoose.connection.db) throw new AppError('Authentication database unavailable', 503);
  return mongoose.connection.db.collection<VerificationAccount>('users');
}
function challenges() {
  if (!mongoose.connection.db) throw new AppError('Authentication database unavailable', 503);
  // Dedicated Auth-private storage prevents other services' User serializers exposing challenge material.
  return mongoose.connection.db.collection<VerificationChallenge>('authemailverifications');
}
function proofs() {
  if (!mongoose.connection.db) throw new AppError('Authentication database unavailable', 503);
  return mongoose.connection.db.collection<{ _id: mongoose.Types.ObjectId; emailSnapshot: string; emailVersion: number; verifiedAt: Date }>('authemailverificationproofs');
}
export async function initializeEmailVerification() {
  await challenges().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 });
}
const activeFilter = (id: string) => ({ _id: new mongoose.Types.ObjectId(id), isActive: { $ne: false }, isDeleted: { $ne: true }, isSuspended: { $ne: true } });
async function account(id: string) {
  const user = await users().findOne(activeFilter(id));
  if (!user || typeof user.email !== 'string') throw new AppError('Authentication account is unavailable', 401);
  return user;
}
async function activatePendingRegistration(user: VerificationAccount, verifiedAt: Date) {
  if (user.accountStatus !== 'pending_verification') return;
  await users().updateOne({ _id: user._id, accountStatus: 'pending_verification' }, {
    $set: { accountStatus: 'active' },
    $push: { lifecycleEventsPending: {
      eventId: randomUUID(),
      eventType: 'user.email_verified.v1',
      timestamp: verifiedAt,
    } },
  });
}
function digest(id: string, email: string, challengeId: string, code: string) {
  return createHmac('sha256', env.JWT_SECRET).update(JSON.stringify(['email-verification-v1', id, email, challengeId, code])).digest('hex');
}
export async function emailVerificationStatus(id: string) {
  const user = await account(id), now = Date.now();
  const [challengeRecord, proof] = await Promise.all([challenges().findOne({ _id: user._id }), proofs().findOne({ _id: user._id })]);
  const challenge = challengeRecord?.emailVerification;
  const verified = proof?.emailSnapshot === user.email && proof.emailVersion === (user.emailVersion ?? 0) && proof.verifiedAt instanceof Date;
  if (verified) await activatePendingRegistration(user, proof.verifiedAt);
  const pending = !verified && challenge?.email === user.email && (challenge.emailVersion ?? 0) === (user.emailVersion ?? 0) && challengeRecord?.tokenVersion === (user.tokenVersion ?? 0)
    && challenge.delivery === 'sent' && !challenge.usedAt && challenge.expiresAt.getTime() > now && challenge.attempts < 5;
  return EmailVerificationStatus.parse({ success: true, data: { actorId: id, verified, deliveryConfigured: Boolean(accountEmailDeliveryConfig()),
    challengeId: pending ? challenge.challengeId : null, expiresAt: pending ? challenge.expiresAt.toISOString() : null,
    resendAfter: challengeRecord?.emailVerificationRate?.lastSentAt ? new Date(challengeRecord.emailVerificationRate.lastSentAt.getTime() + 60000).toISOString() : null,
  } });
}
export async function startEmailVerification(id: string) {
  const user = await account(id);
  const proof = await proofs().findOne({ _id: user._id });
  if (proof?.emailSnapshot === user.email && proof.emailVersion === (user.emailVersion ?? 0)) return emailVerificationStatus(id);
  const config = accountEmailDeliveryConfig();
  if (!config) throw new AppError('Email verification delivery is not configured', 503);
  const now = new Date(), challengeId = randomUUID(), code = String(randomInt(0, 1000000)).padStart(6, '0');
  const expiresAt = new Date(now.getTime() + 600000);
  // Atomic per-account admission survives multiple Auth processes and failed deliveries.
  await challenges().updateOne({ _id: user._id }, { $setOnInsert: { tokenVersion: user.tokenVersion ?? 0 } }, { upsert: true });
  const locked = await challenges().findOneAndUpdate({ _id: user._id,
    $and: [{ $or: [{ 'emailVerificationRate.lastSentAt': { $exists: false } }, { 'emailVerificationRate.lastSentAt': { $lte: new Date(now.getTime() - 60000) } }] },
      { $or: [{ 'emailVerificationRate.windowAt': { $exists: false } }, { 'emailVerificationRate.windowAt': { $lte: new Date(now.getTime() - 86400000) } },
        { 'emailVerificationRate.count': { $lt: 5 } }] }] }, [{ $set: {
      tokenVersion: user.tokenVersion ?? 0,
      purgeAt: new Date(now.getTime() + 172800000),
      emailVerification: { challengeId, email: user.email, emailVersion: user.emailVersion ?? 0, digest: digest(id, user.email, challengeId, code), expiresAt, attempts: 0, delivery: 'pending', usedAt: null },
      emailVerificationRate: { lastSentAt: now, windowAt: { $cond: [{ $gt: ['$emailVerificationRate.windowAt', new Date(now.getTime() - 86400000)] }, '$emailVerificationRate.windowAt', now] },
        count: { $cond: [{ $gt: ['$emailVerificationRate.windowAt', new Date(now.getTime() - 86400000)] }, { $add: [{ $ifNull: ['$emailVerificationRate.count', 0] }, 1] }, 1] } },
    } }], { returnDocument: 'after' });
  if (!locked) throw new AppError('Please wait before requesting another verification email', 429);
  try {
    await deliverAccountEmail(config, {
      id: challengeId, template: 'verify-account-email', to: user.email, code, expiresAt: expiresAt.toISOString(),
    });
    const sent = await challenges().updateOne({ _id: user._id,
      'emailVerification.challengeId': challengeId }, { $set: { 'emailVerification.delivery': 'sent' } });
    if (!sent.modifiedCount) throw new Error('Account changed');
  } catch {
    await challenges().updateOne({ _id: user._id, 'emailVerification.challengeId': challengeId }, { $set: { 'emailVerification.delivery': 'failed' } });
    throw new AppError('Verification email could not be sent. Please retry after a minute.', 503);
  }
  return emailVerificationStatus(id);
}
export async function confirmEmailVerification(id: string, challengeId: string, code: string) {
  const user = await account(id), now = new Date();
  const locked = await challenges().findOneAndUpdate({ _id: user._id, tokenVersion: user.tokenVersion ?? 0,
    'emailVerification.challengeId': challengeId, 'emailVerification.email': user.email,
    'emailVerification.emailVersion': user.emailVersion ?? 0,
    'emailVerification.expiresAt': { $gt: now }, 'emailVerification.attempts': { $lt: 5 },
    'emailVerification.delivery': 'sent', 'emailVerification.usedAt': null }, { $inc: { 'emailVerification.attempts': 1 } }, { returnDocument: 'after' });
  const stored = locked?.emailVerification?.digest;
  if (!stored || !/^[a-f0-9]{64}$/.test(stored) || !timingSafeEqual(Buffer.from(stored, 'hex'), Buffer.from(digest(id, user.email, challengeId, code), 'hex'))) {
    throw new AppError('Verification code is invalid or expired', 400);
  }
  const consumed = await challenges().updateOne({ _id: user._id, tokenVersion: user.tokenVersion ?? 0,
    'emailVerification.challengeId': challengeId, 'emailVerification.usedAt': null, 'emailVerification.expiresAt': { $gt: new Date() } },
  { $set: { 'emailVerification.usedAt': now }, $unset: { 'emailVerification.digest': '' } });
  if (!consumed.modifiedCount) throw new AppError('Verification code is invalid or expired', 400);
  const current = await account(id);
  if (current.email !== user.email || (current.emailVersion ?? 0) !== (user.emailVersion ?? 0) || (current.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
    throw new AppError('Account changed. Request a new verification code.', 400);
  }
  await proofs().updateOne({ _id: user._id }, { $set: { emailSnapshot: user.email, emailVersion: user.emailVersion ?? 0, verifiedAt: now } }, { upsert: true });
  await activatePendingRegistration(user, now);
  return emailVerificationStatus(id);
}
