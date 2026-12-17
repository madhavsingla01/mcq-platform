import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOCIAL_DOMAIN_SERVICES = new Set([
  'social-feed-service',
  'social-interactions-service',
  'social-comments-service',
]);
const EXAMPLE_CONFIG_SERVICES = new Set([
  ...SOCIAL_DOMAIN_SERVICES,
  'ai-integration-service',
  'marketplace-service',
  'analytics-service',
]);
const analyticsIngestKeys = {
  'attempt-service': 'ANALYTICS_ATTEMPT_INGEST_KEY',
  'challenge-service': 'ANALYTICS_CHALLENGE_INGEST_KEY',
  'marketplace-service': 'ANALYTICS_MARKETPLACE_INGEST_KEY',
  'quiz-service': 'ANALYTICS_QUIZ_INGEST_KEY',
  'social-feed-service': 'ANALYTICS_SOCIAL_INGEST_KEY',
  'social-interactions-service': 'ANALYTICS_SOCIAL_INGEST_KEY',
  'social-comments-service': 'ANALYTICS_SOCIAL_INGEST_KEY',
};

export const SERVICE_PORTS = {
  'api-gateway': 5000,
  'auth-service': 5001,
  'quiz-service': 5002,
  'parser-service': 5003,
  'attempt-service': 5004,
  'message-service': 5006,
  'media-service': 5007,
  'admin-service': 5008,
  'challenge-service': 5009,
  'social-feed-service': 5010,
  'social-interactions-service': 5011,
  'social-comments-service': 5012,
  'marketplace-service': 5013,
  'ai-integration-service': 5014,
  'analytics-service': 5015,
};

export const SERVICE_PROFILES = Object.freeze({
  core: Object.freeze(['api-gateway', 'auth-service', 'quiz-service', 'attempt-service']),
  authoring: Object.freeze([
    'api-gateway', 'auth-service', 'quiz-service', 'parser-service', 'attempt-service', 'media-service',
  ]),
  social: Object.freeze([
    'api-gateway', 'auth-service', 'social-feed-service',
    'social-interactions-service', 'social-comments-service',
  ]),
  messaging: Object.freeze(['api-gateway', 'auth-service', 'message-service']),
  media: Object.freeze(['api-gateway', 'auth-service', 'media-service']),
  marketplace: Object.freeze([
    'api-gateway', 'auth-service', 'admin-service', 'marketplace-service', 'social-feed-service',
  ]),
  analytics: Object.freeze([
    'api-gateway', 'auth-service', 'quiz-service', 'attempt-service', 'marketplace-service', 'analytics-service',
  ]),
  all: Object.freeze([
    'auth-service', 'quiz-service', 'parser-service', 'attempt-service',
    'social-feed-service', 'social-interactions-service', 'social-comments-service',
    'message-service', 'media-service', 'admin-service', 'challenge-service',
    'marketplace-service', 'ai-integration-service', 'analytics-service', 'api-gateway',
  ]),
});

export function resolveServiceSelection(args, services) {
  let profileName;
  let onlyName;
  let reuseRunning = false;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === '--profile' || argument === '--only') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${argument} requires a value.`);
      if (argument === '--profile') {
        if (profileName) throw new Error('--profile may only be specified once.');
        profileName = value;
      } else {
        if (onlyName) throw new Error('--only may only be specified once.');
        onlyName = value;
      }
      index += 1;
    } else if (argument === '--all') {
      if (profileName || onlyName) throw new Error('--all cannot be combined with --profile or --only.');
      profileName = 'all';
    } else if (argument === '--reuse-running') {
      reuseRunning = true;
    } else {
      throw new Error(`Unknown service launcher option: ${argument}`);
    }
  }

  if (profileName && onlyName) throw new Error('--profile and --only cannot be used together.');

  const serviceByName = new Map(services.map(service => [service.name, service]));
  if (onlyName) {
    const service = serviceByName.get(onlyName);
    if (!service) throw new Error(`Unknown service "${onlyName}" for --only.`);
    return { services: [service], reuseRunning };
  }

  const selectedProfile = profileName || 'core';
  const profile = SERVICE_PROFILES[selectedProfile];
  if (!profile) {
    throw new Error(`Unknown service profile "${selectedProfile}". Available profiles: ${Object.keys(SERVICE_PROFILES).join(', ')}.`);
  }
  const missingServices = profile.filter(name => !serviceByName.has(name));
  if (missingServices.length) {
    throw new Error(`Service profile "${selectedProfile}" references unavailable services: ${missingServices.join(', ')}.`);
  }
  return { services: profile.map(name => serviceByName.get(name)), reuseRunning };
}

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(scriptDirectory, '..');
const requireFromSocialCore = createRequire(path.join(projectRoot, 'packages', 'social-core', 'package.json'));
const { parse: parseDotenv } = requireFromSocialCore('dotenv');

export function readServicePort(serviceName, root) {
  const serviceDirectory = path.join(root, 'services', serviceName);
  const envPath = path.join(serviceDirectory, '.env');
  const examplePath = path.join(serviceDirectory, '.env.example');
  const configPath = fs.existsSync(envPath)
    ? envPath
    : EXAMPLE_CONFIG_SERVICES.has(serviceName)
      ? examplePath
      : envPath;
  if (!fs.existsSync(configPath)) {
    if (SERVICE_PORTS[serviceName]) {
      return SERVICE_PORTS[serviceName];
    }
    throw new Error(`Missing ${envPath}; copy the service .env.example and configure it first.`);
  }

  const parsed = parseDotenv(fs.readFileSync(configPath));
  const port = Number(parsed.PORT || SERVICE_PORTS[serviceName]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${serviceName} requires a valid PORT in its .env file.`);
  }
  return port;
}

