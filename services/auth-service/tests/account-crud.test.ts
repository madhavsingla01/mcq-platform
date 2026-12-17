import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import express from 'express';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import { authClient, fixtureMail, fixtureMongoUri, fixtureServerPort, openFixtureDatabase, record, string } from './fixtures.js';

const mongoUri = fixtureMongoUri('account_crud');

Object.assign(process.env, {
  NODE_ENV: 'test',
  PORT: '5001',
  CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: 'account-crud-jwt-secret-only-for-test-use',
  JWT_REFRESH_SECRET: 'account-crud-refresh-secret-only-for-test-use',
  JWT_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
  AUTH_EMAIL_DELIVERY_KEY: 'account-crud-relay-key-only-for-test-use',
  AUTH_TERMS_VERSION: 'test-terms-v1',
  AUTH_TERMS_URL: 'https://legal.example.test/terms',
  AUTH_PRIVACY_VERSION: 'test-privacy-v1',
  AUTH_PRIVACY_URL: 'https://legal.example.test/privacy',
  AUTH_SECURITY_AUDIT_RETENTION_DAYS: '30',
  MONGO_URI: mongoUri,
});

const { default: User, defaultPreferences } = await import('../src/models/User.model.js');
const { default: routes } = await import('../src/routes/auth.routes.js');
const { csrfProtection } = await import('../src/middleware/csrf.middleware.js');
const { errorHandler } = await import('../src/middleware/error.middleware.js');
const { initializePasswordReset } = await import('../src/services/password-reset.service.js');
const { initializeSecurityAudit } = await import('../src/services/security-audit.service.js');
const { issueSession } = await import('../src/services/session.service.js');

