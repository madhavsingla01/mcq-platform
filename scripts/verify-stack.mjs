// Starts the real services against an ephemeral LOCAL MongoDB. Never reads an
// application database URI, never drops a database, and never prints secrets.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const names = ['api-gateway','auth-service','quiz-service','parser-service','attempt-service','social-feed-service','social-interactions-service','social-comments-service','message-service','media-service','admin-service','challenge-service','marketplace-service','ai-integration-service','analytics-service'];
const analyticsProducers = {
  'attempt-service': 'ANALYTICS_ATTEMPT_INGEST_KEY',
  'auth-service': 'ANALYTICS_AUTH_INGEST_KEY',
  'challenge-service': 'ANALYTICS_CHALLENGE_INGEST_KEY',
  'marketplace-service': 'ANALYTICS_MARKETPLACE_INGEST_KEY',
  'quiz-service': 'ANALYTICS_QUIZ_INGEST_KEY',
  'social-feed-service': 'ANALYTICS_SOCIAL_INGEST_KEY',
  'social-interactions-service': 'ANALYTICS_SOCIAL_INGEST_KEY',
  'social-comments-service': 'ANALYTICS_SOCIAL_INGEST_KEY',
};
const serviceUrlKeys = {
  'api-gateway': 'GATEWAY_URL',
  'social-feed-service': 'SOCIAL_FEED_SERVICE_URL',
  'social-interactions-service': 'SOCIAL_INTERACTIONS_SERVICE_URL',
  'social-comments-service': 'SOCIAL_COMMENTS_SERVICE_URL',
  'ai-integration-service': 'AI_INTEGRATION_SERVICE_URL',
};
const entrypoints = {
  'api-gateway': 'dist/server.js',
  'admin-service': 'dist/server.js',
  'marketplace-service': 'dist/server.js',
  'quiz-service': 'dist/server.js',
  'auth-service': 'dist/server.js',
  'attempt-service': 'dist/server.js',
  'challenge-service': 'dist/server.js',
  'media-service': 'dist/server.js',
  'message-service': 'dist/server.js',
  'social-feed-service': 'src/index.js',
  'social-interactions-service': 'src/index.js',
  'social-comments-service': 'src/index.js',
  'ai-integration-service': 'dist/main.js',
  'analytics-service': 'dist/server.js',
};
const children = [];
const logs = new Map();
const keepServing = process.argv.includes('--serve');
const testMedia = process.argv.includes('--media');
const testDrafts = process.argv.includes('--drafts');
const testDesktopUpdates = process.argv.includes('--desktop-updates');
const testMcp = process.argv.includes('--mcp');
const testSecurity = process.argv.includes('--security');
const testProductionAuth = process.argv.includes('--production-auth');
const testRemoteIntegrations = process.argv.includes('--remote-integrations');
const testAnalytics = process.argv.includes('--analytics');
const testMarketplaceModeration = process.argv.includes('--marketplace-moderation');
const testMarketplaceSocial = process.argv.includes('--marketplace-social');
const testAuthoringConcurrency = process.argv.includes('--authoring-concurrency');
const testQuizReleases = process.argv.includes('--quiz-source-releases') || testAuthoringConcurrency;
const testMediaReleases = process.argv.includes('--media-source-releases');
const testListingSources = process.argv.includes('--listing-source-preparations');
const testMarketplace = process.argv.includes('--marketplace') || testMarketplaceModeration || testMarketplaceSocial;
const draftServices = ['auth-service', 'quiz-service', 'challenge-service', 'parser-service', 'media-service', 'ai-integration-service'];
const activeServices = testListingSources ? ['quiz-service', 'media-service', 'marketplace-service'] : testMediaReleases ? ['media-service'] : testQuizReleases ? ['quiz-service'] : testAnalytics
  ? ['api-gateway', 'auth-service', 'quiz-service', 'challenge-service', 'attempt-service', 'media-service', 'marketplace-service',
    'social-feed-service', 'social-interactions-service', 'social-comments-service', 'analytics-service']
  : testMarketplace ? ['api-gateway', 'auth-service', 'quiz-service', 'attempt-service', 'media-service', 'parser-service', 'marketplace-service', 'admin-service', 'social-feed-service', 'social-interactions-service', 'message-service']
    : testDrafts ? ['api-gateway', ...draftServices] : testProductionAuth ? ['api-gateway', 'auth-service'] : names;
