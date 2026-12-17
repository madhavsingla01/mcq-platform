import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

// Resolve linter script path
const linterCandidates = [
  path.resolve(__dirname, '../scripts/audit_theme_tokens.cjs'),
  path.resolve(__dirname, '../../scripts/audit_theme_tokens.cjs'),
  path.resolve(__dirname, '../../../scripts/audit_theme_tokens.cjs'),
];

let linterPath = null;
for (const cand of linterCandidates) {
  try {
    require.resolve(cand);
    linterPath = cand;
    break;
  } catch {}
}

const { auditCss, auditFile, auditDirectories } = require(linterPath || linterCandidates[0]);

describe('Theme Static Token Linter Test Suite', () => {
  // Test 1: Flags raw hex colors and color functions
  it('Test 1: flags raw hex colors, rgb, rgba, and hsla in sample CSS strings', () => {
    const badCss = `
      .quiz-card {
        color: #FFFFFF;
        background: #000000;
        border: 1px solid #FF4500;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
        outline-color: hsla(20, 100%, 50%, 0.8);
      }
    `;
    const res = auditCss(badCss, 'bad-colors.css');
    assert.equal(res.valid, false, 'Sample CSS containing raw colors must be invalid');
    assert.equal(res.issues.length, 5, 'Must report all 5 raw color declarations');

    const types = res.issues.map(i => i.type);
    assert.ok(types.includes('raw-hex-color'), 'Must flag raw-hex-color');
    assert.ok(types.includes('raw-rgba-color'), 'Must flag raw-rgba-color');
    assert.ok(types.includes('raw-hsla-color'), 'Must flag raw-hsla-color');
    assert.ok(res.issues[0].suggestion.includes('var(--color-'), 'Must include helpful token suggestion');

    // Passing test with design tokens
    const validCss = `
      .quiz-card {
        color: var(--color-text);
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        box-shadow: var(--shadow-sm);
      }
    `;
    const validRes = auditCss(validCss, 'valid-colors.css');
    assert.equal(validRes.valid, true, 'Tokenized CSS must pass with 0 issues');
    assert.equal(validRes.issues.length, 0);
  });

  // Test 2: Flags arbitrary border-radius without var(--radius-*)
  it('Test 2: flags arbitrary border-radius without var(--radius-*) while allowing permitted exceptions', () => {
    const badRadiusCss = `
      .card { border-radius: 8px; }
      .dialog { border-top-left-radius: 16px; }
      .pill { border-radius: 0.5rem; }
    `;
    const res = auditCss(badRadiusCss, 'bad-radius.css');
    assert.equal(res.valid, false);
    assert.equal(res.issues.length, 3);
    assert.ok(res.issues.every(i => i.type === 'arbitrary-radius'));
    assert.ok(res.issues[0].suggestion.includes('var(--radius-'));

    // Permitted exceptions (0, 50%, 9999px) and var(--radius-*)
    const validRadiusCss = `
      .pill { border-radius: 9999px; }
      .avatar { border-radius: 50%; }
      .flat { border-radius: 0; }
      .button { border-radius: var(--radius-control); }
      .container { border-top-left-radius: var(--radius-lg); }
    `;
    const validRes = auditCss(validRadiusCss, 'valid-radius.css');
    assert.equal(validRes.valid, true, 'Permitted exceptions and tokens must be valid');
    assert.equal(validRes.issues.length, 0);
  });

  // Test 3: Flags arbitrary z-index without var(--z-*)
  it('Test 3: flags arbitrary z-index without var(--z-*) while allowing permitted exceptions', () => {
    const badZCss = `
      .modal { z-index: 1300; }
      .dropdown { z-index: 1000; }
      .toast { z-index: 9999; }
      .overlay { z-index: 50; }
    `;
    const res = auditCss(badZCss, 'bad-z.css');
    assert.equal(res.valid, false);
    assert.equal(res.issues.length, 4);
    assert.ok(res.issues.every(i => i.type === 'arbitrary-z-index'));
    assert.ok(res.issues[0].suggestion.includes('var(--z-'));

    // Permitted z-index (auto, 0, var(--z-*))
    const validZCss = `
      .modal { z-index: var(--z-modal); }
      .dropdown { z-index: var(--z-dropdown); }
      .base { z-index: 0; }
      .normal { z-index: auto; }
    `;
    const validRes = auditCss(validZCss, 'valid-z.css');
    assert.equal(validRes.valid, true);
    assert.equal(validRes.issues.length, 0);
  });

  // Test 4: Respects /* theme-token-ignore */ directives
  it('Test 4: respects /* theme-token-ignore */ comment directives', () => {
    const ignoredCss = `
      .special-component {
        /* theme-token-ignore: legacy brand gradient */
        background-color: #123456;
        color: #FFFFFF; /* theme-token-ignore: high-contrast text exception */
        border-radius: 7px; /* theme-token-ignore: fixed third-party container */
        z-index: 42; /* theme-token-ignore: external iframe stacking */
      }
    `;
    const res = auditCss(ignoredCss, 'ignored.css');
    assert.equal(res.valid, true, 'All flagged properties with ignore comments must pass');
    assert.equal(res.issues.length, 0);
  });

  // Test 5: Runs against repository stylesheets and confirms exit code 0
  it('Test 5: runs against the repository stylesheets and confirms 0 errors / exit code 0', () => {
    const platformRoot = path.resolve(__dirname, '..');
    const proc = spawnSync('node', [linterPath], {
      cwd: platformRoot,
      encoding: 'utf8',
      env: process.env,
    });

    if (proc.status !== 0) {
      console.error('Linter Stderr:', proc.stderr);
      console.error('Linter Stdout:', proc.stdout);
    }
    assert.equal(proc.status, 0, `Linter must exit with code 0. Violations output:\n${proc.stdout}`);
    assert.ok(proc.stdout.includes('Violations detected:   0') || proc.stdout.includes('PASSED'), 'Output must confirm zero violations');
  });

  // Boundary Tests
  it('Test 6 (Boundary): CSS syntax errors are caught gracefully without crashing', () => {
    const brokenCss = `.broken { color: #fff`;
    const res = auditCss(brokenCss, 'broken.css');
    assert.equal(res.valid, false);
    assert.equal(res.issues[0].type, 'syntax-error');
  });

  it('Test 7 (Boundary): CSS comments containing hex codes are not flagged as violations', () => {
    const commentWithHex = `
      /* Reference palette: #000000 background and #FF4500 accent */
      .safe-block {
        background: var(--color-bg);
      }
    `;
    const res = auditCss(commentWithHex, 'comment-hex.css');
    assert.equal(res.valid, true);
    assert.equal(res.issues.length, 0);
  });

  it('Test 8 (Boundary): Custom property definitions are not flagged', () => {
    const customProps = `
      :root {
        --custom-brand: #ff4500;
        --custom-radius: 12px;
      }
    `;
    const res = auditCss(customProps, 'custom-props.css');
    assert.equal(res.valid, true);
    assert.equal(res.issues.length, 0);
  });

  it('Test 9 (Boundary): Minified single-line CSS produces accurate line numbers', () => {
    const minified = `.a{color:#ff0000;}.b{border-radius:15px;}`;
    const res = auditCss(minified, 'minified.css');
    assert.equal(res.valid, false);
    assert.equal(res.issues.length, 2);
    assert.equal(res.issues[0].line, 1);
  });
});
