import { z } from 'zod';
import { UserPreferencesInput } from './social.js';
import { ObjectId } from './domain.js';
import { successResponse } from './http.js';

const text = (max: number) => z.string().trim().max(max).refine(value => !/[\u0000-\u001f\u007f]/u.test(value), 'Control characters are not permitted');
export const ProfileImageUrl = z.string().regex(/^\/media\/assets\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/image$/i);
export const ProfileImageSelectionRequest = z.object({ imageUrl: ProfileImageUrl }).strict();
export const ProfileIdentifier = z.string().trim().min(1).max(101).regex(/^@?[a-z\d_.]+$/i)
  .transform(value => value.replace(/^@/, '').toLowerCase()).refine(value => value !== '.' && value !== '..');
export const ProfileAccessResponse = successResponse(z.object({
  actorId: ObjectId, targetId: ObjectId, canViewProfile: z.boolean(), canViewDetails: z.boolean(),
  isBlocked: z.boolean(), isBlockedBy: z.boolean(),
}).strict().refine(value => value.canViewProfile === !value.isBlockedBy
  && (!value.canViewDetails || (value.canViewProfile && !value.isBlocked && !value.isBlockedBy)), 'Inconsistent profile permission response'));
export const ProfileFollowResponse = successResponse(z.object({ profile: z.object({
  _id: ObjectId, name: z.string().max(200), username: z.string().max(100).optional(),
  avatar: z.string().max(2048).optional(), banner: z.string().max(2048).optional(), bio: z.string().max(2000).optional(),
  quizCount: z.number().optional(), followersCount: z.number().optional(), followingCount: z.number().optional(), activityCount: z.number().optional(),
  isPrivate: z.boolean().optional(), isProfilePublic: z.boolean().optional(), isFollowing: z.boolean(),
  createdAt: z.iso.datetime().optional(), socialLinks: z.union([
    z.array(z.object({ platform: z.string().max(40), url: z.string().max(500) })).max(12),
    z.object({ website: z.string().max(500).optional(), personalId: z.string().max(500).optional() }),
  ]).optional(),
}) }));
export const ProfileSearchQuery = z.object({ q: z.string().trim().max(200).default(''),
  page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(50).default(12),
  sort: z.enum(['followers', 'quizzes', 'recent']).default('followers') }).strict();
export const ProfileImageReferenceRequest = z.object({ assetId: z.uuid(), purpose: z.enum(['profile-avatar', 'profile-banner']) }).strict();
export const ProfileImageReferenceResponse = successResponse(z.object({ assetId: z.uuid(), ownerId: ObjectId,
  purpose: z.enum(['profile-avatar', 'profile-banner']), url: ProfileImageUrl }).strict());
export const ProfileSocialLink = z.object({ platform: text(40).min(1), url: z.string().trim().max(500).url().refine(value => {
  try {
    const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}, 'Use an HTTP or HTTPS website address without credentials') }).strict();
export const ProfileUpdateRequest = z.object({
  name: text(50).min(2).optional(), username: z.string().min(3).max(30).optional(),
  email: z.string().trim().max(320).email().optional(),
  // Existing legacy image values may be resubmitted unchanged. Changed references are owner-validated by Media.
  avatar: text(2048).optional(), banner: text(2048).optional(), phone: text(40).optional(),
  dateOfBirth: z.union([z.literal(''), z.iso.date(), z.iso.datetime()]).refine(value => !value || Date.parse(value) <= Date.now(), 'Birth date cannot be in the future').optional(),
  gender: z.enum(['male', 'female', 'other', 'prefer_not_to_say']).optional(), age: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  address: z.object({ street: text(250).optional(), city: text(120).optional(), region: text(120).optional(),
    postalCode: text(32).optional(), country: text(120).optional() }).strict().optional(),
  bio: z.string().trim().max(2000).optional(), socialLinks: z.array(ProfileSocialLink).max(12).optional(),
  isPrivate: z.boolean().optional(), isProfilePublic: z.boolean().optional(), preferences: UserPreferencesInput.optional(),
  currentPassword: z.string().max(1024).optional(), oldPassword: z.string().max(1024).optional(),
  password: z.string().min(6).max(1024).optional(), confirmPassword: z.string().max(1024).optional(),
}).strict().superRefine((input, context) => {
  if (input.isPrivate !== undefined && input.isProfilePublic !== undefined && input.isPrivate === input.isProfilePublic)
    context.addIssue({ code: 'custom', message: 'Profile visibility settings must agree', path: ['isPrivate'] });
});