const tempRoot = await realpath(tmpdir());
const temp = await mkdtemp(path.join(tempRoot, 'quizfocus-verify-'));
let stopping = false;
let closeIntegrationFixtures;
async function availablePort() {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
function launch(name, executable, args, options = {}) {
  const child = spawn(executable, args, { windowsHide: true, stdio: 'pipe', ...options });
  children.push(child);
  logs.set(name, '');
  const capture = data => logs.set(name, (logs.get(name) + data.toString()).slice(-12000));
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  child.on('error', error => capture(error.message));
  child.on('exit', (code, signal) => capture(`\nProcess exit: ${code}, signal: ${signal}\n`));
  return child;
}

async function startAnalyticsMongo() {
  const directory = path.join(temp, 'analytics-db');
  await mkdir(directory);
  const port = await availablePort();
  const host = `127.0.0.1:${port}`;
  const child = launch('analytics-mongo', process.env.MONGOD_BINARY || 'mongod', [
    '--dbpath', directory, '--bind_ip', '127.0.0.1', '--port', String(port),
    '--replSet', 'quizfocusAnalytics', '--quiet',
  ]);
  const require = createRequire(new URL('../services/analytics-service/package.json', import.meta.url));
  const { MongoClient } = require('mongoose').mongo;
  let initiated = false;
  for (let attempt = 0; attempt < 40 && child.exitCode === null; attempt += 1) {
    const client = new MongoClient(`mongodb://${host}/?directConnection=true`, { serverSelectionTimeoutMS: 1000 });
    try {
      await client.connect();
      const admin = client.db('admin');
      if (!initiated) {
        await admin.command({
          replSetInitiate: { _id: 'quizfocusAnalytics', members: [{ _id: 0, host }] },
        });
        initiated = true;
      }
      if ((await admin.command({ hello: 1 })).isWritablePrimary) return host;
    } catch (error) {
      if (error.code === 23) initiated = true;
      else if (!['MongoServerSelectionError', 'MongoTopologyClosedError'].includes(error.name)) throw error;
    } finally {
      await client.close();
    }
    await delay(200);
  }
  throw new Error('Disposable Analytics MongoDB did not elect a writable primary');
}
async function stop() {
  if (stopping) return;
  stopping = true;
  await Promise.all(children.reverse().map(async child => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const ended = once(child, 'exit').catch(() => {});
    child.kill('SIGTERM');
    const deadline = setTimeout(() => child.kill('SIGKILL'), 3000);
    deadline.unref();
    await ended;
    clearTimeout(deadline);
  }));
  await closeIntegrationFixtures?.();
  const resolved = await realpath(temp);
  if (path.dirname(resolved) !== tempRoot || !path.basename(resolved).startsWith('quizfocus-verify-')) {
    throw new Error('Verification cleanup target is outside its temporary directory.');
  }
  await rm(resolved, { recursive: true, force: true, maxRetries: 3 });
}
process.once('SIGINT', async () => { await stop(); process.exit(130); });
process.once('SIGTERM', async () => { await stop(); process.exit(143); });

