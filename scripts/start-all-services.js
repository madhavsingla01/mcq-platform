/**
 * QuizFocus Microservices Orchestrator
 * Spawns and supervises configured application services, including the API gateway.
 * Service ports are read from local .env files, with examples as defaults for
 * the split Social services. Those services share the feed service's local config.
 */

import { spawn } from 'child_process';
import { existsSync } from 'node:fs';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServiceEnvironment, readServicePort, resolveServiceSelection } from './service-launch-config.js';
import { ensureLocalAnalyticsDatabase } from './local-analytics-mongo.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.join(__dirname, '..');
const npmCli = [
  process.env.npm_execpath,
  path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
].find(candidate => candidate && existsSync(candidate));
if (!npmCli) throw new Error('Could not locate npm CLI. Start the services with npm run services:start.');

const SERVICES = [
  { name: 'auth-service', label: 'AUTH', color: '\x1b[36m' },
  { name: 'quiz-service', label: 'QUIZ', color: '\x1b[32m' },
  { name: 'parser-service', label: 'PARSER', color: '\x1b[33m' },
  { name: 'attempt-service', label: 'ATTEMPT', color: '\x1b[35m' },
  { name: 'social-feed-service', label: 'SOCIAL-FEED', color: '\x1b[34m' },
  { name: 'social-interactions-service', label: 'SOCIAL-INTERACTIONS', color: '\x1b[34m' },
  { name: 'social-comments-service', label: 'SOCIAL-COMMENTS', color: '\x1b[34m' },
  { name: 'message-service', label: 'MESSAGE', color: '\x1b[38;5;208m' },
  { name: 'media-service', label: 'MEDIA', color: '\x1b[38;5;141m' },
  { name: 'admin-service', label: 'ADMIN', color: '\x1b[38;5;214m' },
  { name: 'challenge-service', label: 'CHALLENGE', color: '\x1b[38;5;178m' },
  { name: 'marketplace-service', label: 'MARKETPLACE', color: '\x1b[38;5;172m' },
  { name: 'ai-integration-service', label: 'AI-INTEGRATION', color: '\x1b[38;5;141m' },
  { name: 'analytics-service', label: 'ANALYTICS', color: '\x1b[38;5;45m' },
  { name: 'api-gateway', label: 'GATEWAY', color: '\x1b[31m' },
].map((service) => ({ ...service, port: readServicePort(service.name, root) }));

const children = [];

function log(label, color, message) {
  const reset = '\x1b[0m';
  const gray = '\x1b[90m';
  const lines = message.toString().trim().split('\n');
  for (const line of lines) {
    if (line.trim()) {
      console.log(`${color}[${label}]${reset} ${line}`);
    }
  }
}

function startService(svc) {
  const cwd = path.join(root, 'services', svc.name);
  const childEnv = createServiceEnvironment(svc, SERVICES, root);

  const child = spawn(process.execPath, [npmCli, 'run', 'dev'], {
    cwd,
    env: childEnv,
    windowsHide: true,
  });

  child.stdout.on('data', (d) => log(svc.label, svc.color, d));
  child.stderr.on('data', (d) => log(svc.label, svc.color, d));
  child.on('error', (error) => {
    log(svc.label, svc.color, `Failed to start: ${error.message}`);
  });

  child.on('close', (code) => {
    log(svc.label, svc.color, `Process exited with code ${code}`);
  });

  children.push(child);
  return child;
}

const isPortAvailable = (port) => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      resolve(false);
      return;
    }
    reject(error);
  });
  server.listen(port, () => {
    server.close((error) => error ? reject(error) : resolve(true));
  });
});

async function isExpectedHealthyService(service) {
  try {
    const response = await fetch(`http://127.0.0.1:${service.port}/api/v1/health`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return false;
    const health = await response.json();
    return health.service === service.name && health.status === 'healthy';
  } catch {
    return false;
  }
}

const startAllServices = async () => {
  const occupiedPorts = [];
  const servicesToStart = [];
  const selection = resolveServiceSelection(process.argv.slice(2), SERVICES);
  const { reuseRunning } = selection;
  for (const service of selection.services) {
    if (await isPortAvailable(service.port)) {
      servicesToStart.push(service);
    } else if (reuseRunning && await isExpectedHealthyService(service)) {
      console.log(`Reusing ${service.name} on port ${service.port}.`);
    } else {
      occupiedPorts.push(`${service.port} (${service.label})`);
    }
  }

  if (occupiedPorts.length) {
    console.error(`Cannot start services; these ports are already in use: ${occupiedPorts.join(', ')}`);
    console.error('Stop the existing processes or configure a different port before retrying.');
    console.error('To reuse healthy QuizFocus services, run: npm run services:all -- --reuse-running');
    process.exitCode = 1;
    return;
  }

  console.log(`Using service selection: ${selection.services.map(service => service.name).join(', ')}`);
  const analytics = servicesToStart.find(service => service.name === 'analytics-service');
  if (analytics) {
    const database = await ensureLocalAnalyticsDatabase(createServiceEnvironment(analytics, SERVICES, root), root);
    if (database) children.push(database);
  }
  console.log('🚀 Starting QuizFocus services...\n');
  for (const service of servicesToStart) startService(service);
};

startAllServices().catch((error) => {
  console.error('Failed to check service ports:', error);
  process.exitCode = 1;
});

// Graceful cleanup
let isShuttingDown = false;
function cleanup() {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log('\n🛑 Shutting down all microservices...');
  const shutdowns = children.map((child) => new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }

    if (process.platform !== 'win32') {
      child.kill('SIGINT');
      child.once('close', resolve);
      return;
    }

    const childClosed = new Promise((childResolve) => child.once('close', childResolve));
    const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
    killer.once('error', (error) => {
      console.error(`Failed to stop service process ${child.pid}: ${error.message}`);
      child.kill();
      resolve();
    });
    killer.once('close', (code) => {
      if (code !== 0) console.error(`taskkill failed for service process ${child.pid} (exit ${code}).`);
      resolve();
    });
    childClosed.then(resolve);
  }));

  Promise.all(shutdowns).then(() => {
    process.exitCode = 0;
  });
}

process.once('SIGINT', cleanup);
process.once('SIGTERM', cleanup);
