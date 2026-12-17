import assert from 'node:assert/strict';
import { test, afterEach } from 'node:test';
import { profileAccess, changeProfileFollow } from '../src/services/profile-social.service.js';
import { readSessionToken } from '../src/utils/sessionToken.js';

const originalFetch = globalThis.fetch;
const originalOrigin = process.env.SOCIAL_FEED_SERVICE_URL, originalMode = process.env.NODE_ENV;
const actorId = '111111111111111111111111', targetId = '222222222222222222222222';
const access = { success: true, data: { actorId, targetId, canViewProfile: true, canViewDetails: true, isBlocked: false, isBlockedBy: false } };
afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [key, value] of [['SOCIAL_FEED_SERVICE_URL', originalOrigin], ['NODE_ENV', originalMode]] as const) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test('profile delegation uses only the trusted origin, bound identities and the same single credential as Auth', async () => {
  process.env.SOCIAL_FEED_SERVICE_URL = 'https://social.example.test';
  const token = readSessionToken({ cookies: { accessToken: 'cookie-session' }, headers: { authorization: 'Bearer another-session' } });
  assert.equal(token, 'cookie-session');
  assert.equal(readSessionToken({ cookies: { accessToken: { invalid: true } }, headers: { authorization: 'Bearer another-session' } }), '');
  globalThis.fetch = async (target, options) => {
    assert.ok(options);
    assert.equal(String(target), `https://social.example.test/api/v1/social/users/${targetId}/access`);
    assert.deepEqual(options.headers, { Authorization: 'Bearer cookie-session', Accept: 'application/json', 'X-Request-ID': 'profile-test' });
    assert.equal(options.redirect, 'error'); assert.equal(options.method, 'GET'); assert.ok(options.signal);
    return Response.json(access);
  };
  assert.deepEqual(await profileAccess(actorId, targetId, token, 'profile-test'), access.data);
  for (const method of ['POST', 'DELETE'] as const) {
    globalThis.fetch = async (target, options) => {
      assert.ok(options);
      assert.equal(String(target), 'https://social.example.test/api/v1/social/users/example.user/follow');
      assert.equal(options.method, method); assert.equal(new Headers(options.headers).has('Cookie'), false); assert.equal(options.body, undefined);
      return Response.json({ success: true, data: { profile: { _id: targetId, name: 'Target', isFollowing: method === 'POST', password: 'private' } } });
    };
    const response = await changeProfileFollow('@Example.User', token, method);
    assert.equal('password' in response.data.profile, false);
  }
});

test('missing credentials, invalid origins, identifiers and identity mismatches fail closed', async () => {
  let calls = 0; globalThis.fetch = async () => { calls++; return Response.json(access); };
  await assert.rejects(profileAccess(actorId, targetId, ''), { statusCode: 401 });
  await assert.rejects(changeProfileFollow('../admin', 'session', 'POST'), { statusCode: 400 });
  for (const origin of ['https://secret@social.example.test', 'https://social.example.test/path', 'file:///private']) {
    process.env.SOCIAL_FEED_SERVICE_URL = origin;
    await assert.rejects(profileAccess(actorId, targetId, 'session'), { statusCode: 503 });
  }
  process.env.NODE_ENV = 'production'; delete process.env.SOCIAL_FEED_SERVICE_URL;
  await assert.rejects(profileAccess(actorId, targetId, 'session'), { statusCode: 503 }); assert.equal(calls, 0);
  process.env.SOCIAL_FEED_SERVICE_URL = 'https://social.example.test';
  for (const data of [{ ...access.data, actorId: targetId }, { ...access.data, targetId: actorId }, { ...access.data, isBlocked: true }]) {
    globalThis.fetch = async () => Response.json({ success: true, data });
    await assert.rejects(profileAccess(actorId, targetId, 'session'), { statusCode: 502 });
  }
});

test('denials are preserved while malformed, oversized and unavailable upstream responses cannot bypass policy', async () => {
  process.env.SOCIAL_FEED_SERVICE_URL = 'https://social.example.test';
  globalThis.fetch = async () => Response.json({ message: 'Cannot follow a blocked user', privateData: 'not-forwarded' }, { status: 403 });
  await assert.rejects(changeProfileFollow('target', 'session', 'POST'), { statusCode: 403, message: 'Cannot follow a blocked user', errors: null });
  for (const response of [new Response('invalid-json'), new Response('x'.repeat(65537)), Response.json({ success: true, data: {} })]) {
    globalThis.fetch = async () => response;
    await assert.rejects(profileAccess(actorId, targetId, 'session'), { statusCode: 502 });
  }
  globalThis.fetch = async () => new Response('private driver details', { status: 500 });
  await assert.rejects(profileAccess(actorId, targetId, 'session'), { statusCode: 503, message: 'Profile updates are temporarily unavailable' });
  globalThis.fetch = async () => { throw new Error('Network unavailable'); };
  await assert.rejects(profileAccess(actorId, targetId, 'session'), { statusCode: 503 });
});
