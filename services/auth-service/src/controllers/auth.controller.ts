/**
 * Auth controller — register, login, logout, refresh, me.
 */

import { verifySessionToken, isCurrentSession, readSessionToken } from '../utils/sessionToken.js';
import type { SessionClaims } from '../utils/sessionToken.js';
import { cookiesFrom, isRecord } from '../utils/requestValues.js';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type { Request } from 'express';
import type { FilterQuery } from 'mongoose';
import User, { defaultPreferences } from '../models/User.model.js';
import type { UserFields } from '../models/User.model.js';
import env from '../config/env.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { setCsrfCookie } from '../middleware/csrf.middleware.js';
import { activeSessionFilter, clearAuthCookies, endSession, issueSession, rotateSession } from '../services/session.service.js';
import { validatePreferences, preferenceUpdates } from '../utils/preferences.js';
import { validateNewPassword } from '../utils/password.js';
import { auditSession } from '../services/security-audit.service.js';
import { MongoAccountCleanupStore, runAccountCleanup, withAccountTransaction } from '../services/account-cleanup.service.js';
import { getRegistrationPolicy, registerAccount } from '../services/registration.service.js';
import { startEmailVerification } from '../services/email-verification.service.js';
import { clearRegistrationSession, issueRegistrationSession } from '../services/registration-session.service.js';
import { ProfileUpdateRequest, ProfileImageSelectionRequest, ProfileSearchQuery } from '@quizfocus/contracts/v1/profile.js';
import { validateProfileImage } from '../services/profile-image.service.js';

const sessionToken = readSessionToken;

// A missing user takes the same bcrypt work as an incorrect password.
const DUMMY_PASSWORD_HASH = '$2a$12$cI2i4CP66nRSFHnA6/edMOy0UJWBy5k12wBusX9mlL.fkSHxt8k7K';

async function generateUniqueUsername(name: string) {
  const base = (name || 'user').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 20) || 'user';
  for (let attempt = 0; attempt < 5; attempt++) {
    const username = `${base}_${crypto.randomBytes(4).toString('hex')}`;
    if (!await User.exists({ username })) return username;
  }
  throw new AppError('Unable to prepare this account. Please try again later.', 503);
}

function authenticatedAccount(req: Pick<Request, 'user'>) {
  if (!req.user) throw new AppError('Not authenticated. Please log in.', 401);
  return req.user;
}

async function sendVerification(userId: string): Promise<'sent' | 'retry_required'> {
  try {
    await startEmailVerification(userId);
    return 'sent';
  } catch (error) {
    if (isRecord(error) && (error.statusCode === 429 || error.statusCode === 503)) return 'retry_required';
    throw error;
  }
}

/**
 * GET /api/auth/bootstrap
 * Returns the current session state without using 401 for anonymous users.
 */
export const bootstrapSession = catchAsync(async (req, res) => {
  const cookies = cookiesFrom(req);
  let claims: SessionClaims | undefined;
  try { claims = verifySessionToken(cookies.accessToken, env.JWT_SECRET); }
  catch { /* Try the refresh cookie if the access cookie has expired. */ }

  let user = claims
    ? await User.findOne(activeSessionFilter(claims.id, claims.tokenVersion ?? 0)).select('+sessions')
    : null;
  if (user && claims && (!isCurrentSession(user, claims) || (!claims.sid && cookies.refreshToken))) user = null;
  if (user) {
    const csrfToken = cookies.csrfToken;
    setCsrfCookie(res, typeof csrfToken === 'string' && /^[a-f\d]{64}$/i.test(csrfToken) ? csrfToken : undefined);
    user.set('sessions', undefined);
  } else {
    user = await rotateSession(req, res);
  }

  res.json({ success: true, data: { authenticated: Boolean(user), user } });
});

/**
 * POST /api/auth/register
 */
export const register = catchAsync(async (req, res) => {
  const user = await registerAccount(req.body, req.get('x-request-id'));
  clearAuthCookies(res);
  issueRegistrationSession(user, req, res);
  await auditSession(req, 'register', 'succeeded', user._id);

  const verificationDelivery = await sendVerification(user._id.toHexString());

  res.status(201).json({
    success: true,
    message: verificationDelivery === 'sent'
      ? 'Account created. Verify your email to activate it.'
      : 'Account created, but the verification email was not sent. Request another code to continue.',
    data: { user, verificationDelivery },
  });
});

