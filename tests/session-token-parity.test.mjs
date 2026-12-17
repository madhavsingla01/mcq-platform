import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const requireAuth = createRequire(new URL('../services/auth-service/package.json', import.meta.url));
const jwt = requireAuth('jsonwebtoken');
const sources = [
  ['auth', '../services/auth-service/dist/utils/sessionToken.js'],
  ['admin', '../services/admin-service/dist/utils/sessionToken.js'],
  ['message', '../services/message-service/dist/utils/sessionToken.js'],
  ['attempt', '../services/attempt-service/src/utils/sessionToken.ts'],
  ['challenge', '../services/challenge-service/src/utils/sessionToken.ts'],
  ['parser', '../services/parser-service/src/utils/sessionToken.js'],
  ['quiz', '../services/quiz-service/src/utils/sessionToken.ts'],
  ['social', '../packages/social-core/src/utils/sessionToken.js'],
  ['media', '../services/media-service/src/utils/sessionToken.ts'],
];
const validators = await Promise.all(sources.map(async ([name, url]) => [name, await import(url)]));
const secret = 'session-parity-secret-with-adequate-entropy-2026';
const id = '507f191e810c19729de860ea';
const sid = '123e4567-e89b-42d3-a456-426614174000';
const now = Date.now();
const sign = (claims, options = {}) => jwt.sign({ id, ...claims }, secret, { algorithm: 'HS256', expiresIn: '1h', ...options });

test('all service session validators accept the same signed identity and reject hostile claims', () => {
  const valid = sign({ sid, tokenVersion: 2 });
  const invalid = [
    sign({ id: 'not-an-object-id' }),
    sign({ tokenVersion: -1 }),
    sign({ tokenVersion: 1.5 }),
    sign({ sid: 'not-a-session-id' }),
    sign({ aud: 'other-service' }),
    sign({ iss: 'other-service' }),
    sign({ scope: 'upload' }),
    sign({}, { expiresIn: '-1h' }),
    jwt.sign({ id }, 'different-signing-secret-with-adequate-length', { expiresIn: '1h' }),
  ];
  for (const [name, { verifySessionToken }] of validators) {
    const claims = verifySessionToken(valid, secret);
    assert.equal(claims.id, id, name);
    assert.equal(claims.sid, sid, name);
    assert.equal(claims.tokenVersion, 2, name);
    for (const token of invalid) assert.throws(() => verifySessionToken(token, secret), name);
  }
});

test('session-aware services agree on token version and session revocation', () => {
  const active = { tokenVersion: 2, sessions: [{ sessionId: sid, expiresAt: new Date(now + 10_000) }] };
  const revoked = { tokenVersion: 3, sessions: active.sessions };
  const expired = { tokenVersion: 2, sessions: [{ sessionId: sid, expiresAt: new Date(now - 1) }] };
  for (const [name, { isCurrentSession }] of validators) {
    assert.equal(isCurrentSession(active, { tokenVersion: 2, sid }, now), true, name);
    assert.equal(isCurrentSession(revoked, { tokenVersion: 2, sid }, now), false, name);
    assert.equal(isCurrentSession(expired, { tokenVersion: 2, sid }, now), false, name);
    assert.equal(isCurrentSession({ tokenVersion: 0 }, { tokenVersion: undefined }, now), true, name);
  }
});