try {
  if (testDesktopUpdates || (!testListingSources && !testMediaReleases && !testQuizReleases && !testMcp && !testDrafts && !testMedia && !testSecurity && !testProductionAuth && !testRemoteIntegrations && !testAnalytics && !testMarketplace)) {
    const sdkDirectory = path.join(root, 'packages', 'sdk');
    const build = spawn(process.execPath, [path.join(sdkDirectory, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'],
      { cwd: sdkDirectory, stdio: 'inherit', windowsHide: true });
    const [code] = await once(build, 'exit');
    if (code !== 0) throw new Error('Failed to build the SDK before running the isolated stack.');
  }
  for (const service of ['api-gateway', 'ai-integration-service', 'media-service', 'auth-service', 'challenge-service', 'attempt-service', 'admin-service', 'marketplace-service', 'message-service', 'quiz-service', 'analytics-service']) {
    if (!activeServices.includes(service)) continue;
    const directory = path.join(root, 'services', service);
    const build = spawn(process.execPath, [
      path.join(directory, 'node_modules', 'typescript', 'bin', 'tsc'),
      '-p',
      path.join(directory, 'tsconfig.json'),
    ], { cwd: directory, env: process.env, stdio: 'inherit', windowsHide: true });
    const [buildCode] = await once(build, 'exit');
    if (buildCode !== 0) throw new Error(`Failed to build ${service} before starting the isolated stack.`);
  }

  await mkdir(path.join(temp, 'db'));
  const mongoPort = await availablePort();
  launch('mongo', process.env.MONGOD_BINARY || 'mongod', ['--dbpath', path.join(temp, 'db'), '--bind_ip', '127.0.0.1', '--port', String(mongoPort), '--quiet']);
  const analyticsHost = testProductionAuth ? null : await startAnalyticsMongo();
  const ports = {};
  for (const name of names) ports[name] = await availablePort();
  const sourceDatabase = `qf_listing_sources_${randomBytes(16).toString('hex')}`;
  const mongoUri = testListingSources ? `mongodb://${analyticsHost}/${sourceDatabase}?replicaSet=quizfocusAnalytics` : `mongodb://127.0.0.1:${mongoPort}/quizfocus_verification`;
  const analyticsMongoUri = analyticsHost && `mongodb://${analyticsHost}/quizfocus_analytics_verification?replicaSet=quizfocusAnalytics`;
  const analyticsCredentials = Object.fromEntries(
    Object.values(analyticsProducers).map(key => [key, randomBytes(32).toString('hex')]),
  );
  const notificationSigningKey = randomBytes(48).toString('hex');
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    QUIZFOCUS_DISPOSABLE_VERIFICATION: '1',
    SELLER_PII_KEY_ID: 'verification', SELLER_PII_KEYS: JSON.stringify({ verification: randomBytes(32).toString('base64') }),
    CLIENT_URL: 'http://localhost:5173,http://127.0.0.1:5183',
    CORS_ALLOWED_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5183',
    MONGO_URI: mongoUri, AUTH_MONGO_URI: mongoUri, QUIZ_MONGO_URI: mongoUri, ATTEMPT_MONGO_URI: mongoUri, MEDIA_CONTENT_MONGO_URI: mongoUri,
    MEDIA_DB_NAME: testListingSources ? sourceDatabase : 'quizfocus_verification',
    LISTING_SOURCE_TEST_ISOLATED: testListingSources ? '1' : '',
    MEDIA_EDUCATIONAL_STORAGE_PATH: path.join(temp, 'media'),
    AI_INTEGRATION_MONGO_URI: mongoUri,
    ...(analyticsHost ? {
      ANALYTICS_TEST_MONGO_URI: `mongodb://${analyticsHost}/quizfocus_analytics_ingest_verification?replicaSet=quizfocusAnalytics`,
      ANALYTICS_MONGO_URI: analyticsMongoUri,
      QUIZ_RELEASE_TEST_REPLICA_PORT: analyticsHost.split(':')[1],
    } : {}),
    QUIZ_RELEASE_TEST_STANDALONE_PORT: String(mongoPort),
    MEDIA_TEST_MONGO_PORT: String(mongoPort),
    MCP_PUBLIC_ORIGIN: '', MCP_OAUTH_ISSUER: '', MCP_OAUTH_INTROSPECTION_URL: '',
    MCP_OAUTH_INTROSPECTION_CLIENT_ID: '', MCP_OAUTH_INTROSPECTION_CLIENT_SECRET: '',
    INTEGRATION_GENERATION_URL: '', INTEGRATION_GENERATION_TOKEN: '', INTEGRATION_GENERATION_DAILY_LIMIT: '',
    INTEGRATION_WEBHOOK_ORIGINS: '', INTEGRATION_WEBHOOK_SECRET: '',
    DRAFT_READS_PER_MINUTE: '120', DRAFT_WRITES_PER_MINUTE: '30', AI_GATEWAY_REQUESTS_PER_MINUTE: '240',
    JWT_SECRET: randomBytes(48).toString('hex'), JWT_REFRESH_SECRET: randomBytes(48).toString('hex'),
    AUTH_TERMS_VERSION: 'verification-terms-v1',
    AUTH_TERMS_URL: 'https://legal.example.test/terms',
    AUTH_PRIVACY_VERSION: 'verification-privacy-v1',
    AUTH_PRIVACY_URL: 'https://legal.example.test/privacy',
    INTEGRATION_DELEGATION_SECRET: randomBytes(48).toString('hex'),
    MEDIA_REFERENCE_DELEGATION_SECRET: randomBytes(48).toString('hex'),
    JWT_EXPIRES_IN: '15m', JWT_REFRESH_EXPIRES_IN: '7d',
    MAX_IMPORT_ROWS: '10000', CACHE_DEFAULT_TTL_MS: '30000', CACHE_SHORT_TTL_MS: '15000', CACHE_SEARCH_TTL_MS: '60000',
    MAX_FILE_SIZE_GUEST: '20480', MAX_FILE_SIZE_AUTH: '10485760', MEDIA_MAX_FILE_SIZE: '12582912',
    MEDIA_STORAGE_PATH: path.join(temp, 'media'), ADMIN_EMAIL: 'verification@example.test', HEALTH_CHECK_TIMEOUT_MS: '2500',
    CHALLENGE_LIST_DEFAULT_PAGE_SIZE: '12', CHALLENGE_LIST_MAX_PAGE_SIZE: '50', LEADERBOARD_CACHE_TTL_SECONDS: '15',
    HEALTH_CACHE_TTL_MS: '200', MONGO_MAX_POOL_SIZE: '5',
  };
  for (const name of names) {
    const key = serviceUrlKeys[name] || `${name.replace('-service','').toUpperCase()}_SERVICE_URL`;
    env[key] = `http://127.0.0.1:${ports[name]}`;
  }
  env.ANALYTICS_SERVICE_URL = `http://127.0.0.1:${ports['analytics-service']}`;
  for (const key of [...Object.values(analyticsProducers), 'ANALYTICS_INGEST_KEY']) delete env[key];
  delete env.MARKETPLACE_NOTIFICATION_SIGNING_KEY;
  env.API_GATEWAY_URL = env.GATEWAY_URL;
  if (testMarketplace && !testMarketplaceModeration) {
    const { startMarketplaceStripeFixture } = await import('../tests/fixtures/marketplace-stripe.mjs');
    const fixture = await startMarketplaceStripeFixture();
    closeIntegrationFixtures = fixture.close;
    Object.assign(env, fixture.environment);
  }
  if (testRemoteIntegrations) {
    const { startIntegrationFixtures } = await import('../tests/fixtures/integrations/tls-services.mjs');
    const fixtures = await startIntegrationFixtures(temp, env.GATEWAY_URL);
    closeIntegrationFixtures = fixtures.close;
    Object.assign(env, fixtures.environment);
    const port = await availablePort();
    env.AI_INTEGRATION_REPLICA_URL = 'http://127.0.0.1:' + port;
    launch('ai-integration-replica', process.execPath, [entrypoints['ai-integration-service']], {
      cwd: path.join(root, 'services', 'ai-integration-service'), env: { ...env, PORT: String(port), NODE_ENV: 'production' },
    });
  }
  for (const name of activeServices) {
    const mode = (testProductionAuth && name === 'auth-service') ||
      (testRemoteIntegrations && name === 'ai-integration-service') ? 'production'
      : name === 'marketplace-service' && testMarketplace && !testMarketplaceModeration ? 'test'
        : ['media-service', 'marketplace-service', 'analytics-service', 'parser-service'].includes(name) ? 'development' : 'test';
    const credentials = name === 'analytics-service'
      ? { ...analyticsCredentials, MONGO_URI: analyticsMongoUri }
      : name === 'auth-service'
        ? { ANALYTICS_AUTH_INGEST_KEY: analyticsCredentials.ANALYTICS_AUTH_INGEST_KEY }
      : analyticsProducers[name] ? { ANALYTICS_INGEST_KEY: analyticsCredentials[analyticsProducers[name]] } : {};
    const entrypoint = name === 'marketplace-service' && testMarketplace && !testMarketplaceModeration
      ? path.join(root, 'tests/fixtures/marketplace-worker.mjs') : entrypoints[name] || 'src/server.js';
    launch(name, process.execPath, [entrypoint], { cwd: path.join(root, 'services', name), env: { ...env, ...credentials,
      ...(['marketplace-service', 'social-feed-service'].includes(name) ? { MARKETPLACE_NOTIFICATION_SIGNING_KEY: notificationSigningKey } : {}),
      NODE_ENV: mode, PORT: String(ports[name]) } });
  }
  const probeUrls = testListingSources ? [env.QUIZ_SERVICE_URL, env.MEDIA_SERVICE_URL, env.MARKETPLACE_SERVICE_URL].map(origin => origin + '/api/v1/health')
    : testMediaReleases ? [`${env.MEDIA_SERVICE_URL}/api/v1/health`] : testQuizReleases ? [`${env.QUIZ_SERVICE_URL}/api/v1/health`] : testAnalytics || testMarketplace ? [
    `${env.GATEWAY_URL}/api/v1/livez`,
    ...(testAnalytics ? [`${env.GATEWAY_URL}/api/v1/analytics/ready`] : []),
    ...(testMarketplace ? ['AUTH_SERVICE_URL', 'QUIZ_SERVICE_URL', 'ATTEMPT_SERVICE_URL', 'MEDIA_SERVICE_URL', 'PARSER_SERVICE_URL', 'MARKETPLACE_SERVICE_URL', 'ADMIN_SERVICE_URL', 'SOCIAL_FEED_SERVICE_URL', 'SOCIAL_INTERACTIONS_SERVICE_URL', 'MESSAGE_SERVICE_URL']
      : ['AUTH_SERVICE_URL', 'QUIZ_SERVICE_URL', 'CHALLENGE_SERVICE_URL', 'ATTEMPT_SERVICE_URL', 'MEDIA_SERVICE_URL', 'MARKETPLACE_SERVICE_URL',
        'SOCIAL_FEED_SERVICE_URL', 'SOCIAL_INTERACTIONS_SERVICE_URL', 'SOCIAL_COMMENTS_SERVICE_URL'])
      .map(key => `${env[key]}/api/v1/health`),
  ] : testDrafts ? [`${env.GATEWAY_URL}/api/v1/livez`,
    ...draftServices.map(name => `http://127.0.0.1:${ports[name]}/api/v1/health`),
  ] : testProductionAuth ? [`${env.GATEWAY_URL}/api/v1/livez`, `${env.AUTH_SERVICE_URL}/api/v1/health`]
    : [`${env.GATEWAY_URL}/api/v1/readyz`];
  let ready = false;
  for (let tries = 0; tries < 240; tries++) {
    if (children.some(child => child.exitCode !== null)) break;
    try {
      const responses = await Promise.all(probeUrls.map(url => fetch(url, { signal: AbortSignal.timeout(3000) })));
      if (responses.every(response => response.ok) && (!testRemoteIntegrations ||
          (await fetch(env.AI_INTEGRATION_REPLICA_URL + '/api/v1/readyz', { signal: AbortSignal.timeout(3000) })).ok)) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error('Isolated stack did not become ready. Check the service logs below and the MONGOD_BINARY setting.');
  console.log(testListingSources ? `Isolated listing sources ready: ${env.MARKETPLACE_SERVICE_URL}` : testMediaReleases ? `Isolated Media ready: ${env.MEDIA_SERVICE_URL}` : testQuizReleases ? `Isolated Quiz Core ready: ${env.QUIZ_SERVICE_URL}` : `Isolated stack ready: ${env.GATEWAY_URL}`);
  if (keepServing) {
    await mkdir(path.join(root, '.runtime'), { recursive: true });
    await writeFile(path.join(root, '.runtime', 'verification.json'), JSON.stringify({ gateway: env.GATEWAY_URL, ports, mongoUri }, null, 2));
    if (testMedia) {
      const { ApiClient } = await import('../tests/e2e/helpers/api-client.js');
      const { audioQuestion, gestureQuestion, publishSample } = await import('../tests/fixtures/media/samples.mjs');
      const creator = new ApiClient(env.GATEWAY_URL), participant = new ApiClient(env.GATEWAY_URL);
      const viewer = await participant.registerTestUser('mediaviewer');
      const author = await creator.registerTestUser('mediacreator');
      const spoken = await publishSample(creator, 'Sample · Spoken arithmetic', await audioQuestion(creator));
      const gesture = await publishSample(creator, 'Sample · Match a hand motion', await gestureQuestion(creator));
      console.log(`Disposable creator: ${author.email} / ${author.password}\nDisposable participant: ${viewer.email} / ${viewer.password}\nQuiz paths: /quiz/${spoken} and /quiz/${gesture}`);
    }
    console.log('Serving disposable test data; Ctrl+C stops only these child processes.');
    await new Promise(() => {});
  } else {
    const securitySuite = 'tests/integration/identity-security.test.mjs';
    const relationshipSuite = 'tests/integration/account-relationships.test.mjs';
    const draftSuite = 'tests/integration/draft-api.test.mjs';
    const mcpSuite = 'services/ai-integration-service/tests/mcp.integration.test.mjs';
    const desktopUpdatesSuite = 'tests/integration/desktop-updates.test.mjs';
    const analyticsSuites = ['services/analytics-service/tests/projection-validation.test.js', 'services/analytics-service/tests/events-ingest.test.js', 'tests/integration/analytics-pipeline.test.mjs'];
    const suites = testListingSources ? [['--test', 'tests/listing-source-preparations.test.mjs', 'services/marketplace-service/tests/source-capture-client.test.js']]
      : testMediaReleases ? [['--test', 'tests/media-source-releases.test.mjs', 'services/media-service/tests/']]
      : testQuizReleases ? [['--test', ...(testAuthoringConcurrency ? ['tests/quiz-attempt-concurrency.test.mjs', 'tests/quiz-source-releases.test.mjs'] : ['tests/quiz-source-releases.test.mjs'])]]
      : testAnalytics ? [['--test', ...analyticsSuites]]
      : testMarketplace ? [['--test', ...(testMarketplaceModeration || testMarketplaceSocial ? [] : ['tests/integration/marketplace-creation.test.mjs']),
        ...(testMarketplaceSocial ? [] : ['tests/integration/marketplace-moderation.test.mjs']),
        ...(testMarketplaceModeration ? [] : ['tests/integration/marketplace-social.test.mjs'])]]
      : testRemoteIntegrations ? [['--test', 'tests/integration/remote-integrations.test.mjs']]
      : testDesktopUpdates ? [['--test', desktopUpdatesSuite]] : testMcp ? [['--test', mcpSuite]] : testDrafts ? [['--test', draftSuite]] : testProductionAuth ? [['--test', 'tests/integration/production-auth.test.mjs']]
      : testMedia ? [['--test', 'tests/integration/accessible-media.test.mjs']]
      : testSecurity ? [['--test', securitySuite, relationshipSuite, 'tests/integration/platform-architecture.test.mjs']]
        : [['tests/e2e/runner.js'], ['--test', 'tests/integration/chat-settings.test.mjs', 'tests/integration/platform-architecture.test.mjs', securitySuite, relationshipSuite, draftSuite, mcpSuite, desktopUpdatesSuite, 'tests/quiz-source-releases.test.mjs', 'tests/quiz-attempt-concurrency.test.mjs', 'tests/media-source-releases.test.mjs', ...analyticsSuites]];
    if (!testListingSources && !testMediaReleases && !testQuizReleases && !testProductionAuth && !testMedia && !testSecurity && !testDrafts && !testMcp && !testDesktopUpdates && !testRemoteIntegrations && !testAnalytics && !testMarketplace) {
      const { ApiClient } = await import('../tests/e2e/helpers/api-client.js');
      const authRequire = createRequire(new URL('../services/auth-service/package.json', import.meta.url));
      const { MongoClient, ObjectId } = authRequire('mongoose').mongo;
      const client = new ApiClient(env.GATEWAY_URL);
      const testAdmin = await client.registerTestUser('isolated_admin');
      const mongo = new MongoClient(mongoUri);
      try {
        await mongo.connect();
        const update = await mongo.db().collection('users').updateOne(
          { _id: new ObjectId(testAdmin.userId) }, { $set: { role: 'admin' } },
        );
        if (update.modifiedCount !== 1) throw new Error('Could not provision isolated test administrator');
      } finally {
        await mongo.close();
      }
      env.QUIZFOCUS_TEST_ADMIN_EMAIL = testAdmin.email;
      env.QUIZFOCUS_TEST_ADMIN_PASSWORD = testAdmin.password;
    }
    for (const args of suites) {
      const runnerEnv = testMediaReleases ? { ...env, PORT: String(ports['media-service']) } : args.includes('tests/integration/analytics-pipeline.test.mjs')
        ? { ...env, ANALYTICS_ATTEMPT_INGEST_KEY: analyticsCredentials.ANALYTICS_ATTEMPT_INGEST_KEY,
          ANALYTICS_QUIZ_INGEST_KEY: analyticsCredentials.ANALYTICS_QUIZ_INGEST_KEY } : env;
      const runner = spawn(process.execPath, args, { cwd: root, env: runnerEnv, stdio: 'inherit', windowsHide: true });
      children.push(runner);
      const [code] = await once(runner, 'exit');
      if (code !== 0) process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(error.message);
  // Logs from this isolated stack contain only newly generated test configuration.
  for (const [name, output] of logs) if (output) console.error(`[${name}] ${output.slice(-3000)}`);
  process.exitCode = 1;
} finally {
  if (!keepServing || process.exitCode) await stop();
}