export const registrationPolicy = catchAsync(async (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ success: true, data: getRegistrationPolicy() });
});

/**
 * POST /api/auth/login
 */
export const login = catchAsync(async (req, res, next) => {
  const { email, identifier, password } = isRecord(req.body) ? req.body : {};
  const idValue = email !== undefined ? email : identifier;

  if (
    typeof idValue !== 'string' || !idValue ||
    typeof password !== 'string' || !password || password.length > 1024
  ) {
    return next(new AppError('Please provide valid email and password strings', 400));
  }

  const queryIdentifier = idValue.trim();
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(queryIdentifier);
  const user = await User.findOne(
    isEmail
      ? { email: queryIdentifier.toLowerCase() }
      : { username: queryIdentifier.toLowerCase() }
  ).select('+password');
  if (!user) {
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
    await auditSession(req, 'login', 'denied');
    return next(new AppError('Invalid email or password', 401));
  }

  // Account lockout protection against brute force
  if (user.lockUntil && user.isLocked()) {
    const remainingMinutes = Math.ceil((user.lockUntil.getTime() - Date.now()) / (60 * 1000));
    return next(
      new AppError(
        `Account temporarily locked due to repeated failed logins. Please try again in ${remainingMinutes} minute(s).`,
        429
      )
    );
  }

  if (!(await user.comparePassword(password))) {
    await user.incrementLoginAttempts();
    await auditSession(req, 'login', 'denied', user._id);
    return next(new AppError('Invalid email or password', 401));
  }

  // Prevent deleted accounts from logging in
  if (user.isDeleted || user.isActive === false) {
    return next(new AppError('This account has been deleted or deactivated.', 403));
  }

  if (user.isSuspended) {
    return next(new AppError(`Account is suspended: ${user.suspensionReason || 'Please contact platform administration.'}`, 403));
  }

  // Reset login attempts counter upon successful login
  await user.resetLoginAttempts();

  // Backfill username and userCode for existing users
  let needsSave = false;
  if (!user.username) {
    user.username = await generateUniqueUsername(user.name);
    needsSave = true;
  }
  if (!user.userCode) {
    user.userCode = 'USR-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    needsSave = true;
  }

  if (needsSave) await user.save({ validateBeforeSave: false });
  if (user.accountStatus === 'pending_verification') {
    clearAuthCookies(res);
    issueRegistrationSession(user, req, res);
    await auditSession(req, 'login', 'verification_required', user._id);
    const verificationDelivery = await sendVerification(user._id.toHexString());
    user.set('password', undefined);
    return res.json({
      success: true,
      message: 'Verify your email address to activate your account.',
      data: { user, verificationDelivery, requiresEmailVerification: true },
    });
  }

  await issueSession(user, req, res);
  clearRegistrationSession(res);
  await auditSession(req, 'login', 'succeeded', user._id);

  // Remove password from response
  user.set('password', undefined);

  res.json({
    success: true,
    message: 'Logged in successfully',
    data: { user },
  });
});

/**
 * POST /api/auth/logout
 */
export const logout = catchAsync(async (req, res) => {
  const userId = await endSession(req);
  clearAuthCookies(res);
  clearRegistrationSession(res);
  if (userId) await auditSession(req, 'logout', 'revoked', userId);
  res.json({ success: true, message: 'Logged out successfully' });
});

/**
 * POST /api/auth/refresh
 */
export const refresh = catchAsync(async (req, res, next) => {
  const user = await rotateSession(req, res);
  if (!user) {
    // A stale response from another tab must not clear newly issued cookies.
    await auditSession(req, 'refresh', 'denied');
    return next(new AppError('Invalid refresh token', 401));
  }
  res.json({ success: true, message: 'Token refreshed' });
});

/**
 * GET /api/auth/me
 */
export const getMe = catchAsync(async (req, res) => {
  res.json({
    success: true,
    data: { user: authenticatedAccount(req) },
  });
});

export const resetPreferences = catchAsync(async (req, res) => {
  const actor = authenticatedAccount(req);
  const preferences = defaultPreferences();
  const result = await User.updateOne(activeSessionFilter(actor._id, actor.tokenVersion ?? 0), {
    $set: { preferences },
  });
  if (!result.matchedCount) throw new AppError('Session changed. Please sign in again.', 401);
  res.json({ success: true, data: { preferences } });
});

