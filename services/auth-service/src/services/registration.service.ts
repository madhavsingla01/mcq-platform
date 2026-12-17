import User, { defaultPreferences } from '../models/User.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { validateNewPassword } from '../utils/password.js';
import { isRecord } from '../utils/requestValues.js';
import { stageAccountLifecycleEvent } from './account-lifecycle-events.service.js';
import env from '../config/env.js';

const USERNAME_PATTERN = /^[a-z0-9_.]{3,30}$/;
const allowedFields = new Set(['name', 'username', 'email', 'password', 'termsAccepted', 'privacyAccepted']);

function validAgreementUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

interface Agreement {
  version: string;
  url: string;
}

type RegistrationPolicy = { available: true; terms: Agreement; privacy: Agreement } |
  { available: false; terms: null; privacy: null };

export function getRegistrationPolicy(): RegistrationPolicy {
  const { AUTH_TERMS_VERSION, AUTH_TERMS_URL, AUTH_PRIVACY_VERSION, AUTH_PRIVACY_URL } = env;
  const configured = /^[\w.-]{1,80}$/.test(AUTH_TERMS_VERSION) &&
    /^[\w.-]{1,80}$/.test(AUTH_PRIVACY_VERSION) &&
    validAgreementUrl(AUTH_TERMS_URL) && validAgreementUrl(AUTH_PRIVACY_URL);
  return configured
    ? { available: true, terms: { version: AUTH_TERMS_VERSION, url: AUTH_TERMS_URL },
      privacy: { version: AUTH_PRIVACY_VERSION, url: AUTH_PRIVACY_URL } }
    : { available: false, terms: null, privacy: null };
}

function validateInput(input: unknown) {
  if (!isRecord(input) ||
      Object.keys(input).some(key => !allowedFields.has(key))) {
    throw new AppError('Registration request contains unsupported fields', 400);
  }

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (name.length < 2 || name.length > 50) throw new AppError('Display name must be 2–50 characters', 400);
  if (!USERNAME_PATTERN.test(username)) {
    throw new AppError('Username must be 3–30 characters using letters, numbers, underscores, or dots', 400);
  }
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Please provide a valid email address', 400);
  }
  if (typeof input.password !== 'string') throw new AppError('Please provide a valid password', 400);
  validateNewPassword(input.password);
  if (input.termsAccepted !== true || input.privacyAccepted !== true) {
    throw new AppError('You must accept the Terms of Service and Privacy Policy', 400);
  }
  return { name, username, email, password: input.password };
}

export async function registerAccount(input: unknown, requestId?: string) {
  const policy = getRegistrationPolicy();
  if (!policy.available) throw new AppError('Registration is temporarily unavailable. Please try again later.', 503);

  const { name, username, email, password } = validateInput(input);
  const user = new User({
    name,
    username,
    email,
    password,
    role: 'user',
    accountStatus: 'pending_verification',
    preferences: defaultPreferences(),
    consentRecords: [
      { agreementType: 'terms', agreementVersion: policy.terms.version, acceptedAt: new Date() },
      { agreementType: 'privacy', agreementVersion: policy.privacy.version, acceptedAt: new Date() },
    ],
  });
  stageAccountLifecycleEvent(user, 'user.registered.v1', requestId);

  try {
    await user.save();
    return user;
  } catch (error) {
    if (isRecord(error) && error.code === 11000) {
      const keyPattern = isRecord(error.keyPattern) ? error.keyPattern : {};
      const message = typeof error.message === 'string' ? error.message : '';
      if (keyPattern.username || message.includes('username')) {
        throw new AppError('That username is unavailable. Please choose another.', 409);
      }
      if (keyPattern.email || message.includes('email')) {
        throw new AppError('Unable to complete registration. If you already have an account, sign in or reset your password.', 400);
      }
    }
    throw error;
  }
}
