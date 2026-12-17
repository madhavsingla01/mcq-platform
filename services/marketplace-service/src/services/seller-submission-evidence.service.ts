import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { EmailVerificationStatus } from '@quizfocus/contracts/v1/email-verification.js';
import type { SellerFields } from '@quizfocus/contracts/v1/seller.js';
import { AppError } from '../middleware/error.middleware.js';
import SellerVerification from '../models/SellerVerification.model.js';

/** Bound to the current user session; proof stays owned by Auth instead of a shared User model. */
async function verifiedEmail(ownerId: string, token: string, path = '/api/v1/auth/me/email-verification') {
  try {
    const origin = new URL(process.env.AUTH_SERVICE_URL || 'http://127.0.0.1:5001');
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Invalid Auth origin');
    const response = await fetch(new URL(path, origin), { redirect: 'error',
      signal: AbortSignal.timeout(3000), headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error('No proof'); }
    const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
    try { for (;;) { const chunk = await reader.read(); if (chunk.done) break;
      size += chunk.value.byteLength; if (size > 16384) throw new Error('Invalid proof'); chunks.push(chunk.value);
    } } finally { await reader.cancel(); }
    const raw: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const checked = EmailVerificationStatus.safeParse(raw);
    if (!checked.success || checked.data.data.actorId !== ownerId) throw new Error('Mismatched proof');
    return checked.data.data.verified;
  } catch { throw new AppError('Account email verification could not be checked', 503); }
}
export async function reviewEmailVerified(ownerId: string) {
  const key = process.env.AUTH_MARKETPLACE_PROOF_KEY;
  if (!key || Buffer.byteLength(key) < 32) throw new AppError('Account verification delegation is not configured', 503);
  const path = `/internal/email-verification/${ownerId}`;
  const token = jwt.sign({ scope: 'read_email_verification', method: 'GET', path }, key,
    { algorithm: 'HS256', issuer: 'marketplace-service', audience: 'auth-service', subject: ownerId, expiresIn: 30 });
  return verifiedEmail(ownerId, token, path);
}
export async function providerVerificationEvidence(ownerId: string, fields: SellerFields) {
  const proofs = await SellerVerification.find({ userId: ownerId, country: fields.country,
    environment: process.env.NODE_ENV === 'production' ? 'live' : 'test', status: 'VERIFIED', observedAt: { $lte: new Date() }, validUntil: { $gt: new Date() } }).select('kind').lean();
  return { identityVerified: proofs.some(proof => proof.kind === 'identity'), taxVerified: proofs.some(proof => proof.kind === 'tax') };
}
export async function submissionEvidence(ownerId: string, token: string, sessionId: string | undefined, fields: SellerFields) {
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Account verification is unavailable', 503);
  const [emailVerified, user, proofs] = await Promise.all([
    verifiedEmail(ownerId, token),
    db.collection<{ sessions?: { sessionId: string; createdAt: Date; expiresAt: Date }[] }>('users')
      .findOne({ _id: new mongoose.Types.ObjectId(ownerId) }, { projection: { sessions: 1 } }),
    providerVerificationEvidence(ownerId, fields),
  ]);
  const session = sessionId ? user?.sessions?.find(item => item.sessionId === sessionId) : undefined;
  const createdAt = session?.createdAt instanceof Date ? session.createdAt.getTime() : 0;
  return { emailVerified, sessionRiskCleared: Boolean(session && createdAt <= Date.now() && createdAt > Date.now() - 900000 && session.expiresAt > new Date()),
    ...proofs };
}
