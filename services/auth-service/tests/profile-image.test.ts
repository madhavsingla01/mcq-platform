import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { validateProfileImage } from '../src/services/profile-image.service.js';

const original = globalThis.fetch;
const ownerId = '111111111111111111111111', assetId = '11111111-1111-4111-8111-111111111111';
const url = `/media/assets/${assetId}/image`;
const envelope = { success: true, data: { ownerId, assetId, purpose: 'profile-avatar', url } };
afterEach(() => { globalThis.fetch = original; delete process.env.MEDIA_SERVICE_URL; });

test('image reference verification uses only configured Media origin and binds authenticated owner, purpose and canonical image URL', async () => {
  process.env.MEDIA_SERVICE_URL = 'https://media.example.test';
  globalThis.fetch = async (target, options) => {
    assert.equal(String(target), 'https://media.example.test/api/v1/media/profile-images/validate-reference');
    assert.ok(options);
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer session'); assert.equal(options.redirect, 'error');
    assert.ok(typeof options.body === 'string');
    assert.deepEqual(JSON.parse(options.body), { assetId, purpose: 'profile-avatar' });
    return Response.json(envelope);
  };
  await validateProfileImage(url, 'profile-avatar', ownerId, 'session');
});
test('invalid references never fetch, and unconfigured or credential-bearing origins fail closed', async () => {
  let calls = 0; globalThis.fetch = async () => { calls++; return Response.json(envelope); };
  await validateProfileImage('', 'profile-avatar', ownerId, 'session');
  await assert.rejects(validateProfileImage('https://untrusted.example/image', 'profile-avatar', ownerId, 'session'), { statusCode: 400 });
  process.env.MEDIA_SERVICE_URL = 'https://secret@media.example.test';
  await assert.rejects(validateProfileImage(url, 'profile-avatar', ownerId, 'session'), { statusCode: 503 });
  assert.equal(calls, 0);
});
test('wrong owners, purposes, URLs, oversized or malformed replies and downstream errors cannot authorize a reference', async () => {
  process.env.MEDIA_SERVICE_URL = 'https://media.example.test';
  for (const data of [{ ...envelope.data, ownerId: '222222222222222222222222' }, { ...envelope.data, purpose: 'profile-banner' },
    { ...envelope.data, url: '/media/assets/22222222-2222-4222-8222-222222222222/image' }]) {
    globalThis.fetch = async () => Response.json({ success: true, data });
    await assert.rejects(validateProfileImage(url, 'profile-avatar', ownerId, 'session'), { statusCode: 502 });
  }
  for (const body of ['not json', 'x'.repeat(4097)]) {
    globalThis.fetch = async () => new Response(body);
    await assert.rejects(validateProfileImage(url, 'profile-avatar', ownerId, 'session'), { statusCode: 502 });
  }
  for (const [status, expected] of [[404, 400], [403, 400], [401, 401], [503, 503]] as const) {
    globalThis.fetch = async () => new Response('', { status });
    await assert.rejects(validateProfileImage(url, 'profile-avatar', ownerId, 'session'), { statusCode: expected });
  }
  globalThis.fetch = async () => { throw new Error('Network offline'); };
  await assert.rejects(validateProfileImage(url, 'profile-avatar', ownerId, 'session'), { statusCode: 503 });
});
