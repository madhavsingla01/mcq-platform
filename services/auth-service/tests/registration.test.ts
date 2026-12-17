import assert from 'node:assert/strict';
import { test } from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import { authClient, fixtureMail, fixtureMongoUri, fixtureServerPort, openFixtureDatabase, record, string } from './fixtures.js';

const mongoUri = fixtureMongoUri('registration');
const jwtSecret = 'registration-test-jwt-secret-at-least-32-bytes';

Object.assign(process.env, {
  NODE_ENV: 'test',
  PORT: '5001',
  CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: jwtSecret,
  JWT_REFRESH_SECRET: 'registration-test-refresh-secret-32-bytes',
  JWT_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '7d',
  MONGO_URI: mongoUri,
  AUTH_TERMS_VERSION: 'terms-2026-01',
  AUTH_TERMS_URL: 'https://legal.example.test/terms',
  AUTH_PRIVACY_VERSION: 'privacy-2026-01',
  AUTH_PRIVACY_URL: 'https://legal.example.test/privacy',
  ANALYTICS_AUTH_INGEST_KEY: '',
});

const { default: User } = await import('../src/models/User.model.js');
const { default: routes } = await import('../src/routes/auth.routes.js');
const { csrfProtection } = await import('../src/middleware/csrf.middleware.js');
const { errorHandler } = await import('../src/middleware/error.middleware.js');
const { verifySessionToken } = await import('../src/utils/sessionToken.js');
const { initializeEmailVerification } = await import('../src/services/email-verification.service.js');
const {
  initializeAccountLifecycleEvents,
  processAccountLifecycleEvents,
} = await import('../src/services/account-lifecycle-events.service.js');

