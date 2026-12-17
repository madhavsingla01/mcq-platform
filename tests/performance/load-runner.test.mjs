import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const run = args => new Promise(resolve => {
  const child = spawn(process.execPath, ['tests/performance/load-runner.mjs', ...args], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, QUIZFOCUS_PERFORMANCE_TARGET: '' } });
  let output = ''; child.stdout.on('data', chunk => output += chunk); child.stderr.on('data', chunk => output += chunk);
  child.once('close', code => resolve({ code, output }));
});
test('load runner requires an explicit target and never substitutes a fixture', async () => {
  const missing = await run([]); assert.equal(missing.code, 1); assert.match(missing.output, /Supply --target/);
  assert.equal((await run(['--target=http://127.0.0.1:1/health'])).code, 1);
  const result = await run(['--target=https://example.com/health']);
  assert.equal(result.code, 1); assert.match(result.output, /Only local/);
});
test('fixture results are labelled, persisted and bounded', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'qf-load-'));
  try {
    const output = path.join(folder, 'report.json');
    const result = await run(['--fixture', '--stages=1', '--duration=.05', `--output=${output}`]);
    assert.equal(result.code, 0, result.output);
    const report = JSON.parse(await readFile(output, 'utf8'));
    assert.equal(report.mode, 'fixture-only'); assert.ok(report.stages[0].total > 0); assert.equal(report.passed, true);
    assert.equal((await run(['--fixture', '--stages=501'])).code, 1);
    assert.equal((await run(['--fixture', '--duration=Infinity'])).code, 1);
    const strict = await run(['--fixture', '--stages=1', '--duration=.05', '--max-p95=.0001', `--output=${output}`]);
    assert.equal(strict.code, 1, strict.output);
    assert.equal(JSON.parse(await readFile(output, 'utf8')).passed, false);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
for (const failure of [429, 500]) test(`HTTP ${failure} fails the availability budget after a healthy probe`, async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'qf-load-')); let count = 0;
  const server = http.createServer((_req, res) => { res.writeHead(++count === 1 ? 200 : failure); res.end('{}'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const output = path.join(folder, 'report.json');
    const result = await run([`--target=http://127.0.0.1:${server.address().port}/health`, '--stages=1', '--duration=.05', `--output=${output}`]);
    assert.equal(result.code, 1, result.output);
    const report = JSON.parse(await readFile(output, 'utf8'));
    assert.equal(report.mode, 'local-target'); assert.equal(report.passed, false); assert.equal(report.stages[0].errorRate, 100);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(folder, { recursive: true, force: true }); }
});
