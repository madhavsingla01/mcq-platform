import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const groups = {
  smoke: { purpose: 'Fast shared-contract and Gateway checks.', tasks: [['npm', 'contracts:test'], ['npm', 'gateway:build'], ['node', '--test', 'tests/gateway-runtime.test.mjs']] },
  contracts: { purpose: 'Canonical runtime contracts and SDK compatibility.', tasks: [['npm', 'contracts:test'], ['npm', 'test:sdk']] },
  analytics: { purpose: 'Projection input validation, transactional ingestion/replay and isolated Studio/Gateway reporting. Requires the documented MongoDB/media tools; no production financial or capacity claim.', tasks: [['npm', 'contracts:test'], ['package', 'services/analytics-service', 'test'], ['npm', 'test:integration:analytics']] },
  ui: { purpose: 'Component behavior and shared navigation/theme regressions; no browser timing claims.', tasks: [['npm', 'test:design-ui'], ['npm', 'test:question-bank:ui'], ['npm', 'test:marketplace:ui'], ['npm', 'test:media:ui']] },
  smoothness: { purpose: 'UI motion/theme/navigation guardrails only. Actual FPS, INP and frame traces require the browser acceptance checklist in docs/maintenance/TEST_COMMANDS.md.', tasks: [['npm', 'check:design-ui'], ['npm', 'lint:theme'], ['node', '--test', '--test-concurrency=1', 'tests/workspace-sidebar-ui.test.mjs', 'tests/icon-navigation-theme-ui.test.mjs', 'tests/theme-persistence-unit.test.mjs']] },
  'question-bank': { purpose: 'Owner-scoped question-bank contracts, editor/recovery/media, Quiz Core rules and disposable Gateway integration.', tasks: [['npm', 'contracts:test'], ['npm', 'test:question-bank:ui'], ['npm', 'test:media:ui'], ['package', 'services/quiz-service', 'test'], ['npm', 'test:integration:desktop-updates']] },
  authoring: { purpose: 'Quiz/Challenge authoring, typed question preservation, isolated Gateway workflows and transactional publication/start/progress/submission/source-release/rollback and timer/secrecy invariants.', tasks: [['npm', 'contracts:test'], ['package', 'services/quiz-service', 'test'], ['package', 'services/attempt-service', 'test'], ['package', 'services/challenge-service', 'test'], ['npm', 'test:invariants'], ['npm', 'test:integration:desktop-updates'], ['npm', 'test:authoring:concurrency']] },
  recovery: { purpose: 'Disposable integration stack: token revocation, webhook retry, import failure and idempotency recovery. Requires MongoDB and documented media tools.', tasks: [['npm', 'test:integration:remote'], ['npm', 'test:integration:drafts'], ['npm', 'test:integration:desktop-updates']] },
  concurrency: { purpose: 'Gateway/Auth rate-limit boundaries; business resource races remain covered by domain integration suites.', tasks: [['npm', 'test:concurrency']] },
  marketplace: { purpose: 'Seller/buyer UI, Marketplace domain tests and real local service integration with test payment fixtures.', tasks: [['npm', 'test:marketplace:ui'], ['package', 'services/marketplace-service', 'test'], ['npm', 'test:integration:marketplace'], ['npm', 'test:integration:marketplace:moderation'], ['npm', 'test:integration:marketplace:social']] },
  ai: { purpose: 'AI service, MCP, OAuth, webhooks, SDK and private-draft integration boundaries.', tasks: [['package', 'services/ai-integration-service', 'test'], ['npm', 'test:sdk'], ['npm', 'test:integration:mcp'], ['npm', 'test:integration:remote'], ['npm', 'test:integration:drafts']] },
  security: { purpose: 'Identity and production cookie/CSRF tests plus dependency audit. Does not certify all production controls.', tasks: [['npm', 'test:security'], ['npm', 'test:security:production'], ['npm', 'security:audit']] },
};
const args = process.argv.slice(2), name = args[0], group = groups[name];
if (args.includes('--list')) { console.log(JSON.stringify(groups, null, 2)); }
else if (!group || args.slice(1).some(arg => arg !== '--plan')) { console.error('Choose one group: ' + Object.keys(groups).join(', ') + '; optional --plan prints commands without running them.'); process.exitCode = 1; }
else {
  console.log(`${name}: ${group.purpose}`);
  if (args.includes('--plan')) group.tasks.forEach(task => console.log(JSON.stringify(task)));
  else {
    const npmCli = process.env.npm_execpath || require.resolve('npm/bin/npm-cli.js');
    const results = []; const startedAt = new Date().toISOString();
    for (const task of group.tasks) {
      const cmd = task[0] === 'node' ? task.slice(1) : task[0] === 'package' ? [npmCli, '--prefix', task[1], task[2]] : [npmCli, 'run', task[1]];
      console.log(`Running ${JSON.stringify(task)}`); const started = Date.now();
      const code = await new Promise(resolve => {
        const child = spawn(process.execPath, cmd, { cwd: root, stdio: 'inherit', env: process.env });
        child.once('error', error => { console.error(error.message); resolve(1); });
        child.once('close', exit => resolve(exit ?? 1));
      });
      results.push({ task, code, elapsedMs: Date.now() - started });
      if (code !== 0) { process.exitCode = 1; break; }
    }
    const output = path.join(root, '.runtime/test-results', `${name}-${Date.now()}.json`);
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify({ group: name, purpose: group.purpose, startedAt, finishedAt: new Date().toISOString(), plannedTasks: group.tasks.length, results, passed: results.length === group.tasks.length && results.every(r => r.code === 0) }, null, 2) + '\n');
    console.log(`Results: ${output}`);
  }
}
