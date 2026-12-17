#!/usr/bin/env node
/**
 * scripts/audit_theme_tokens.cjs
 * Enterprise Static Theme Token Linter (QuizFocus Design System)
 *
 * Scans stylesheets for:
 * 1. Unauthorized raw hex, rgb, rgba, hsl, hsla colors outside token definitions.
 * 2. Arbitrary border-radius dimensions outside squircle var(--radius-*) tokens.
 * 3. Hardcoded z-index layers outside var(--z-*) tokens.
 * 4. Respects /* theme-token-ignore * / comments as documented exceptions.
 */

const fs = require('fs');
const path = require('path');

// 1. Resilient Multi-Path PostCSS Loader
function resolvePostcss() {
  const candidates = [
    path.resolve(__dirname, '../mcq-platform/apps/desktop-web/node_modules/postcss'),
    path.resolve(__dirname, '../apps/desktop-web/node_modules/postcss'),
    path.resolve(__dirname, './apps/desktop-web/node_modules/postcss'),
    path.resolve(process.cwd(), 'mcq-platform/apps/desktop-web/node_modules/postcss'),
    path.resolve(process.cwd(), 'apps/desktop-web/node_modules/postcss'),
    path.resolve(__dirname, '../mcq-platform/apps/mobile-web/node_modules/postcss'),
    path.resolve(__dirname, '../apps/mobile-web/node_modules/postcss'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        return require(candidate);
      } catch (e) {}
    }
  }
  try {
    return require('postcss');
  } catch (err) {
    throw new Error(
      `PostCSS could not be resolved. Ensure 'apps/desktop-web' dependencies are installed.\n` +
      `Searched:\n` + candidates.map(c => ` - ${c}`).join('\n')
    );
  }
}

const postcss = resolvePostcss();

// 2. Token Suggestion Generators
function suggestColorToken(val) {
  const lower = val.toLowerCase();
  if (lower.includes('#000') || lower.includes('#111') || lower.includes('#121214') || lower.includes('#18181b') || lower.includes('#0b0f19')) {
    return 'var(--color-bg) or var(--color-surface) or var(--color-card)';
  }
  if (lower.includes('#fff') || lower.includes('#f8f9fa') || lower.includes('#f1f1f5')) {
    return 'var(--color-text)';
  }
  if (lower.includes('#a1a1aa') || lower.includes('#71717a') || lower.includes('#818181') || lower.includes('#646471')) {
    return 'var(--color-text-secondary) or var(--color-text-muted)';
  }
  if (lower.includes('#ff4500') || lower.includes('#ff5714') || lower.includes('#c73a00')) {
    return 'var(--color-primary) or var(--color-primary-hover)';
  }
  if (lower.includes('#22c55e') || lower.includes('#147d45')) {
    return 'var(--color-success)';
  }
  if (lower.includes('#ef4444') || lower.includes('#b92329')) {
    return 'var(--color-danger)';
  }
  if (lower.includes('#f59e0b') || lower.includes('#905b00')) {
    return 'var(--color-warning)';
  }
  if (lower.includes('rgba(255, 255, 255, 0.08)') || lower.includes('#27272a') || lower.includes('#343536')) {
    return 'var(--color-border) or var(--color-border-subtle)';
  }
  return 'var(--color-bg), var(--color-surface), var(--color-text), var(--color-primary), var(--color-border)';
}

function suggestRadiusToken(val) {
  if (val.includes('4px')) return 'var(--radius-xs)';
  if (val.includes('6px')) return 'var(--radius-sm)';
  if (val.includes('8px')) return 'var(--radius-control)';
  if (val.includes('10px')) return 'var(--radius-md)';
  if (val.includes('14px')) return 'var(--radius-container)';
  if (val.includes('16px')) return 'var(--radius-lg)';
  if (val.includes('20px')) return 'var(--radius-xl) or var(--radius-card)';
  if (val.includes('24px')) return 'var(--radius-2xl)';
  return 'var(--radius-control) [8px], var(--radius-md) [10px], var(--radius-container) [14px], var(--radius-lg) [16px]';
}

function suggestZIndexToken(val) {
  const num = parseInt(val, 10);
  if (isNaN(num)) return 'var(--z-dropdown), var(--z-modal), var(--z-toast)';
  if (num <= 1000) return 'var(--z-dropdown) [1000] or var(--z-sticky) [1100]';
  if (num <= 1250) return 'var(--z-modal-backdrop) [1200]';
  if (num <= 1350) return 'var(--z-modal) [1300]';
  if (num <= 1450) return 'var(--z-popover) [1400]';
  if (num <= 1550) return 'var(--z-tooltip) [1500]';
  return 'var(--z-toast) [1600]';
}