test('account preferences reset and password recovery use guarded, private account operations', async t => {
  const db = await openFixtureDatabase(t, mongoUri);
  await Promise.all([initializePasswordReset(), initializeSecurityAudit()]);

  const mail: ReturnType<typeof fixtureMail>[] = [];
  const app = express();
  app.use(express.json(), cookieParser(), csrfProtection);
  app.use('/api/v1/auth', routes);
  app.post('/relay', (req, res) => {
    assert.equal(req.get('authorization'), `Bearer ${process.env.AUTH_EMAIL_DELIVERY_KEY}`);
    const message = fixtureMail(req.body);
    assert.equal(req.get('idempotency-key'), message.id);
    mail.push(message);
    res.sendStatus(202);
  });
  app.use(errorHandler);
  const port = await fixtureServerPort(t, app.listen(0, '127.0.0.1'));
  const origin = `http://127.0.0.1:${port}`;
  process.env.AUTH_EMAIL_DELIVERY_URL = origin + '/relay';
  const call = authClient(origin);
  const { cookies } = call;

  const email = 'recovery@example.com';
  const oldPassword = 'original-password';
  const password = 'replacement-password';
  const create = await call('/register', { method: 'POST', body: {
    name: 'Recovery User', username: 'recovery_user', email, password: oldPassword,
    termsAccepted: true, privacyAccepted: true,
  } });
  assert.equal(create.status, 201);
  assert.ok(cookies.has('registrationToken'));
  assert.equal(cookies.has('accessToken'), false);
  const createdUser = record(record(create.body.data).user);
  const accountId = string(createdUser._id);
  assert.equal(createdUser.password, undefined);
  assert.equal(createdUser.sessions, undefined);
  assert.equal(createdUser.accountStatus, 'pending_verification');
  assert.equal((await call('/me')).status, 401);
  for (let attempt = 0; !mail.length && attempt < 100; attempt++) await delay(20);
  const verificationStatus = await call('/verification-status');
  assert.equal(verificationStatus.status, 200);
  const [verificationMail] = mail;
  assert.ok(verificationMail);
  assert.equal((await call('/verify-email', {
    method: 'POST',
    body: { challengeId: record(verificationStatus.body.data).challengeId, code: verificationMail.code },
  })).status, 200);
  assert.equal((await User.findById(accountId).lean())?.accountStatus, 'active');
  assert.ok(cookies.has('accessToken'));
  assert.equal(cookies.has('registrationToken'), false);
  assert.equal((await call('/refresh', { method: 'POST' })).status, 200);
  cookies.delete('accessToken');
  const bootstrap = await call('/bootstrap');
  assert.equal(record(bootstrap.body.data).authenticated, true);
  const activeToken = bootstrap.token;
  assert.ok(activeToken);
  mail.length = 0;
  const staleLoginUser = await User.findById(accountId).select('+password');

  assert.equal((await call('/me/preferences', { method: 'DELETE', anonymous: true })).status, 401);
  assert.equal((await call('/me', {
    token: activeToken, method: 'PATCH', body: { preferences: { theme: 'light', notifications: { directMessages: false } } },
  })).status, 200);
  const prefs = await call('/me/preferences', { token: activeToken, method: 'DELETE' });
  assert.equal(prefs.status, 200);
  assert.deepEqual(record(prefs.body.data).preferences, defaultPreferences());
  const profile = await call('/me', { token: activeToken });
  const profileUser = record(record(profile.body.data).user);
  assert.equal(profileUser.email, email);
  assert.deepEqual(profileUser.preferences, defaultPreferences());

  const address = await call('/me', { token: activeToken, method: 'PATCH', body: { email: 'changed@example.com' } });
  assert.equal(address.status, 400);
  const send = (value: string) => call('/password-reset/request', { method: 'POST', body: { email: value } });
  const [known, unknown, duplicate] = await Promise.all([send(email), send('unknown@example.com'), send(email)]);
  assert.equal(known.status, 202);
  assert.deepEqual(known, unknown);
  assert.deepEqual(known, duplicate);
  for (let attempt = 0; !mail.length && attempt < 100; attempt++) await delay(20);
  const [delivered] = mail;
  assert.equal(mail.length, 1);
  assert.ok(delivered);
  assert.equal(delivered.template, 'reset-account-password');
  assert.equal(delivered.to, email);
  assert.match(delivered.code, /^[A-Za-z0-9_-]{43}$/);
  const resetRecords = db.collection<{ _id: Types.ObjectId; lastRequestedAt: Date; challenge: { digest: string } }>('authpasswordresets');
  const reset = await resetRecords.findOne({ 'challenge.id': delivered.id });
  assert.ok(reset);
  assert.notEqual(reset.challenge.digest, delivered.code);
  assert.equal(JSON.stringify(known.body).includes(delivered.code), false);
  assert.equal(JSON.stringify(profile.body).includes(reset.challenge.digest), false);

  const confirm = (code: string, options: Parameters<typeof call>[1] = {}) => call('/password-reset/confirm', {
    method: 'POST', body: { email, code, password }, ...options,
  });
  assert.equal((await confirm(delivered.code, { origin: 'https://untrusted.example' })).status, 403);
  assert.equal((await confirm(delivered.code === 'a'.repeat(43) ? 'b'.repeat(43) : 'a'.repeat(43))).status, 400);
  const race = await Promise.all([confirm(delivered.code), confirm(delivered.code)]);
  assert.deepEqual(race.map(result => result.status).sort(), [200, 400]);
  assert.equal((await confirm(delivered.code)).status, 400);
  assert.equal((await call('/me', { token: activeToken, anonymous: true })).status, 401);
  assert.ok(staleLoginUser);
  await assert.rejects(issueSession(staleLoginUser, express.request, express.response), { statusCode: 401 });
  assert.equal((await call('/login', { method: 'POST', body: { email, password: oldPassword } })).status, 401);
  const login = await call('/login', { method: 'POST', body: { email, password } });
  assert.equal(login.status, 200);
  assert.ok(login.token);

  const requestAgain = async () => {
    const expectedCount = mail.length + 1;
    await resetRecords.updateOne({ _id: new mongoose.Types.ObjectId(accountId) }, { $set: { lastRequestedAt: new Date(0) } });
    assert.equal((await send(email)).status, 202);
    for (let attempt = 0; mail.length < expectedCount && attempt < 100; attempt++) await delay(20);
    assert.equal(mail.length, expectedCount);
    const sent = mail.at(-1);
    assert.ok(sent);
    return sent;
  };
  const expired = await requestAgain();
  await resetRecords.updateOne({ 'challenge.id': expired.id }, { $set: { 'challenge.expiresAt': new Date(0) } });
  assert.equal((await confirm(expired.code)).status, 400);

  const staleAddress = await requestAgain();
  for (const nextEmail of ['changed@example.com', email]) {
    const changed: Awaited<ReturnType<typeof call>> = await call('/me', {
      method: 'PATCH', token: login.token, body: { email: nextEmail, currentPassword: password },
    });
    assert.equal(changed.status, 200);
  }
  assert.equal((await confirm(staleAddress.code)).status, 400);

  const audits = db.collection<{ event: string; actorId: string; outcome: string; expiresAt: Date; createdAt: Date }>('authsecurityaudits');
  const accountAudits = { actorId: accountId, outcome: 'succeeded' };
  assert.equal(await audits.countDocuments({ ...accountAudits, event: 'refresh' }), 2);
  assert.equal(await audits.countDocuments({ ...accountAudits, event: 'email_verification' }), 1);

  await db.collection('authemailverifications').updateOne(
    { _id: new mongoose.Types.ObjectId(accountId) },
    { $set: { 'emailVerificationRate.lastSentAt': new Date(0) } },
  );
  const verification = await call('/me/email-verification', { method: 'POST', body: {} });
  assert.equal(verification.status, 200);
  const challengeId = string(record(verification.body.data).challengeId);
  const proofMail = mail.find(message => message.id === challengeId);
  assert.ok(proofMail);
  const verify = () => call('/me/email-verification/confirm', { method: 'POST', body: { challengeId, code: proofMail.code } });
  assert.equal((await verify()).status, 200);
  assert.equal((await verify()).status, 400);
  const proofAudits = await audits.find({ ...accountAudits, event: 'email_verification' }).toArray();
  assert.equal(proofAudits.length, 2);
  for (const entry of proofAudits) {
    assert.deepEqual(Object.keys(entry).sort(), ['_id', 'actorId', 'createdAt', 'event', 'expiresAt', 'outcome']);
  }

  const audit = await audits.findOne({ event: 'password_reset' });
  assert.ok(audit);
  assert.equal(audit.actorId, accountId);
  assert.equal(audit.outcome, 'revoked');
  assert.equal(audit.expiresAt.getTime() - audit.createdAt.getTime(), 30 * 86400000);
  assert.equal(JSON.stringify(audit).includes(email), false);
  assert.equal(JSON.stringify(audit).includes(delivered.code), false);
  assert.ok((await audits.indexes()).some(index => index.key.expiresAt === 1 && index.expireAfterSeconds === 0));

  const newPassword = 'changed-after-recovery';
  const changedPassword = await call('/me', {
    method: 'PATCH', token: login.token,
    body: { currentPassword: password, password: newPassword, confirmPassword: newPassword },
  });
  assert.equal(changedPassword.status, 200);
  assert.ok(changedPassword.token);
  assert.equal((await call('/me', { token: login.token, anonymous: true })).status, 401);
  assert.equal((await call('/me', { token: changedPassword.token })).status, 200);
  assert.equal(record(record(changedPassword.body.data).user).password, undefined);
});