export function createServiceEnvironment(service, services, root, processEnv = process.env) {
  const serviceDirectory = path.join(root, 'services', service.name);
  const serviceEnvPath = path.join(serviceDirectory, '.env');
  const serviceEnv = fs.existsSync(serviceEnvPath)
    ? parseDotenv(fs.readFileSync(serviceEnvPath))
    : {};
  const socialBaseEnvPath = path.join(root, 'services', 'social-feed-service', '.env');
  const socialBaseEnv = fs.existsSync(socialBaseEnvPath)
    ? parseDotenv(fs.readFileSync(socialBaseEnvPath))
    : {};

  const childEnv = {
    ...(SOCIAL_DOMAIN_SERVICES.has(service.name) ? socialBaseEnv : {}),
    ...serviceEnv,
    ...processEnv,
    PORT: String(service.port),
  };

  if (service.name === 'analytics-service') {
    const authEnvPath = path.join(root, 'services', 'auth-service', '.env');
    const authEnv = fs.existsSync(authEnvPath) ? parseDotenv(fs.readFileSync(authEnvPath)) : {};
    childEnv.NODE_ENV ||= 'development';
    childEnv.CLIENT_URL ||= authEnv.CLIENT_URL || 'http://localhost:5173';
    childEnv.JWT_SECRET ||= authEnv.JWT_SECRET;
    const auth = services.find(candidate => candidate.name === 'auth-service');
    if (auth) childEnv.AUTH_SERVICE_URL ||= `http://127.0.0.1:${auth.port}`;
    childEnv.MONGO_URI = processEnv.ANALYTICS_MONGO_URI || serviceEnv.MONGO_URI || 'mongodb://127.0.0.1:27018/quizfocus_analytics?directConnection=true';
    if (childEnv.NODE_ENV === 'development') childEnv.ANALYTICS_STUDIO_HISTORY_DB ??= 'quizfocus_analytics_backfill_local';
    const quiz = services.find(candidate => candidate.name === 'quiz-service');
    if (quiz) childEnv.QUIZ_SERVICE_URL ||= `http://127.0.0.1:${quiz.port}`;
    const attempt = services.find(candidate => candidate.name === 'attempt-service');
    if (attempt) childEnv.ATTEMPT_SERVICE_URL ||= `http://127.0.0.1:${attempt.port}`;
    const marketplace = services.find(candidate => candidate.name === 'marketplace-service');
    if (marketplace) childEnv.MARKETPLACE_SERVICE_URL ||= `http://127.0.0.1:${marketplace.port}`;
  }

  if (service.name === 'admin-service') {
    const marketplace = services.find(candidate => candidate.name === 'marketplace-service');
    if (marketplace) childEnv.MARKETPLACE_SERVICE_URL ||= `http://127.0.0.1:${marketplace.port}`;
  }
  if (service.name === 'auth-service') {
    const media = services.find(candidate => candidate.name === 'media-service');
    if (media) childEnv.MEDIA_SERVICE_URL ||= `http://127.0.0.1:${media.port}`;
    const social = services.find(candidate => candidate.name === 'social-feed-service');
    if (social) childEnv.SOCIAL_FEED_SERVICE_URL ||= `http://127.0.0.1:${social.port}`;
  }
  if (service.name === 'marketplace-service') {
    const admin = services.find(candidate => candidate.name === 'admin-service');
    if (admin) childEnv.ADMIN_SERVICE_URL ||= `http://127.0.0.1:${admin.port}`;
    const social = services.find(candidate => candidate.name === 'social-feed-service');
    if (social) childEnv.SOCIAL_FEED_SERVICE_URL ||= `http://127.0.0.1:${social.port}`;
  }

  const notificationConsumers = ['marketplace-service', 'social-feed-service'];
  if (notificationConsumers.includes(service.name)) {
    const partner = service.name === 'marketplace-service' ? 'social-feed-service' : 'marketplace-service';
    const partnerPath = path.join(root, 'services', partner, '.env');
    const partnerEnv = fs.existsSync(partnerPath) ? parseDotenv(fs.readFileSync(partnerPath)) : {};
    const ownKey = processEnv.MARKETPLACE_NOTIFICATION_SIGNING_KEY || serviceEnv.MARKETPLACE_NOTIFICATION_SIGNING_KEY;
    const partnerKey = processEnv.MARKETPLACE_NOTIFICATION_SIGNING_KEY || partnerEnv.MARKETPLACE_NOTIFICATION_SIGNING_KEY;
    if (ownKey && partnerKey && ownKey !== partnerKey) throw new Error('Marketplace and Social Feed notification signing keys must match.');
    const key = ownKey || partnerKey;
    if (key && (Buffer.byteLength(key) < 32 || key === childEnv.JWT_SECRET)) throw new Error('Marketplace notification signing requires an independent secret of at least 32 bytes.');
    if (key) childEnv.MARKETPLACE_NOTIFICATION_SIGNING_KEY = key;
    else delete childEnv.MARKETPLACE_NOTIFICATION_SIGNING_KEY;
  } else {
    delete childEnv.MARKETPLACE_NOTIFICATION_SIGNING_KEY;
  }

  const analyticsKey = analyticsIngestKeys[service.name];
  if (analyticsKey) {
    const analytics = services.find(candidate => candidate.name === 'analytics-service');
    const analyticsEnvPath = path.join(root, 'services', 'analytics-service', '.env');
    const analyticsEnv = fs.existsSync(analyticsEnvPath) ? parseDotenv(fs.readFileSync(analyticsEnvPath)) : {};
    childEnv.ANALYTICS_INGEST_KEY = serviceEnv.ANALYTICS_INGEST_KEY || processEnv[analyticsKey] || analyticsEnv[analyticsKey] || '';
    if (analytics) childEnv.ANALYTICS_SERVICE_URL ||= `http://127.0.0.1:${analytics.port}`;
  }

  // Child processes receive only the credential for their own producer.
  if (service.name !== 'analytics-service') {
    for (const key of Object.values(analyticsIngestKeys)) delete childEnv[key];
    if (!analyticsKey) delete childEnv.ANALYTICS_INGEST_KEY;
  }

  if (service.name === 'ai-integration-service') {
    for (const [key, name] of [
      ['AUTH_SERVICE_URL', 'auth-service'],
      ['QUIZ_SERVICE_URL', 'quiz-service'],
      ['CHALLENGE_SERVICE_URL', 'challenge-service'],
    ]) {
      const core = services.find(candidate => candidate.name === name);
      if (core) childEnv[key] ||= 'http://127.0.0.1:' + core.port;
    }
  }

  if (service.name === 'api-gateway') {
    const serviceRoutes = [
      ['SOCIAL_FEED_SERVICE_URL', 'social-feed-service'],
      ['SOCIAL_INTERACTIONS_SERVICE_URL', 'social-interactions-service'],
      ['SOCIAL_COMMENTS_SERVICE_URL', 'social-comments-service'],
      ['MARKETPLACE_SERVICE_URL', 'marketplace-service'],
      ['AI_INTEGRATION_SERVICE_URL', 'ai-integration-service'],
      ['ANALYTICS_SERVICE_URL', 'analytics-service'],
    ];
    for (const [key, name] of serviceRoutes) {
      const domainService = services.find(candidate => candidate.name === name);
      if (domainService) {
        childEnv[key] = processEnv[key] || serviceEnv[key] || `http://127.0.0.1:${domainService.port}`;
      } else if (name !== 'marketplace-service' && name !== 'analytics-service') {
        throw new Error(`Missing ${name} in the service list.`);
      }
    }
  }

  // --trace-deprecation is a Node flag, not an npm config option. If it was
  // passed to npm, do not replicate npm's warning in every service process.
  for (const key of Object.keys(childEnv)) {
    if (/^npm_config_.*trace.deprecation$/i.test(key)) delete childEnv[key];
  }

  return childEnv;
}