// 3. Core CSS Content Auditor
function auditCss(cssContent, filename = 'test.css') {
  const issues = [];
  const lines = cssContent.split('\n');
  let root;

  try {
    root = postcss.parse(cssContent, { from: filename });
  } catch (err) {
    return {
      file: filename,
      valid: false,
      issues: [{
        file: filename,
        line: err.line || 1,
        column: err.column || 1,
        type: 'syntax-error',
        prop: 'syntax',
        value: err.message,
        suggestion: 'Fix CSS syntax error',
      }],
      syntaxError: err,
    };
  }

  root.walkDecls((decl) => {
    // A. Ignore custom properties (--*)
    if (decl.prop.startsWith('--')) return;

    const line = decl.source?.start?.line || 1;
    const column = decl.source?.start?.column || 1;
    const prop = decl.prop;
    const val = decl.value;

    // B. Check for /* theme-token-ignore */ directives
    const currentLine = lines[line - 1] || '';
    if (currentLine.includes('theme-token-ignore')) return;

    // Line above declaration
    if (line > 1 && lines[line - 2]?.includes('theme-token-ignore')) return;

    const prevNode = decl.prev();
    if (prevNode && prevNode.type === 'comment' && prevNode.text.includes('theme-token-ignore')) return;

    const nextNode = decl.next();
    if (nextNode && nextNode.type === 'comment' && nextNode.source?.start?.line === line && nextNode.text.includes('theme-token-ignore')) return;

    if (decl.parent && decl.parent.prev && decl.parent.prev()?.type === 'comment' && decl.parent.prev().text.includes('theme-token-ignore')) return;
    if (decl.parent && decl.parent.source && lines[decl.parent.source.start.line - 2]?.includes('theme-token-ignore')) return;

    // Strip urls so data URIs or URL hashes don't get falsely identified as raw colors
    const valueWithoutUrls = val.replace(/url\([^)]*\)/gi, '');

    // C. Rule 1: Raw Hex Colors and Color Functions
    if (/#([0-9a-fA-F]{3,8})\b/.test(valueWithoutUrls)) {
      issues.push({
        file: filename,
        line,
        column,
        type: 'raw-hex-color',
        prop,
        value: val,
        suggestion: `Replace with semantic color token: ${suggestColorToken(val)}`,
      });
      return;
    }

    if (/rgba?\s*\([^)]*\)/i.test(valueWithoutUrls)) {
      issues.push({
        file: filename,
        line,
        column,
        type: 'raw-rgba-color',
        prop,
        value: val,
        suggestion: `Replace with semantic color token: ${suggestColorToken(val)}`,
      });
      return;
    }

    if (/hsla?\s*\([^)]*\)/i.test(valueWithoutUrls)) {
      issues.push({
        file: filename,
        line,
        column,
        type: 'raw-hsla-color',
        prop,
        value: val,
        suggestion: `Replace with semantic color token: ${suggestColorToken(val)}`,
      });
      return;
    }

    // D. Rule 2: Arbitrary Border-Radius
    const isRadiusProp = prop === 'border-radius' || /border-(top|bottom)-(left|right)-radius/.test(prop) || /border-(start|end)-(start|end)-radius/.test(prop);
    if (isRadiusProp) {
      const trimmed = val.trim();
      const isPermittedException = /^(0|0px|50%|100%|9999px|22\.37%|inherit|initial|unset|revert)((\s+(0|0px|50%|100%|9999px|22\.37%|inherit|initial|unset|revert))*)$/.test(trimmed);
      const isAllZeroes = /^(0|0px|\s)+$/.test(trimmed);
      const usesRadiusVar = trimmed.includes('var(--radius-');

      if (!usesRadiusVar && !isPermittedException && !isAllZeroes) {
        if (/\d+(px|rem|em|%)|\b[1-9]\d*\b/.test(trimmed)) {
          issues.push({
            file: filename,
            line,
            column,
            type: 'arbitrary-radius',
            prop,
            value: val,
            suggestion: `Replace with squircle token: ${suggestRadiusToken(val)}`,
          });
          return;
        }
      }
    }

    // E. Rule 3: Arbitrary Z-Index
    if (prop === 'z-index') {
      const trimmed = val.trim();
      const isPermittedZ = /^(auto|0|1|2|inherit|initial|unset|revert)$/.test(trimmed);
      const usesZVar = trimmed.includes('var(--z-');

      if (!usesZVar && !isPermittedZ) {
        if (/^-?\d+$/.test(trimmed)) {
          issues.push({
            file: filename,
            line,
            column,
            type: 'arbitrary-z-index',
            prop,
            value: val,
            suggestion: `Replace with z-index token: ${suggestZIndexToken(val)}`,
          });
          return;
        }
      }
    }
  });

  return {
    file: filename,
    valid: issues.length === 0,
    issues,
  };
}

