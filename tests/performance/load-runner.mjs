#!/usr/bin/env node
// HTTP measurements only. Integration suites check application integrity.
import http from 'node:http';
import https from 'node:https';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
let server;
const agents = { 'http:': new http.Agent({ keepAlive: true, maxSockets: 500 }), 'https:': new https.Agent({ keepAlive: true, maxSockets: 500 }) };
try {
  const { values: args } = parseArgs({ options: {
    stages: { type: 'string', default: '10,50,100' }, duration: { type: 'string', default: '3' },
    target: { type: 'string' }, fixture: { type: 'boolean', default: false }, quick: { type: 'boolean', default: false },
    'max-error-rate': { type: 'string', default: '1' }, 'max-p95': { type: 'string', default: '1500' },
    output: { type: 'string' }, help: { type: 'boolean', short: 'h', default: false },
  } });
  if (args.help) {
    console.log('Usage: npm run test:load -- --target=http://127.0.0.1:PORT/api/v1/health [--stages=10,50,100] [--duration=3] [--max-p95=1500] [--max-error-rate=1] [--output=FILE]\nUse --fixture explicitly for an HTTP harness self-check. It does not measure QuizFocus. Targets must be local disposable test stacks. No automatic fallback. 429 counts against the availability budget.');
  } else {
    const stages = args.quick ? [10, 50, 100] : args.stages.split(',').map(Number);
    const duration = args.quick ? 2 : Number(args.duration);
    const maxError = Number(args['max-error-rate']), maxP95 = Number(args['max-p95']);
    if (!stages.length || stages.length > 10 || stages.some(n => !Number.isInteger(n) || n < 1 || n > 500)
      || !Number.isFinite(duration) || duration < .05 || duration > 60
      || !Number.isFinite(maxError) || maxError < 0 || maxError > 100 || !Number.isFinite(maxP95) || maxP95 <= 0) throw new Error('Invalid budget: 1–10 stages, 1–500 workers, .05–60 seconds per stage, 0–100% error rate, positive p95.');
    if (args.fixture && args.target) throw new Error('Choose --fixture or --target, not both.');
    let target = args.target || process.env.QUIZFOCUS_PERFORMANCE_TARGET;
    if (args.fixture) {
      server = http.createServer((_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"fixture":true}'); });
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      target = `http://127.0.0.1:${server.address().port}/health`;
    }
    if (!target) throw new Error('Supply --target for your disposable test stack, or explicitly use --fixture for a harness self-check.');
    const url = new URL(target);
    if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
      || url.username || url.password || url.search || url.hash) throw new Error('Only local targets without credentials, query strings or fragments are supported.');
    const request = () => new Promise(resolve => {
      const start = performance.now(); let settled = false;
      const done = status => { if (!settled) { settled = true; resolve({ status, ms: performance.now() - start }); } };
      const req = (url.protocol === 'https:' ? https : http).get(url, { agent: agents[url.protocol], headers: { accept: 'application/json' } }, res => {
        let bytes = 0;
        res.on('data', chunk => { bytes += chunk.length; if (bytes > 1048576) req.destroy(new Error('Response exceeds 1 MB')); });
        res.on('end', () => done(res.statusCode || 0)); res.on('error', () => done(0)); res.on('aborted', () => done(0));
      });
      const timer = setTimeout(() => req.destroy(new Error('Request deadline exceeded')), 8000);
      req.on('close', () => clearTimeout(timer)); req.on('error', () => done(0));
    });
    const probe = await request();
    if (probe.status < 200 || probe.status >= 300) throw new Error(`Target probe failed (HTTP ${probe.status || 'network failure'}). No fixture was substituted.`);
    console.log(args.fixture ? 'FIXTURE ONLY — HTTP harness self-check; no QuizFocus capacity claim.' : 'LOCAL TARGET — HTTP measurements; no database-integrity or root-cause claim.');
    const reports = [];
    for (const workers of stages) {
      const started = performance.now(), end = started + duration * 1000;
      let total = 0, success = 0, rateLimited = 0; const statuses = {}, histogram = new Uint32Array(8002);
      await Promise.all(Array.from({ length: workers }, async () => {
        while (performance.now() < end) {
          const result = await request(); total++; statuses[result.status] = (statuses[result.status] || 0) + 1;
          if (result.status >= 200 && result.status < 300) success++;
          if (result.status === 429) rateLimited++;
          histogram[Math.min(histogram.length - 1, Math.ceil(result.ms))]++;
        }
      }));
      const percentile = p => { let count = 0; for (let n = 0; n < histogram.length; n++) { count += histogram[n]; if (count >= Math.ceil(total * p)) return n; } return 0; };
      const elapsedSeconds = (performance.now() - started) / 1000, errorRate = total ? (total - success) / total * 100 : 100;
      const report = { workers, elapsedSeconds, total, success, rateLimited, statuses, rps: total / elapsedSeconds, errorRate, p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) };
      reports.push({ ...report, passed: total > 0 && errorRate <= maxError && report.p95 <= maxP95 });
      console.log(JSON.stringify(reports.at(-1)));
    }
    const report = { recordedAt: new Date().toISOString(), mode: args.fixture ? 'fixture-only' : 'local-target', target: url.href,
      scope: 'HTTP GET transport only; not browser smoothness, database integrity, authenticated writes or production capacity', budgets: { maxErrorRate: maxError, maxP95Ms: maxP95 }, stages: reports, passed: reports.every(r => r.passed) };
    const output = args.output || path.join('.runtime', 'test-results', `http-load-${Date.now()}.json`);
    await mkdir(path.dirname(output), { recursive: true }); await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    console.log(`${report.passed ? 'PASS' : 'FAIL'}: ${output}`); if (!report.passed) process.exitCode = 1;
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { Object.values(agents).forEach(agent => agent.destroy()); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } }
