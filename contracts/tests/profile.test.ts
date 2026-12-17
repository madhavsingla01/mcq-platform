import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProfileUpdateRequest, ProfileImageReferenceRequest, ProfileImageReferenceResponse, ProfileSearchQuery, ProfileAccessResponse, ProfileFollowResponse, ProfileIdentifier } from '../v1/profile.js';

test('profile updates allow partial edits and clearing without permitting privilege or malformed nested fields', () => {
  assert.equal(ProfileUpdateRequest.safeParse({ bio: '', avatar: '', banner: '', socialLinks: [], address: {}, dateOfBirth: '' }).success, true);
  assert.equal(ProfileUpdateRequest.safeParse({ name: 'Updated name', socialLinks: [{ platform: 'Website', url: 'https://example.com' }] }).success, true);
  for (const value of [{ role: 'admin' }, { tokenVersion: 0 }, { socialLinks: [{ platform: 'Website', url: 'javascript:alert(1)' }] },
    { socialLinks: [{ platform: 'Website', url: 'https://user:password@example.com' }] },
    { socialLinks: [{ platform: 'Website', url: 'not a website address' }] }, { address: { isAdmin: true } },
    { age: -1 }, { age: 1.5 }, { dateOfBirth: '2026-02-31' }, { dateOfBirth: '2999-01-01' },
    { isPrivate: true, isProfilePublic: true }, { bio: 'x'.repeat(2001) }, { socialLinks: [null] }]) {
    assert.equal(ProfileUpdateRequest.safeParse(value).success, false, JSON.stringify(value));
  }
});
test('member search is bounded and rejects non-string searches and malformed pagination', () => {
  assert.deepEqual(ProfileSearchQuery.parse({}), { q: '', page: 1, limit: 12, sort: 'followers' });
  for (const input of [{ q: ['term'] }, { q: 'x'.repeat(201) }, { page: -1 }, { page: 1.5 }, { limit: 51 }, { sort: 'unknown' }])
    assert.equal(ProfileSearchQuery.safeParse(input).success, false);
});
test('profile image reference contracts require bounded identity and an exact profile purpose', () => {
  assert.equal(ProfileImageReferenceRequest.safeParse({ assetId: '11111111-1111-4111-8111-111111111111', purpose: 'quiz-cover' }).success, false);
  assert.equal(ProfileImageReferenceResponse.safeParse({ success: true, data: { assetId: '11111111-1111-4111-8111-111111111111',
    ownerId: '111111111111111111111111', purpose: 'profile-avatar', url: 'https://untrusted.example/image' } }).success, false);
});

test('profile access is actor/target scoped and cannot grant details while blocked', () => {
  const data = { actorId: '111111111111111111111111', targetId: '222222222222222222222222',
    canViewProfile: true, canViewDetails: true, isBlocked: false, isBlockedBy: false };
  assert.equal(ProfileAccessResponse.safeParse({ success: true, data }).success, true);
  assert.equal(ProfileAccessResponse.safeParse({ success: true, data: { ...data, isBlocked: true } }).success, false);
  assert.equal(ProfileAccessResponse.safeParse({ success: true, data: { ...data, actorId: 'invalid' } }).success, false);
  assert.equal(ProfileIdentifier.parse(' @Example.User '), 'example.user');
  for (const value of ['..', '@..', '../admin', 'https://foreign.example', 'x'.repeat(102)]) assert.equal(ProfileIdentifier.safeParse(value).success, false);
});

test('delegated follow responses retain public fields but strip credentials and private preferences', () => {
  const parsed = ProfileFollowResponse.parse({ success: true, data: { profile: {
    _id: '222222222222222222222222', name: 'Target', isFollowing: true, password: 'not-public', preferences: { privateValue: true },
  } } });
  assert.deepEqual(parsed.data.profile, { _id: '222222222222222222222222', name: 'Target', isFollowing: true });
});
