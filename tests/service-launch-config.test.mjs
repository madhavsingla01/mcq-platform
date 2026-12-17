import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createServiceEnvironment,
  readServicePort,
  resolveServiceSelection,
  SERVICE_PROFILES,
  SERVICE_PORTS,
} from '../scripts/service-launch-config.js';

const launcherServices = Object.keys(SERVICE_PORTS).map(name => ({ name }));

test('service launcher defaults to the core profile and supports named profiles', () => {
  const core = resolveServiceSelection([], launcherServices);
  assert.deepEqual(core.services.map(service => service.name), SERVICE_PROFILES.core);
  assert.equal(core.reuseRunning, false);

  const social = resolveServiceSelection(['--profile', 'social'], launcherServices);
  assert.deepEqual(social.services.map(service => service.name), SERVICE_PROFILES.social);
});

test('service launcher keeps explicit full-stack and individual-service options', () => {
  const all = resolveServiceSelection(['--profile', 'all'], launcherServices);
  assert.deepEqual(new Set(all.services.map(service => service.name)), new Set(Object.keys(SERVICE_PORTS)));

  const one = resolveServiceSelection(['--only', 'message-service', '--reuse-running'], launcherServices);
  assert.deepEqual(one.services.map(service => service.name), ['message-service']);
  assert.equal(one.reuseRunning, true);
});

test('every named service profile resolves only configured services', () => {
  for (const [profile, expectedNames] of Object.entries(SERVICE_PROFILES)) {
    const selection = resolveServiceSelection(['--profile', profile], launcherServices);
    assert.deepEqual(selection.services.map(service => service.name), expectedNames);
    assert.equal(new Set(expectedNames).size, expectedNames.length, `${profile} should not repeat services`);
  }
});

test('service launcher rejects unknown profiles and conflicting selections', () => {
  assert.throws(() => resolveServiceSelection(['--profile', 'missing'], launcherServices), /Unknown service profile/);
  assert.throws(() => resolveServiceSelection(['--only', 'missing'], launcherServices), /Unknown service/);
  assert.throws(() => resolveServiceSelection(['--profile', 'core', '--only', 'auth-service'], launcherServices), /cannot be used together/);
  assert.throws(() => resolveServiceSelection(['--profile'], launcherServices), /requires a value/);
});

test('split Social service ports can come from examples and inherit feed configuration', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'quizfocus-launch-config-'));
  try {
    const feedDirectory = path.join(root, 'services', 'social-feed-service');
    await mkdir(feedDirectory, { recursive: true });
    await writeFile(path.join(feedDirectory, '.env'), 'PORT=5010\nJWT_SECRET=test-only-shared-secret\nMONGO_URI=mongodb://localhost/test\n');
    await writeFile(path.join(feedDirectory, '.env.example'), 'PORT=5010\n');

    const port = readServicePort('social-feed-service', root);
    const env = createServiceEnvironment(
      { name: 'social-feed-service', port },
      [],
      root,
      { NODE_ENV: 'development' },
    );

    assert.equal(port, 5010);
    assert.equal(env.PORT, '5010');
    assert.equal(env.JWT_SECRET, 'test-only-shared-secret');
    assert.equal(env.MONGO_URI, 'mongodb://localhost/test');
    assert.equal(env.NODE_ENV, 'development');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('gateway receives local URLs for all new Social services unless explicitly configured', () => {
  const services = [
    { name: 'api-gateway', port: 5000 },
    { name: 'ai-integration-service', port: 5014 },
    { name: 'social-feed-service', port: 5010 },
    { name: 'social-interactions-service', port: 5011 },
    { name: 'social-comments-service', port: 5012 },
  ];
  const env = createServiceEnvironment(services[0], services, process.cwd(), {
    SOCIAL_INTERACTIONS_SERVICE_URL: 'http://custom-social-interactions:8011',
  });

  assert.equal(env.SOCIAL_FEED_SERVICE_URL, 'http://127.0.0.1:5010');
  assert.equal(env.SOCIAL_INTERACTIONS_SERVICE_URL, 'http://custom-social-interactions:8011');
  assert.equal(env.SOCIAL_COMMENTS_SERVICE_URL, 'http://127.0.0.1:5012');
});

test('launcher does not forward a Node tracing flag as invalid npm config', () => {
  const env = createServiceEnvironment(
    { name: 'auth-service', port: 5001 },
    [],
    process.cwd(),
    {
      npm_config_trace_deprecation: 'true',
      'npm_config_--trace-deprecation': 'true',
      npm_config_loglevel: 'warn',
      NODE_OPTIONS: '--trace-deprecation',
    },
  );
  assert.equal(env.npm_config_trace_deprecation, undefined);
  assert.equal(env['npm_config_--trace-deprecation'], undefined);
  assert.equal(env.npm_config_loglevel, 'warn');
  assert.equal(env.NODE_OPTIONS, '--trace-deprecation');
});

test('Auth uses the actual Social Feed port for profile policy and preserves an explicit trusted origin', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'quizfocus-profile-policy-config-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const auth = { name: 'auth-service', port: 6001 };
  const services = [auth, { name: 'social-feed-service', port: 6010 }];
  assert.equal(createServiceEnvironment(auth, services, root, {}).SOCIAL_FEED_SERVICE_URL, 'http://127.0.0.1:6010');
  assert.equal(createServiceEnvironment(auth, services, root, {
    SOCIAL_FEED_SERVICE_URL: 'https://trusted-social.example.test',
  }).SOCIAL_FEED_SERVICE_URL, 'https://trusted-social.example.test');
});