/**
 * PATCH /api/auth/me
 * Update current user's profile (name, email, avatar, preferences)
 */
export const updateMe = catchAsync(async (req, res, next) => {
  const actor = authenticatedAccount(req);
  const input = ProfileUpdateRequest.safeParse(req.body);
  if (!input.success) throw new AppError('Check the profile fields', 400, input.error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })));
  const { currentPassword, oldPassword, confirmPassword, ...updates } = input.data;
  const oldPass = currentPassword || oldPassword;
  const version = actor.tokenVersion ?? 0;
  const sessionFilter = activeSessionFilter(actor._id, version);
  const changedFields = Object.values(updates).filter(value => value !== undefined).length;

  if (changedFields === 0) {
    return next(new AppError('No valid fields to update', 400));
  }

  const preferencePatch = updates.preferences === undefined
    ? null : preferenceUpdates(validatePreferences(updates.preferences));

  // Preferences use atomic leaf updates: two tabs can change separate settings
  // without replacing the entire preferences document with an older snapshot.
  if (preferencePatch && changedFields === 1) {
    const user = Object.keys(preferencePatch).length
      ? await User.findOneAndUpdate(sessionFilter, { $set: preferencePatch }, { new: true, runValidators: true })
      : await User.findOne(sessionFilter);
    if (!user) return next(new AppError('Session changed. Please sign in again.', 401));
    return res.json({ success: true, message: 'Preferences updated', data: { user } });
  }

  // Password change requires old password verification and confirmation
  if (updates.password !== undefined) {
    validateNewPassword(updates.password);
    if (!oldPass) {
      return next(new AppError('Please enter your current (old) password first', 400));
    }
    if (confirmPassword !== updates.password) {
      return next(new AppError('Password confirmation does not match', 400));
    }
  }

  let user = await User.findById(actor._id).select('+password');
  if (!user) return next(new AppError('User not found', 404));

  const newEmail = updates.email !== undefined && updates.email.trim().toLowerCase() !== user.email ? updates.email : undefined;
  if (newEmail !== undefined || updates.password !== undefined) {
    if (typeof oldPass !== 'string' || !oldPass || oldPass.length > 1024) {
      return next(new AppError('Current password is required', 400));
    }
    const isOldMatch = await user.comparePassword(oldPass);
    if (!isOldMatch) {
      return next(new AppError('Incorrect current (old) password', 400));
    }
  }

  if (updates.username !== undefined && updates.username !== user.username) {
    return next(new AppError('Username cannot be changed after it is assigned', 400));
  }

  if (updates.name !== undefined) user.name = updates.name;
  user.$where = { ...user.$where, ...sessionFilter };
  if (newEmail !== undefined) {
    const emailVersion = user.emailVersion ?? 0;
    user.$where.emailVersion = emailVersion === 0 ? { $in: [0, null] } : emailVersion;
    user.email = newEmail;
    user.emailVersion = emailVersion + 1;
  }
  if (updates.avatar !== undefined && updates.avatar !== (user.avatar || '')) {
    await validateProfileImage(updates.avatar, 'profile-avatar', String(user._id), sessionToken(req)); user.avatar = updates.avatar;
  }
  if (updates.banner !== undefined && updates.banner !== (user.banner || '')) {
    await validateProfileImage(updates.banner, 'profile-banner', String(user._id), sessionToken(req)); user.banner = updates.banner;
  }
  if (updates.phone !== undefined) user.phone = updates.phone;
  if (updates.dateOfBirth !== undefined) {
    user.dateOfBirth = updates.dateOfBirth ? new Date(updates.dateOfBirth) : null;
  }
  if (updates.gender !== undefined) user.gender = updates.gender;
  if (updates.age !== undefined) user.age = updates.age;
  if (updates.address !== undefined) user.set('address', updates.address);
  if (updates.bio !== undefined) user.bio = updates.bio;
  if (updates.isPrivate !== undefined) {
    user.isPrivate = Boolean(updates.isPrivate);
    user.isProfilePublic = !updates.isPrivate;
  }
  if (updates.isProfilePublic !== undefined) {
    user.isProfilePublic = Boolean(updates.isProfilePublic);
    user.isPrivate = !updates.isProfilePublic;
  }
  if (updates.socialLinks !== undefined) {
    const socialLinks = updates.socialLinks
      .map((link) => ({
        platform: String(link.platform || 'Website').trim().slice(0, 40),
        url: String(link.url || '').trim().slice(0, 500),
      }))
      .filter((link) => link.url)
      .slice(0, 12);
    user.set('socialLinks', socialLinks);
  }

  if (updates.password !== undefined) {
    user.password = updates.password;
    user.tokenVersion = version + 1;
    user.refreshToken = null;
    user.set('sessions', []);
  }

  try {
    await user.save({ validateBeforeSave: true });
  } catch (error) {
    if (error instanceof Error && error.name === 'DocumentNotFoundError') {
      return next(new AppError('Session changed. Please sign in again.', 401));
    }
    throw error;
  }
  if (updates.password !== undefined) {
    await auditSession(req, 'password_change', 'revoked', user._id);
    await issueSession(user, req, res, { preserveVersion: true });
  }
  if (newEmail !== undefined) await auditSession(req, 'email_change', 'succeeded', user._id);
  if (preferencePatch && Object.keys(preferencePatch).length) {
    user = await User.findOneAndUpdate(activeSessionFilter(user._id, user.tokenVersion ?? 0), { $set: preferencePatch }, { new: true, runValidators: true });
    if (!user) return next(new AppError('Session changed. Please sign in again.', 401));
  }
  // Ensure sensitive fields are not returned
  user.set('password', undefined);
  user.set('refreshToken', undefined);

  res.json({ success: true, message: 'Profile updated', data: { user } });
});