// 4. File and Directory Discovery
function auditFile(filePath) {
  const resolved = path.resolve(filePath);
  const content = fs.readFileSync(resolved, 'utf8');
  return auditCss(content, resolved);
}

function findCssFiles(dir, fileList = []) {
  if (!fs.existsSync(dir)) return fileList;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'dist' && entry.name !== 'build' && entry.name !== '.git') {
        findCssFiles(fullPath, fileList);
      }
    } else if (entry.isFile() && entry.name.endsWith('.css')) {
      fileList.push(fullPath);
    }
  }
  return fileList;
}

function resolveScanDirectories() {
  const baseCandidates = [
    [
      path.resolve(process.cwd(), 'mcq-platform/apps/desktop-web/src'),
      path.resolve(process.cwd(), 'mcq-platform/apps/mobile-web/src'),
    ],
    [
      path.resolve(process.cwd(), 'apps/desktop-web/src'),
      path.resolve(process.cwd(), 'apps/mobile-web/src'),
    ],
    [
      path.resolve(__dirname, '../mcq-platform/apps/desktop-web/src'),
      path.resolve(__dirname, '../mcq-platform/apps/mobile-web/src'),
    ],
    [
      path.resolve(__dirname, '../apps/desktop-web/src'),
      path.resolve(__dirname, '../apps/mobile-web/src'),
    ],
  ];
  for (const group of baseCandidates) {
    if (group.every(d => fs.existsSync(d))) return group;
  }
  return [process.cwd()];
}

function auditDirectories(targetDirs) {
  let dirs = [];
  if (Array.isArray(targetDirs)) {
    dirs = targetDirs;
  } else if (typeof targetDirs === 'string') {
    dirs = [targetDirs];
  } else {
    dirs = resolveScanDirectories();
  }

  const files = [];
  for (const d of dirs) {
    findCssFiles(d, files);
  }
  // Sort files deterministically
  files.sort();

  const results = [];
  let totalIssues = 0;

  for (const file of files) {
    const result = auditFile(file);
    if (!result.valid) {
      totalIssues += result.issues.length;
    }
    results.push(result);
  }

  return {
    totalFiles: files.length,
    scannedFiles: results.length,
    totalIssues,
    results,
  };
}

// 5. CLI Execution
function runCli(args = []) {
  console.log('QuizFocus Design System — Static Theme Token Linter\n');
  const target = args[0];
  let summary;

  if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
    const res = auditFile(target);
    summary = {
      totalFiles: 1,
      scannedFiles: 1,
      totalIssues: res.issues.length,
      results: [res],
    };
  } else {
    summary = auditDirectories(target);
  }

  let errorCount = 0;
  for (const res of summary.results) {
    if (!res.valid) {
      for (const issue of res.issues) {
        errorCount++;
        const rel = path.relative(process.cwd(), issue.file).replace(/\\/g, '/');
        console.error(`[ERROR] ${rel}:${issue.line}:${issue.column} [${issue.type}]`);
        console.error(`  Declaration: ${issue.prop}: ${issue.value}`);
        console.error(`  Suggestion:  ${issue.suggestion}\n`);
      }
    }
  }

  console.log('--------------------------------------------------');
  console.log(`Files inspected:       ${summary.scannedFiles}`);
  console.log(`Violations detected:   ${errorCount}`);

  if (errorCount === 0) {
    console.log('Result:                PASSED (Exit Code 0)\n');
    process.exitCode = 0;
    return 0;
  } else {
    console.error('Result:                FAILED (Exit Code 1)\n');
    process.exitCode = 1;
    return 1;
  }
}

if (require.main === module) {
  const exitCode = runCli(process.argv.slice(2));
  process.exit(exitCode);
}

module.exports = {
  auditCss,
  auditFile,
  auditDirectories,
  runCli,
  suggestColorToken,
  suggestRadiusToken,
  suggestZIndexToken,
};
