#!/usr/bin/env node

/**
 * Master E2E Runner for QuizFocus Centralized Theme Manager & Design System
 * Executes all 4 test tiers in isolated child processes to ensure zero global state leakage.
 */

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TIERS = [
  {
    tier: 1,
    name: 'Tier 1: Feature Coverage (F1–F14)',
    file: 'theme-e2e-tier1.test.mjs',
    expectedTests: 70,
  },
  {
    tier: 2,
    name: 'Tier 2: Boundary & Corner Cases (F1–F14)',
    file: 'theme-e2e-tier2.test.mjs',
    expectedTests: 70,
  },
  {
    tier: 3,
    name: 'Tier 3: Cross-Feature Interactions',
    file: 'theme-e2e-tier3.test.mjs',
    expectedTests: 14,
  },
  {
    tier: 4,
    name: 'Tier 4: Real-World Application Workflows',
    file: 'theme-e2e-tier4.test.mjs',
    expectedTests: 7,
  },
];

const args = process.argv.slice(2);
const tierArg = args.find((a) => a.startsWith('--tier='));
const selectedTiers = tierArg
  ? TIERS.filter((t) => t.tier === Number(tierArg.split('=')[1]))
  : TIERS;

function runTierInIsolatedProcess(tierConfig) {
  const filePath = path.join(__dirname, tierConfig.file);
  const startTime = Date.now();

  return new Promise((resolve) => {
    let stdoutData = '';
    let stderrData = '';

    const proc = spawn(process.execPath, ['--test', filePath], {
      env: { ...process.env, FORCE_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    proc.stdout.on('data', (chunk) => {
      stdoutData += chunk.toString();
      process.stdout.write(chunk);
    });

    proc.stderr.on('data', (chunk) => {
      stderrData += chunk.toString();
      process.stderr.write(chunk);
    });

    proc.on('close', (code) => {
      const elapsedMs = Date.now() - startTime;
      
      // Parse TAP / test runner output
      const passMatch = stdoutData.match(/pass\s+(\d+)/i);
      const failMatch = stdoutData.match(/fail\s+(\d+)/i);
      const testsMatch = stdoutData.match(/tests\s+(\d+)/i);

      const passCount = passMatch ? parseInt(passMatch[1], 10) : 0;
      const failCount = failMatch ? parseInt(failMatch[1], 10) : (code === 0 ? 0 : 1);
      const totalTests = testsMatch ? parseInt(testsMatch[1], 10) : passCount + failCount;

      resolve({
        tier: tierConfig.tier,
        name: tierConfig.name,
        code,
        passed: code === 0 && failCount === 0,
        tests: totalTests,
        passCount,
        failCount,
        durationMs: elapsedMs,
      });
    });
  });
}

async function main() {
  console.log('\n================================================================================');
  console.log('   QUIZFOCUS CENTRALIZED THEME MANAGER — MASTER E2E TEST RUNNER (TIERS 1–4)   ');
  console.log('================================================================================\n');

  const results = [];
  for (const tier of selectedTiers) {
    console.log(`\n▶ Starting execution for ${tier.name}...`);
    console.log(`  Target file: ${tier.file}`);
    console.log('--------------------------------------------------------------------------------');
    const res = await runTierInIsolatedProcess(tier);
    results.push(res);
  }

  // Print Formatted Summary Table
  console.log('\n================================================================================');
  console.log('                               EXECUTION SUMMARY                                ');
  console.log('================================================================================');
  console.log('| Tier | Suite Name                                | Tests | Pass | Fail | Status | Time(ms) |');
  console.log('|:----:|:------------------------------------------|:-----:|:----:|:----:|:------:|:--------:|');

  let totalTestsAll = 0;
  let totalPassAll = 0;
  let totalFailAll = 0;
  let totalDurationAll = 0;

  for (const r of results) {
    totalTestsAll += r.tests;
    totalPassAll += r.passCount;
    totalFailAll += r.failCount;
    totalDurationAll += r.durationMs;

    const statusBadge = r.passed ? '✔ PASS' : '✖ FAIL';
    const tierPadded = String(r.tier).padEnd(4);
    const namePadded = r.name.padEnd(41);
    const testsPadded = String(r.tests).padStart(5);
    const passPadded = String(r.passCount).padStart(4);
    const failPadded = String(r.failCount).padStart(4);
    const statusPadded = statusBadge.padEnd(6);
    const timePadded = String(r.durationMs).padStart(8);

    console.log(`| ${tierPadded} | ${namePadded} | ${testsPadded} | ${passPadded} | ${failPadded} | ${statusPadded} | ${timePadded} |`);
  }

  console.log('--------------------------------------------------------------------------------');
  const summaryLine = `| ALL  | Total Across Executed Tiers               | ${String(totalTestsAll).padStart(5)} | ${String(totalPassAll).padStart(4)} | ${String(totalFailAll).padStart(4)} | ${totalFailAll === 0 ? '✔ PASS' : '✖ FAIL'} | ${String(totalDurationAll).padStart(8)} |`;
  console.log(summaryLine);
  console.log('================================================================================');

  const allPassed = results.every((r) => r.passed);
  if (allPassed) {
    console.log(`\n✔ 100% PASS: All ${totalTestsAll} tests across ${results.length} tier(s) passed cleanly with 0 failures.\n`);
    process.exit(0);
  } else {
    console.error(`\n✖ TEST SUITE FAILURE: ${totalFailAll} test(s) failed across executed tiers.\n`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal runner error:', err);
  process.exit(1);
});