/** Return the authenticated user's active, per-device sessions. */
export const getSessions = catchAsync(async (req, res) => {
  if (!req.authSessionId) await rotateSession(req, res);
  const now = Date.now();
  const sessions = (req.activeSessions || [])
    .filter(session => new Date(session.expiresAt).getTime() > now)
    .map(session => ({
      sessionId: session.sessionId,
      device: session.device,
      deviceType: session.deviceType,
      browser: session.browser,
      operatingSystem: session.operatingSystem,
      ipAddress: session.ipAddress,
      location: session.location ? {
        latitude: session.location.latitude,
        longitude: session.location.longitude,
        accuracy: session.location.accuracy,
        capturedAt: session.location.capturedAt,
      } : null,
      locale: session.locale,
      timeZone: session.timeZone,
      language: session.language,
      userAgent: session.userAgent,
      createdAt: session.createdAt,
      lastActiveAt: session.lastActiveAt,
      expiresAt: session.expiresAt,
      isCurrent: session.sessionId === req.authSessionId,
    }))
    .sort((a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime());

  const sessionViews = req.authSessionId ? sessions : [{
    sessionId: null,
    device: 'This browser (legacy session)',
    createdAt: null,
    lastActiveAt: new Date(),
    expiresAt: null,
    isCurrent: true,
    legacy: true,
  }, ...sessions];
  res.json({ success: true, data: { sessions: sessionViews, currentSessionId: req.authSessionId || null } });
});

export const revokeSession = catchAsync(async (req, res, next) => {
  const actor = authenticatedAccount(req);
  const { sessionId } = req.params;
  const currentPassword = isRecord(req.body) ? req.body.currentPassword : undefined;
  if (typeof sessionId !== 'string' ||
      !/^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(sessionId)) {
    return next(new AppError('Invalid session ID', 400));
  }
  if (typeof currentPassword !== 'string' || !currentPassword) {
    return next(new AppError('Current password is required', 400));
  }
  if (sessionId === req.authSessionId) {
    return next(new AppError('Use sign out to end the current session.', 400));
  }
  const user = await User.findById(actor._id).select('+password');
  if (!user || !(await user.comparePassword(currentPassword))) {
    return next(new AppError('Incorrect current password', 400));
  }
  const result = await User.updateOne(
    { _id: actor._id, tokenVersion: actor.tokenVersion, 'sessions.sessionId': sessionId },
    { $pull: { sessions: { sessionId } } }
  );
  if (!result.modifiedCount) return next(new AppError('Session not found or already signed out', 404));
  await auditSession(req, 'session_revocation', 'revoked', actor._id);
  res.json({ success: true, message: 'Session signed out' });
});

/** Revoke every other session while keeping this browser signed in. */
export const revokeOtherSessions = catchAsync(async (req, res, next) => {
  const actor = authenticatedAccount(req);
  const currentPassword = isRecord(req.body) ? req.body.currentPassword : undefined;
  if (typeof currentPassword !== 'string' || !currentPassword) {
    return next(new AppError('Current password is required', 400));
  }
  const user = await User.findById(actor._id).select('+password');
  if (!user || !(await user.comparePassword(currentPassword))) {
    return next(new AppError('Incorrect current password', 400));
  }
  const version = actor.tokenVersion ?? 0;
  const refreshed = await User.findOneAndUpdate(activeSessionFilter(user._id, version), {
    $set: { tokenVersion: version + 1, refreshToken: null, sessions: [] },
  }, { new: true });
  if (!refreshed) return next(new AppError('Session changed. Please sign in again.', 401));
  await auditSession(req, 'session_revocation', 'revoked', refreshed._id);
  await issueSession(refreshed, req, res, { preserveVersion: true });
  res.json({ success: true, message: 'Other sessions signed out', data: { user: refreshed } });
});

export const deleteAccount = catchAsync(async (req, res, next) => {
  const actor = authenticatedAccount(req);
  const userId = actor._id;
  const requestedAt = new Date();
  const userCode = actor.userCode || ('USR-' + crypto.randomBytes(4).toString('hex').toUpperCase());
  const password = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
  // Claim deletion once and revoke access before relationship cleanup. Concurrent calls cannot decrement twice.
  const deleted = await withAccountTransaction(session => User.findOneAndUpdate(activeSessionFilter(userId, actor.tokenVersion ?? 0), {
    $set: {
      isDeleted: true, deletedAt: new Date(), isActive: false, name: 'Deleted User',
      username: `deleted_${userCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`, email: `deleted_${userId.toHexString()}@deleted.quizfocus.com`,
      avatar: '', banner: '', bio: '', phone: '', dateOfBirth: null, age: null, gender: 'prefer_not_to_say',
      address: {}, socialLinks: [], preferences: defaultPreferences(), isPrivate: true, isProfilePublic: false,
      refreshToken: null, sessions: [], password,
      followersCount: 0, followingCount: 0, userCode,
      deletionCleanup: { requestedAt, nextAttemptAt: requestedAt, attempts: 0 },
    },
    $inc: { tokenVersion: 1, emailVersion: 1 },
  }, { new: true }).session(session ?? null).exec());
  if (!deleted) return next(new AppError('Session changed. Please sign in again.', 401));
  clearAuthCookies(res);
  await auditSession(req, 'account_deletion', 'revoked', userId);

  let cleanupPending = true;
  try {
    cleanupPending = (await runAccountCleanup(new MongoAccountCleanupStore(), userId)).pending;
  } catch {
    // Revocation/anonymization and durable work are already committed; the worker will resume cleanup.
    console.error(JSON.stringify({ category: 'identity-security', event: 'account_cleanup_queued', actorId: String(userId) }));
  }
  res.json({
    success: true,
    message: 'Account deleted successfully. Quizzes and comments are preserved and marked as Deleted User.',
    data: { cleanupPending },
  });
});

/**
 * GET /api/auth/check-username
 */
export const checkUsername = catchAsync(async (req, res) => {
  const { username } = req.query;
  if (!username) {
    return res.json({ success: true, available: false, message: 'Username is required' });
  }

  // Regex validation
  const normalized = typeof username === 'string' ? username.trim().toLowerCase() : '';
  const isValid = /^[a-z0-9_.]+$/.test(normalized);
  if (!isValid || normalized.length < 3 || normalized.length > 30) {
    return res.json({ success: true, available: false, message: 'Invalid username format' });
  }

  // Check if taken by someone else
  // If the user is logged in, they can check if it's theirs
  const existing = await User.findOne({ username: normalized });
  if (existing) {
    // If it's the current user's own username, say it's available (for them)
    if (req.user && existing._id.toString() === req.user._id.toString()) {
      return res.json({ success: true, available: true });
    }
    return res.json({ success: true, available: false, message: 'Username is already taken' });
  }

  res.json({ success: true, available: true });
});

/**
 * @desc    Search users by username prefix (for invite-only suggestions)
 * @route   GET /api/v1/auth/users/search?q=...
 * @access  Optional auth
 */
export const searchUsers = catchAsync(async (req, res) => {
  const input = ProfileSearchQuery.safeParse(req.query);
  if (!input.success) throw new AppError('Invalid member search filters', 400);
  const { q, page, limit, sort } = input.data;
  const skip = (page - 1) * limit;

  const query: FilterQuery<UserFields> = {
    isActive: { $ne: false }, isDeleted: { $ne: true }, isSuspended: { $ne: true },
    isProfilePublic: { $ne: false },
    isPrivate: { $ne: true },
    'preferences.searchDiscovery': { $ne: false },
  };

  if (q) {
    const sanitized = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(sanitized, 'i');
    query.$or = [{ username: regex }, { name: regex }, { bio: regex }];
  }

  let sortCriteria: Partial<Record<'followersCount' | 'quizCount' | 'createdAt' | '_id', -1>> =
    { followersCount: -1, quizCount: -1, createdAt: -1 };
  if (sort === 'quizzes') {
    sortCriteria = { quizCount: -1, followersCount: -1, createdAt: -1 };
  } else if (sort === 'recent') {
    sortCriteria = { createdAt: -1, followersCount: -1 };
  } else if (q) {
    sortCriteria = { followersCount: -1, quizCount: -1 };
  }
  sortCriteria._id = -1;

  const [users, total] = await Promise.all([
    User.find(query)
      .select('username name avatar bio followersCount followingCount quizCount isPrivate isProfilePublic createdAt')
      .sort(sortCriteria)
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(query),
  ]);

  const pages = Math.ceil(total / limit) || 1;
  res.status(200).json({
    success: true,
    data: {
      creators: users,
      users,
      pagination: {
        total,
        page,
        limit,
        pages,
        hasMore: page < pages,
      },
    },
  });
});

export const uploadUserBanner = catchAsync(async (req, res) => {
  const actor = authenticatedAccount(req);
  const input = ProfileImageSelectionRequest.safeParse(req.body);
  if (!input.success) throw new AppError('Upload a validated image before setting a profile banner', 400);
  const bannerUrl = input.data.imageUrl;
  await validateProfileImage(bannerUrl, 'profile-banner', actor._id.toHexString(), sessionToken(req));
  const user = await User.findOneAndUpdate(activeSessionFilter(actor._id, actor.tokenVersion ?? 0), { $set: { banner: bannerUrl } }, { new: true, runValidators: true });
  if (!user) throw new AppError('Session changed. Please sign in again.', 401);

  res.json({
    success: true,
    data: {
      banner: user.banner,
      user,
    },
  });
});

export const uploadUserAvatar = catchAsync(async (req, res) => {
  const actor = authenticatedAccount(req);
  const input = ProfileImageSelectionRequest.safeParse(req.body);
  if (!input.success) throw new AppError('Upload a validated image before setting a profile avatar', 400);
  const avatarUrl = input.data.imageUrl;
  await validateProfileImage(avatarUrl, 'profile-avatar', actor._id.toHexString(), sessionToken(req));
  const user = await User.findOneAndUpdate(activeSessionFilter(actor._id, actor.tokenVersion ?? 0), { $set: { avatar: avatarUrl } }, { new: true, runValidators: true });
  if (!user) throw new AppError('Session changed. Please sign in again.', 401);

  res.json({
    success: true,
    data: {
      avatar: avatarUrl,
    },
  });
});

export const removeUserBanner = catchAsync(async (req, res) => {
  const actor = authenticatedAccount(req);
  const user = await User.findOneAndUpdate(activeSessionFilter(actor._id, actor.tokenVersion ?? 0), { $set: { banner: '' } }, { new: true });
  if (!user) throw new AppError('Session changed. Please sign in again.', 401);

  res.json({
    success: true,
    data: {
      banner: '',
      user,
    },
  });
});

export default {
  bootstrapSession,
  register,
  login,
  logout,
  refresh,
  getMe,
  updateMe,
  uploadUserAvatar,
  uploadUserBanner,
  removeUserBanner,
  deleteAccount,
  checkUsername,
  searchUsers,
};