test('registration creates a restricted account, records consent and activates only after email proof', async t => {
  const db = await openFixtureDatabase(t, mongoUri);
  await Promise.all([initializeEmailVerification(), initializeAccountLifecycleEvents(), User.init()]);

  const delivered: ReturnType<typeof fixtureMail>[] = [];
  const relay = express();
  relay.use(express.json());
  relay.post('/deliver', (req, res) => {
    assert.equal(req.get('authorization'), `Bearer ${process.env.AUTH_EMAIL_DELIVERY_KEY}`);
    const mail = fixtureMail(req.body);
    assert.equal(req.get('idempotency-key'), mail.id);
    delivered.push(mail);
    res.status(202).json({ accepted: true });
  });
  const relayPort = await fixtureServerPort(t, relay.listen(0, '127.0.0.1'));
  process.env.AUTH_EMAIL_DELIVERY_URL = `http://127.0.0.1:${relayPort}/deliver`;
  process.env.AUTH_EMAIL_DELIVERY_KEY = 'registration-test-relay-key-at-least-32-bytes';

  const app = express();
  app.use(express.json(), cookieParser(), csrfProtection);
  app.use('/api/v1/auth', routes);
  app.use(errorHandler);
  const port = await fixtureServerPort(t, app.listen(0, '127.0.0.1'));
  const client = () => authClient(`http://127.0.0.1:${port}`);

  const registration = {
    name: 'Sample Learner',
    username: 'sample_learner',
    email: 'sample.learner@example.test',
    password: 'a-private-test-password',
    termsAccepted: true,
    privacyAccepted: true,
  };
  const accountClient = client();
  const created = await accountClient('/register', { method: 'POST', body: registration });
  assert.equal(created.status, 201);
  const createdData = record(created.body.data);
  const createdUser = record(createdData.user);
  assert.equal(createdUser.accountStatus, 'pending_verification');
  assert.equal(createdUser.role, 'user');
  assert.equal(createdUser.password, undefined);
  assert.equal(createdUser.consentRecords, undefined);
  assert.equal(createdData.verificationDelivery, 'sent');
  assert.ok(accountClient.cookies.has('registrationToken'));
  assert.equal(accountClient.cookies.has('accessToken'), false);
  assert.throws(() => verifySessionToken(accountClient.cookies.get('registrationToken'), jwtSecret));
  const [firstDelivery] = delivered;
  assert.ok(firstDelivery);
  assert.equal(JSON.stringify(created.body).includes(firstDelivery.code), false);

  const userId = string(createdUser._id);
  const stored = await User.findById(userId).select('+consentRecords +lifecycleEventsPending +password').lean();
  assert.ok(stored);
  assert.match(stored.password, /^\$2[aby]\$/);
  assert.deepEqual(stored.consentRecords.map(({ agreementType, agreementVersion }) => ({ agreementType, agreementVersion })), [
    { agreementType: 'terms', agreementVersion: 'terms-2026-01' },
    { agreementType: 'privacy', agreementVersion: 'privacy-2026-01' },
  ]);
  assert.equal(stored.role, 'user');
  assert.equal((await accountClient('/me')).status, 401);

  const pendingLogin = client();
  const pendingLoginResult = await pendingLogin('/login', {
    method: 'POST',
    body: { email: registration.email, password: registration.password },
  });
  assert.equal(pendingLoginResult.status, 200);
  assert.equal(record(pendingLoginResult.body.data).requiresEmailVerification, true);
  assert.ok(pendingLogin.cookies.has('registrationToken'));
  assert.equal(pendingLogin.cookies.has('accessToken'), false);

  const status = await accountClient('/verification-status');
  assert.equal(status.status, 200);
  const challengeId = string(record(status.body.data).challengeId);
  const codeMail = delivered.find(item => item.id === challengeId);
  assert.ok(codeMail);
  assert.equal(codeMail.to, registration.email);
  const confirmation = await accountClient('/verify-email', {
    method: 'POST',
    body: { challengeId, code: codeMail.code },
  });
  assert.equal(confirmation.status, 200);
  assert.equal(record(confirmation.body.data).verified, true);
  assert.ok(accountClient.cookies.has('accessToken'));
  assert.equal(accountClient.cookies.has('registrationToken'), false);
  assert.equal((await accountClient('/me')).status, 200);
  assert.equal((await User.findById(userId).lean())?.accountStatus, 'active');

  await User.updateOne({ _id: userId }, { $set: { accountStatus: 'pending_verification' } });
  const recoveryClient = client();
  const recoveryLogin = await recoveryClient('/login', {
    method: 'POST',
    body: { email: registration.email, password: registration.password },
  });
  assert.equal(record(recoveryLogin.body.data).requiresEmailVerification, true);
  const recoveredStatus = await recoveryClient('/verification-status');
  assert.equal(recoveredStatus.status, 200);
  assert.equal(record(recoveredStatus.body.data).verified, true);
  assert.ok(recoveryClient.cookies.has('accessToken'));
  assert.equal((await User.findById(userId).lean())?.accountStatus, 'active');

  const unsupportedField = await client()('/register', {
    method: 'POST',
    body: { ...registration, username: 'role_probe', role: 'admin' },
  });
  assert.equal(unsupportedField.status, 400);

  const duplicateEmail = await client()('/register', {
    method: 'POST',
    body: { ...registration, username: 'another_user' },
  });
  assert.equal(duplicateEmail.status, 400);
  assert.match(string(duplicateEmail.body.message), /sign in or reset your password/i);
  assert.doesNotMatch(string(duplicateEmail.body.message), /already registered/i);

  const race = await Promise.all([
    client()('/register', { method: 'POST', body: { ...registration, username: 'race_user', email: 'race-one@example.test' } }),
    client()('/register', { method: 'POST', body: { ...registration, username: 'race_user', email: 'race-two@example.test' } }),
  ]);
  assert.deepEqual(race.map(result => result.status).sort(), [201, 409]);

  await processAccountLifecycleEvents();
  const lifecycleEvents = await db.collection<{ eventType: string; data: { userId: string } }>('authaccountlifecycleoutbox').find({}).toArray();
  assert.ok(lifecycleEvents.some(event => event.eventType === 'user.registered.v1' && event.data.userId === userId));
  assert.ok(lifecycleEvents.some(event => event.eventType === 'user.email_verified.v1' && event.data.userId === userId));
  assert.equal(lifecycleEvents.some(event => JSON.stringify(event).includes(registration.email)), false);
  assert.equal(lifecycleEvents.some(event => JSON.stringify(event).includes(registration.password)), false);
});