test('AI integration service uses its example port and is routed without inheriting Social secrets', () => {
  const service = { name: 'ai-integration-service', port: readServicePort('ai-integration-service', process.cwd()) };
  const services = [
    { name: 'api-gateway', port: 5000 },
    { name: 'social-feed-service', port: 5010 },
    { name: 'social-interactions-service', port: 5011 },
    { name: 'social-comments-service', port: 5012 },
    { name: 'marketplace-service', port: 5013 },
    service,
  ];
  const aiEnv = createServiceEnvironment(service, services, process.cwd(), { NODE_ENV: 'development' });
  const gatewayEnv = createServiceEnvironment(services[0], services, process.cwd(), { NODE_ENV: 'development' });

  assert.equal(service.port, 5014);
  assert.equal(aiEnv.PORT, '5014');
  assert.equal(aiEnv.JWT_SECRET, undefined);
  assert.equal(gatewayEnv.AI_INTEGRATION_SERVICE_URL, 'http://127.0.0.1:5014');
});

test('the local launcher routes Analytics outboxes and isolates producer credentials', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'quizfocus-analytics-launch-config-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const services = [
    { name: 'auth-service', port: 6001 },
    { name: 'attempt-service', port: 6004 },
    { name: 'marketplace-service', port: 6013 },
    { name: 'social-feed-service', port: 6010 },
    { name: 'social-interactions-service', port: 6011 },
    { name: 'social-comments-service', port: 6012 },
    { name: 'analytics-service', port: 6015 },
  ];
  const [auth, attempt, marketplace] = services;
  const analytics = services.find(service => service.name === 'analytics-service');
  const authDirectory = path.join(root, 'services', auth.name);
  await mkdir(authDirectory, { recursive: true });
  await writeFile(path.join(authDirectory, '.env'), 'JWT_SECRET=signing-test-fixture\n');
  const processEnv = {
    MONGO_URI: 'mongodb://127.0.0.1:27017/app_fixture',
    ANALYTICS_ATTEMPT_INGEST_KEY: 'attempt-test-fixture',
    ANALYTICS_MARKETPLACE_INGEST_KEY: 'marketplace-test-fixture',
    ANALYTICS_SOCIAL_INGEST_KEY: 'social-test-fixture',
    MARKETPLACE_NOTIFICATION_SIGNING_KEY: 'independent-notification-signing-test-fixture',
  };

  const analyticsEnv = createServiceEnvironment(analytics, services, root, processEnv);
  assert.equal(analyticsEnv.MONGO_URI, 'mongodb://127.0.0.1:27018/quizfocus_analytics?directConnection=true');
  assert.equal(analyticsEnv.AUTH_SERVICE_URL, 'http://127.0.0.1:6001');
  assert.equal(analyticsEnv.JWT_SECRET, 'signing-test-fixture');
  assert.equal(analyticsEnv.MARKETPLACE_NOTIFICATION_SIGNING_KEY, undefined);
  for (const [service, key] of [
    [attempt, processEnv.ANALYTICS_ATTEMPT_INGEST_KEY],
    [marketplace, processEnv.ANALYTICS_MARKETPLACE_INGEST_KEY],
    ...services.filter(service => service.name.startsWith('social-')).map(service => [service, processEnv.ANALYTICS_SOCIAL_INGEST_KEY]),
  ]) {
    const env = createServiceEnvironment(service, services, root, processEnv);
    assert.equal(env.ANALYTICS_SERVICE_URL, 'http://127.0.0.1:6015');
    assert.equal(env.ANALYTICS_INGEST_KEY, key);
    assert.equal(env.ANALYTICS_ATTEMPT_INGEST_KEY, undefined);
    assert.equal(env.ANALYTICS_MARKETPLACE_INGEST_KEY, undefined);
    assert.equal(env.ANALYTICS_SOCIAL_INGEST_KEY, undefined);
    assert.equal(env.MARKETPLACE_NOTIFICATION_SIGNING_KEY, ['marketplace-service','social-feed-service'].includes(service.name)
      ? processEnv.MARKETPLACE_NOTIFICATION_SIGNING_KEY : undefined);
  }
});
