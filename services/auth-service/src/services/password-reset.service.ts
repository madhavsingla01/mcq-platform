import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import env from '../config/env.js';
import { AppError } from '../middleware/error.middleware.js';
import User from '../models/User.model.js';
import { validateNewPassword } from '../utils/password.js';
import { isRecord } from '../utils/requestValues.js';
import { deliverAccountEmail } from './account-email.service.js';
import { activeSessionFilter } from './session.service.js';

const dayMs = 24 * 60 * 60 * 1000;

interface PasswordResetChallenge {
  id: string;
  digest: string;
  expiresAt: Date;
  email: string;
  emailVersion: number;
  tokenVersion: number;
}

interface PasswordResetRecord {
  _id: Types.ObjectId;
  day: string;
  count: number;
  lastRequestedAt: Date;
  purgeAt: Date;
  challenge?: PasswordResetChallenge;
}

function records() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Password reset requires a database connection');
  return db.collection<PasswordResetRecord>('authpasswordresets');
}

export async function initializePasswordReset() {
  await records().createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 });
}

function digest(code: string) {
  return createHmac('sha256', env.JWT_SECRET).update('password-reset-v1:').update(code).digest('hex');
}

const accountFor = (email: string) => User.findOne({
  email: email.trim().toLowerCase(),
  isActive: { $ne: false },
  isDeleted: { $ne: true },
  isSuspended: { $ne: true },
}).select('email tokenVersion emailVersion').lean();

const invalidCode = () => new AppError('Reset code is invalid or expired', 400);

export async function requestPasswordReset(email: string, delivery: Parameters<typeof deliverAccountEmail>[0]) {
  const user = await accountFor(email);
  if (!user) return;

  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const id = randomUUID();
  const code = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000);
  const challenge: PasswordResetChallenge = {
    id, digest: digest(code), expiresAt,
    email: user.email, emailVersion: user.emailVersion ?? 0, tokenVersion: user.tokenVersion ?? 0,
  };

  try {
    await records().updateOne({
      _id: user._id,
      lastRequestedAt: { $not: { $gt: new Date(now.getTime() - 60 * 1000) } },
      $or: [{ day: { $ne: day } }, { count: { $lt: 5 } }],
    }, [{ $set: {
      count: { $cond: [{ $eq: ['$day', day] }, { $add: ['$count', 1] }, 1] },
      day,
      lastRequestedAt: now,
      purgeAt: new Date(now.getTime() + 2 * dayMs),
      challenge: { $literal: challenge },
    } }], { upsert: true });
  } catch (error) {
    // A concurrent request or a request over quota matches the existing unique account key.
    if (isRecord(error) && error.code === 11000) return;
    throw error;
  }

  try {
    await deliverAccountEmail(delivery, {
      id, template: 'reset-account-password', to: user.email, code, expiresAt: expiresAt.toISOString(),
    });
  } catch {
    await records().updateOne({ _id: user._id, 'challenge.id': id }, { $unset: { challenge: '' } });
    throw new Error('Password reset delivery unavailable');
  }
}

export async function resetPassword(email: string, code: unknown, password: unknown) {
  validateNewPassword(password);
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) throw invalidCode();
  const user = await accountFor(email);
  if (!user) throw invalidCode();
  const emailVersion = user.emailVersion ?? 0;
  const tokenVersion = user.tokenVersion ?? 0;

  // Claim the capability before hashing. A concurrent confirmation can use it only once.
  const claimed = await records().updateOne({
    _id: user._id,
    'challenge.digest': digest(code),
    'challenge.expiresAt': { $gt: new Date() },
    'challenge.email': user.email,
    'challenge.emailVersion': emailVersion,
    'challenge.tokenVersion': tokenVersion,
  }, { $unset: { challenge: '' } });
  if (!claimed.modifiedCount) throw invalidCode();

  const updated = await User.updateOne({
    ...activeSessionFilter(user._id, tokenVersion),
    email: user.email,
    emailVersion: emailVersion === 0 ? { $in: [0, null] } : emailVersion,
  }, {
    $set: { password: await bcrypt.hash(password, 12), tokenVersion: tokenVersion + 1, sessions: [], lockUntil: null, failedLoginAttempts: 0 },
    $unset: { refreshToken: '' },
  });
  if (!updated.modifiedCount) throw invalidCode();
  return user._id;
}
