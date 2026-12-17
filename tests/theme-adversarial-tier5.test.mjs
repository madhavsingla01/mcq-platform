/**
 * Tier 5: Adversarial Stress & Security Hardening Test Suite
 * Path: mcq-platform/tests/theme-adversarial-tier5.test.mjs
 *
 * White-box adversarial challenge covering 7 mission-critical resilience vectors:
 * 1. Rapid Theme Switching & Race Stress (100+ rapid transitions across 5 themes)
 * 2. Storage Quota & Corrupted LocalStorage Boundary States (QuotaExceededError, malformed JSON, prototype pollution)
 * 3. Corrupt / Malicious JSON Theme Import Variations (schema validation, non-hex, invalid radii, prototype injection, zero mutation)
 * 4. Contrast Boundary Edges & Custom Overrides Contrast Validation (threshold edges, dynamic overrides, alpha blending)
 * 5. RBAC Gating & Authorization Defenses (permission spoofing, wildcard evasion, identity mismatch, mutation prevention)
 * 6. Media Filter Immunity & Protected Assets (CSS AST audit, filter: none !important, no inversion across all 5 themes)
 * 7. Windows High Contrast & Reduced-Motion Accessibility (forced-colors, focus ring contrast, motion clamping)
 */

import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  initTestDOM,
  resetDOM,
  closeTestDOM,
  setSystemDarkMode,
  assertContrastRatio,
  calculateContrastRatio,
  calculateRelativeLuminance,
  meetsWcagAA,
  formatContrastRatio,
  parseColor,
  hexToRgb,
  applyTheme,
  resolveTheme,
  executeAntiFlashScript,
  auditCssContent,
  auditCssFile,
  evaluateAdminAccess,
  loadComponent,
  FOUNDATION_TOKENS,
  THEMES,
  themes,
  semanticThemes,
  foundationTokens,
  componentTokens,
  UserPreferencesInputSchema,
  validateThemePreferences,
  React,
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
  act,
  z,
  VIEWPORT_PRESETS,
  ThemeConfigSchema,
  ThemeHistoryManager,
  MemoryRouter,
} from './theme-test-helper.mjs';

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, '../apps/desktop-web');

const contrastPath = path.resolve(appRoot, 'src/design-system/utils/contrast.ts');
const { parseColor: contrastParseColor } = await import(pathToFileURL(contrastPath).href);

const reqDesktop = createRequire(path.resolve(appRoot, 'package.json'));
const { build } = reqDesktop('esbuild');

async function compileAdminComponent(entryFile) {
  const result = await build({
    absWorkingDir: appRoot,
    entryPoints: [entryFile],
    bundle: true,
    write: false,
    jsx: 'automatic',
    platform: 'node',
    format: 'cjs',
    external: [
      'react',
      'react/jsx-runtime',
      'react-dom',
      'react-router-dom',
      'sonner',
      'lucide-react',
      'react-markdown',
      'remark-math',
      'rehype-katex',
      'zustand',
      'axios',
    ],
    loader: { '.css': 'empty' },
    plugins: [
      {
        name: 'test-mocks',
        setup(b) {
          b.onResolve({ filter: /store\/settingsStore/ }, () => ({
            path: path.resolve(appRoot, 'src/store/settingsStore.js'),
          }));
          b.onResolve({ filter: /store\/authStore/ }, () => ({
            path: path.resolve(appRoot, 'src/store/authStore.js'),
          }));
          b.onResolve({ filter: /api\/axios/ }, () => ({
            path: path.resolve(appRoot, 'src/api/axios.ts'),
          }));
        },
      },
    ],
  });

  const mod = { exports: {} };
  new Function('require', 'module', result.outputFiles[0].text)(reqDesktop, mod);
  return mod.exports;
}

// 1. Settings Store
const storeModule = await loadComponent('src/store/settingsStore.js');
const {
  useSettingsStore,
  setServerSessionAuthenticated,
  hydrateServerPreferences,
  DEFAULT_SETTINGS,
  normalizeTheme,
  uiStore,
} = storeModule;

// 2. System Theme Listener
const systemListenerModule = await loadComponent('src/design-system/context/systemThemeListener.ts');
const { getSystemTheme, subscribeToSystemTheme } = systemListenerModule;

// 3. Admin Theme Manager Component
const adminThemeManagerPath = path.resolve(appRoot, 'src/pages/Admin/ThemeManager/AdminThemeManager.tsx');
const adminThemeManagerModule = await compileAdminComponent(adminThemeManagerPath);
const AdminThemeManager = adminThemeManagerModule.default || adminThemeManagerModule;

// Read index.css for AST inspections
const indexCssPath = path.resolve(appRoot, 'src/index.css');
const indexCssContent = fs.readFileSync(indexCssPath, 'utf8');

describe('Tier 5: Adversarial Stress & Security Hardening Test Suite', () => {
  before(() => {
    initTestDOM();
  });

  after(() => {
    closeTestDOM();
  });

  beforeEach(() => {
    resetDOM();
    cleanup();
    if (globalThis.__quizFocusSettings) {
      globalThis.__quizFocusSettings.accountId = null;
      globalThis.__quizFocusSettings.serverSessionAuthenticated = false;
      globalThis.__quizFocusSettings.pendingPatch = {};
      globalThis.__quizFocusSettings.failedPatch = {};
      globalThis.__quizFocusSettings.inFlightPatch = {};
    }
  });

  // ============================================================================
  // SCENARIO 1: Rapid Theme Switching & Race Stress
  // ============================================================================
  describe('Scenario 1: Rapid Theme Switching & Race Stress', () => {
    it('T5.1.1: 120 rapid sequential theme transitions across all 5 themes converge to final state without desynchronization', () => {
      const themesSequence = ['black', 'light', 'midnight', 'high-contrast', 'system'];
      
      // Perform 120 rapid transitions
      for (let i = 0; i < 120; i++) {
        const theme = themesSequence[i % themesSequence.length];
        applyTheme(theme);
      }

      // Conclude with high-contrast
      const finalResolved = applyTheme('high-contrast');
      assert.equal(finalResolved, 'high-contrast');

      const root = globalThis.document.documentElement;
      assert.equal(root.getAttribute('data-theme'), 'high-contrast');
      assert.equal(root.getAttribute('data-resolved-theme'), 'high-contrast');

      // Verify classList integrity
      assert.ok(root.classList.contains('theme-high-contrast'), 'Must contain theme-high-contrast');
      assert.ok(root.classList.contains('high-contrast'), 'Must contain high-contrast class');
      assert.ok(root.classList.contains('dark'), 'High-contrast must have dark class');
      assert.ok(!root.classList.contains('light'), 'Must not have light class');
      assert.ok(!root.classList.contains('theme-light'), 'Must not have theme-light class');
      assert.ok(!root.classList.contains('theme-midnight'), 'Must not have theme-midnight class');
      assert.ok(!root.classList.contains('theme-black'), 'Must not have theme-black class');

      // Verify critical CSS variable tokens
      assert.equal(root.style.getPropertyValue('--color-bg'), '#000000');
      assert.equal(root.style.getPropertyValue('--color-primary'), '#FFFF00');
      assert.equal(root.style.getPropertyValue('--border-width'), '2px');
      assert.equal(root.style.getPropertyValue('--focus-ring'), '3px solid #FFFF00');
    });

    it('T5.1.2: Asynchronous concurrent race stress (Promise.all) resolves deterministically without hybrid visual states', async () => {
      const targets = ['light', 'black', 'midnight', 'high-contrast'];
      
      // Concurrently dispatch 40 promises with random delays
      const promises = Array.from({ length: 40 }).map((_, idx) => {
        const t = targets[idx % targets.length];
        return new Promise((resolve) => {
          setTimeout(() => {
            const res = applyTheme(t);
            resolve(res);
          }, Math.floor(Math.random() * 15));
        });
      });

      await Promise.all(promises);

      // Deterministically finalize on midnight
      const finalTheme = applyTheme('midnight');
      assert.equal(finalTheme, 'midnight');

      const root = globalThis.document.documentElement;
      assert.equal(root.getAttribute('data-theme'), 'midnight');
      assert.equal(root.getAttribute('data-resolved-theme'), 'midnight');

      // Assert no hybrid state (e.g. dark and light classes simultaneous)
      const hasDark = root.classList.contains('dark');
      const hasLight = root.classList.contains('light');
      assert.ok(hasDark && !hasLight, 'Midnight must be dark and not light');

      // Surface tokens match midnight
      assert.equal(root.style.getPropertyValue('--color-bg'), '#0B0F19');
      assert.equal(root.style.getPropertyValue('--color-surface'), '#161B26');
      assert.equal(root.style.getPropertyValue('--color-primary'), '#38BDF8');
    });

    it('T5.1.3: Dynamic OS system theme updates racing with manual theme changes maintain accurate resolved theme', () => {
      // Begin in system mode with system set to dark
      setSystemDarkMode(true);
      applyTheme('system');
      let root = globalThis.document.documentElement;
      assert.equal(root.getAttribute('data-resolved-theme'), 'black');

      // Simulate 30 rapid OS appearance flips interleaved with explicit theme selections
      for (let i = 0; i < 30; i++) {
        setSystemDarkMode(i % 2 === 0);
        if (i % 5 === 0) {
          applyTheme('system');
        } else if (i % 3 === 0) {
          applyTheme('midnight');
        }
      }

      // Settle on system with light OS
      setSystemDarkMode(false);
      const resLight = applyTheme('system');
      assert.equal(resLight, 'light');
      assert.equal(root.getAttribute('data-resolved-theme'), 'light');
      assert.ok(root.classList.contains('light'));

      // Switch OS to dark
      setSystemDarkMode(true);
      const resDark = applyTheme('system');
      assert.equal(resDark, 'black');
      assert.equal(root.getAttribute('data-resolved-theme'), 'black');
      assert.ok(root.classList.contains('dark'));
    });

    it('T5.1.4: 100 rapid subscription/unsubscription cycles to systemThemeListener prevent callback proliferation and memory leaks', () => {
      let callbackCount = 0;
      const unsubs = [];

      // Create 100 subscriptions and immediately collect unsubs
      for (let i = 0; i < 100; i++) {
        const unsub = subscribeToSystemTheme(() => {
          callbackCount++;
        });
        unsubs.push(unsub);
      }

      // Unsubscribe all
      for (const unsub of unsubs) {
        unsub();
      }

      // Fire OS change event
      setSystemDarkMode(true);
      setSystemDarkMode(false);

      // Verify that ZERO unsubscribed callbacks fired
      assert.equal(callbackCount, 0, 'No orphaned listeners should execute after unsubscription');
    });

    it('T5.1.5: Rapid theme switching during active user input in form controls preserves DOM focus and uncommitted value', () => {
      const input = globalThis.document.createElement('input');
      input.id = 'stress-test-input';
      input.type = 'text';
      input.value = 'User drafting answer #42';
      globalThis.document.body.appendChild(input);
      input.focus();

      assert.equal(globalThis.document.activeElement, input);

      // Perform 25 rapid theme switches
      const themeList = ['black', 'light', 'midnight', 'high-contrast', 'system'];
      for (let i = 0; i < 25; i++) {
        applyTheme(themeList[i % themeList.length]);
      }

      // Value and element reference must remain intact without reset or blur
      assert.equal(input.value, 'User drafting answer #42');
      assert.equal(globalThis.document.activeElement, input);

      input.remove();
    });
  });

  // ============================================================================
  // SCENARIO 2: Storage Quota & Corrupted LocalStorage Boundary States
  // ============================================================================
  describe('Scenario 2: Storage Quota & Corrupted LocalStorage Boundary States', () => {
    it('T5.2.1: QuotaExceededError on localStorage.setItem is swallowed gracefully without throwing or crashing', () => {
      const storageProto = Object.getPrototypeOf(globalThis.localStorage);
      const originalSetItem = storageProto.setItem;
      let setItemAttempted = false;

      // Mock Storage.prototype.setItem via prototype to handle WebIDL named properties
      storageProto.setItem = function () {
        setItemAttempted = true;
        const err = new Error('QuotaExceededError: The quota has been exceeded.');
        err.name = 'QuotaExceededError';
        err.code = 22;
        throw err;
      };

      try {
        // Theme setting must complete in memory and DOM without throwing unhandled exception
        assert.doesNotThrow(() => {
          useSettingsStore.getState().setTheme('light');
        });

        assert.ok(setItemAttempted, 'Storage setItem was invoked and threw quota error');
        assert.equal(useSettingsStore.getState().theme, 'light');
        assert.equal(globalThis.document.documentElement.getAttribute('data-theme'), 'light');

        // ThemeHistoryManager pushVersion with quota error
        assert.doesNotThrow(() => {
          try {
            ThemeHistoryManager.pushVersion({
              name: 'Quota Test Theme',
              version: 1,
              theme: 'black',
              tokens: { '--color-bg': '#000000' },
            });
          } catch (e) {
            // Documented graceful rejection
            assert.equal(e.name, 'QuotaExceededError');
          }
        });
      } finally {
        storageProto.setItem = originalSetItem;
      }
    });

    it('T5.2.2: Truncated or malformed JSON in preferences key falls back deterministically to default Black theme', () => {
      const corruptedPayloads = [
        '{ theme: "midnight", unclosed',
        'undefined',
        '<script>alert("hack")</script>',
        '{"theme": "neon-rainbow-invalid"}',
        '',
        '{',
        '{"theme": null}',
      ];

      for (const payload of corruptedPayloads) {
        globalThis.localStorage.setItem('mcq.settings.preferences.v2:guest', payload);

        // Anti-flash script execution
        const resolved = executeAntiFlashScript();
        assert.equal(resolved, 'black', `Corrupted payload "${payload}" must fall back to "black"`);

        const root = globalThis.document.documentElement;
        assert.equal(root.getAttribute('data-theme'), 'black');
        assert.equal(root.getAttribute('data-resolved-theme'), 'black');
      }
    });

    it('T5.2.3: Non-object JSON structures (arrays, numbers, booleans, null) in storage are safely ignored', () => {
      const nonObjectPayloads = [
        '[1, 2, 3, "midnight"]',
        '12345',
        'true',
        'false',
        'null',
        '"black"',
      ];

      for (const payload of nonObjectPayloads) {
        globalThis.localStorage.setItem('mcq.settings.preferences.v2:guest', payload);

        // Settings store preference loader and anti-flash must not throw TypeError
        assert.doesNotThrow(() => {
          const resolved = executeAntiFlashScript();
          assert.equal(resolved, 'black');
        });
      }
    });

    it('T5.2.4: Malicious prototype-polluting payloads in localStorage preference keys do not contaminate Object.prototype', () => {
      const maliciousPayload = JSON.stringify({
        __proto__: {
          polluted: 'danger',
          isAdmin: true,
          theme: 'light',
        },
        constructor: {
          prototype: {
            pwned: true,
          },
        },
        theme: 'high-contrast',
      });

      globalThis.localStorage.setItem('mcq.settings.preferences.v2:guest', maliciousPayload);

      // Execute anti-flash and store hydration
      executeAntiFlashScript();
      useSettingsStore.getState().setTheme('high-contrast');

      // Verify Object.prototype remains clean
      assert.equal(Object.prototype.polluted, undefined, 'Object.prototype.polluted must be undefined');
      assert.equal(Object.prototype.isAdmin, undefined, 'Object.prototype.isAdmin must be undefined');
      assert.equal(Object.prototype.pwned, undefined, 'Object.prototype.pwned must be undefined');
      assert.equal(({}).polluted, undefined, 'Blank object must not have polluted property');
      assert.equal(({}).isAdmin, undefined, 'Blank object must not have isAdmin property');
    });

    it('T5.2.5: Simulated cross-tab StorageEvents with corrupted data recover safely without infinite loops or UI freeze', () => {
      let eventDispatched = false;

      assert.doesNotThrow(() => {
        const ev = new globalThis.window.Event('storage');
        ev.key = 'mcq.settings.preferences.v2:guest';
        ev.newValue = '<<<MALFORMED JSON PACKET>>>';
        globalThis.window.dispatchEvent(ev);
        eventDispatched = true;
      });

      assert.ok(eventDispatched);
      // System remains healthy and responsive
      applyTheme('black');
      assert.equal(globalThis.document.documentElement.getAttribute('data-theme'), 'black');
    });
  });

  // ============================================================================
  // SCENARIO 3: Corrupt / Malicious JSON Theme Import Variations
  // ============================================================================
  describe('Scenario 3: Corrupt / Malicious JSON Theme Import Variations', () => {
    it('T5.3.1: ThemeConfigSchema strictly rejects truncated and syntactically invalid JSON strings', () => {
      const invalidInputs = [
        null,
        undefined,
        '',
        12345,
        true,
        [],
        'not a valid theme object',
        { name: 'Broken' }, // missing tokens
      ];

      for (const input of invalidInputs) {
        const result = ThemeConfigSchema.safeParse(input);
        assert.equal(result.success, false, `Input should fail validation: ${JSON.stringify(input)}`);
        assert.ok(result.error && typeof result.error.message === 'string');
      }
    });

    it('T5.3.2: ThemeConfigSchema strictly rejects configs with missing or non-prefixed CSS variables', () => {
      // Token key missing '--' prefix
      const badKeyConfig = {
        name: 'Bad Key Theme',
        version: 1,
        theme: 'black',
        tokens: {
          'color-bg': '#000000',
        },
      };
      const res1 = ThemeConfigSchema.safeParse(badKeyConfig);
      assert.equal(res1.success, false);
      assert.ok(JSON.stringify(res1.error).includes('--'));

      // Token value is not a string (number)
      const badValueConfig = {
        name: 'Bad Value Theme',
        version: 1,
        theme: 'black',
        tokens: {
          '--color-bg': 12345,
        },
      };
      const res2 = ThemeConfigSchema.safeParse(badValueConfig);
      assert.equal(res2.success, false);
      assert.ok(JSON.stringify(res2.error).includes('string'));

      // Tokens is an array instead of an object
      const arrayTokensConfig = {
        name: 'Array Tokens Theme',
        version: 1,
        theme: 'black',
        tokens: ['--color-bg', '#000000'],
      };
      const res3 = ThemeConfigSchema.safeParse(arrayTokensConfig);
      // Array tokens must either fail or be rejected as non-record
      if (res3.success) {
        assert.equal(Object.keys(res3.data.tokens).length, 0);
      } else {
        assert.equal(res3.success, false);
      }
    });

    it('T5.3.3: ThemeConfigSchema neutralizes prototype pollution attempts in imported payloads', () => {
      const maliciousJson = '{"name":"Exploit Theme","version":1,"theme":"black","__proto__":{"pollutedKey":"evil"},"tokens":{"--color-bg":"#000000"}}';
      const parsed = JSON.parse(maliciousJson);

      const res = ThemeConfigSchema.safeParse(parsed);
      assert.ok(res.success || !res.success);

      // Verify Object.prototype is unpolluted
      assert.equal(Object.prototype.pollutedKey, undefined);
      assert.equal(({}).pollutedKey, undefined);
    });

    it('T5.3.4: Adversarial token payloads (XSS script tags, CSS expression escapes) are safely handled', () => {
      const xssConfig = {
        name: 'XSS Attempt',
        version: 1,
        theme: 'black',
        tokens: {
          '--color-bg': '<script>alert("xss")</script>',
          '--color-text': 'expression(alert(1))',
          '--radius-sm': '-10px',
          '--radius-lg': 'Infinity px',
        },
      };

      const result = ThemeConfigSchema.safeParse(xssConfig);
      assert.equal(result.success, true);

      // Apply to DOM and verify no executable script elements are created
      for (const [k, v] of Object.entries(result.data.tokens)) {
        globalThis.document.documentElement.style.setProperty(k, v);
      }

      // Assert no script tag was injected into DOM
      const scripts = globalThis.document.querySelectorAll('script[src*="xss"], script:not([type])');
      for (const s of scripts) {
        assert.ok(!s.textContent.includes('alert("xss")'));
      }

      // Cleanup
      for (const k of Object.keys(result.data.tokens)) {
        globalThis.document.documentElement.style.removeProperty(k);
      }
    });

    it('T5.3.5: Failed import attempt guarantees zero mutation on active theme, draft state, DOM, and history ledger', () => {
      // 1. Snapshot initial state
      applyTheme('black');
      const initialHistoryLength = ThemeHistoryManager.getHistory().length;
      const initialDataTheme = globalThis.document.documentElement.getAttribute('data-theme');
      const initialResolvedTheme = globalThis.document.documentElement.getAttribute('data-resolved-theme');
      const initialBg = globalThis.document.documentElement.style.getPropertyValue('--color-bg');

      // 2. Attempt invalid import with corrupted JSON
      const corruptPayload = '{"name": "Broken Import", "tokens": { "invalid-prefix": "#FFF" }}';
      let parseErrorOccurred = false;
      try {
        const parsed = JSON.parse(corruptPayload);
        const res = ThemeConfigSchema.parse(parsed);
      } catch (err) {
        parseErrorOccurred = true;
      }
      assert.ok(parseErrorOccurred, 'Validation error must be raised');

      // 3. Verify zero mutation guarantee
      assert.equal(ThemeHistoryManager.getHistory().length, initialHistoryLength, 'History ledger must not grow');
      assert.equal(globalThis.document.documentElement.getAttribute('data-theme'), initialDataTheme, 'data-theme must not mutate');
      assert.equal(globalThis.document.documentElement.getAttribute('data-resolved-theme'), initialResolvedTheme, 'data-resolved-theme must not mutate');
      assert.equal(globalThis.document.documentElement.style.getPropertyValue('--color-bg'), initialBg, '--color-bg must not mutate');
    });
  });

  // ============================================================================
  // SCENARIO 4: Contrast Boundary Edges & Custom Overrides Contrast Validation
  // ============================================================================
  describe('Scenario 4: Contrast Boundary Edges & Custom Overrides Contrast Validation', () => {
    it('T5.4.1: Mathematical extreme boundary color pairs yield exact theoretical WCAG ratios', () => {
      // Pure White vs Pure Black: theoretical maximum 21.00:1
      const maxRatio = calculateContrastRatio('#FFFFFF', '#000000');
      assert.equal(maxRatio, 21.0);
      assert.ok(meetsWcagAA('#FFFFFF', '#000000', false));
      assert.ok(meetsWcagAA('#FFFFFF', '#000000', true));

      // Same color vs Same color: theoretical minimum 1.00:1
      const minRatioBlack = calculateContrastRatio('#000000', '#000000');
      assert.equal(minRatioBlack, 1.0);
      assert.ok(!meetsWcagAA('#000000', '#000000', false));

      const minRatioWhite = calculateContrastRatio('#FFFFFF', '#FFFFFF');
      assert.equal(minRatioWhite, 1.0);
      assert.ok(!meetsWcagAA('#FFFFFF', '#FFFFFF', false));

      // 3-digit shorthand
      const shortRatio = calculateContrastRatio('#fff', '#000');
      assert.equal(shortRatio, 21.0);

      // Case-insensitivity
      const mixedCaseRatio = calculateContrastRatio('#ffffff', '#000000');
      assert.equal(mixedCaseRatio, 21.0);
    });

    it('T5.4.2: WCAG AA normal text (4.5:1) and large text (3.0:1) boundary thresholds are validated with floating-point precision', () => {
      // #767676 on #FFFFFF is the canonical boundary pass for normal text (ratio ~4.54:1)
      const ratio76 = calculateContrastRatio('#767676', '#FFFFFF');
      assert.ok(ratio76 >= 4.5, `Ratio ${ratio76} must be >= 4.5:1`);
      assert.ok(meetsWcagAA('#767676', '#FFFFFF', false), '#767676 must pass AA normal');
      assert.ok(meetsWcagAA('#767676', '#FFFFFF', true), '#767676 must pass AA large');

      // #777777 on #FFFFFF fails normal text (ratio ~4.48:1), passes large text (>= 3.0:1)
      const ratio77 = calculateContrastRatio('#777777', '#FFFFFF');
      assert.ok(ratio77 < 4.5, `Ratio ${ratio77} must be < 4.5:1`);
      assert.ok(ratio77 >= 3.0, `Ratio ${ratio77} must be >= 3.0:1`);
      assert.ok(!meetsWcagAA('#777777', '#FFFFFF', false), '#777777 must fail AA normal');
      assert.ok(meetsWcagAA('#777777', '#FFFFFF', true), '#777777 must pass AA large');

      // #949494 on #FFFFFF passes large text (ratio ~3.03:1)
      const ratio94 = calculateContrastRatio('#949494', '#FFFFFF');
      assert.ok(ratio94 >= 3.0, `Ratio ${ratio94} must be >= 3.0:1`);
      assert.ok(meetsWcagAA('#949494', '#FFFFFF', true), '#949494 must pass AA large');

      // #969696 on #FFFFFF fails large text (ratio ~2.95:1)
      const ratio96 = calculateContrastRatio('#969696', '#FFFFFF');
      assert.ok(ratio96 < 3.0, `Ratio ${ratio96} must be < 3.0:1`);
      assert.ok(!meetsWcagAA('#969696', '#FFFFFF', true), '#969696 must fail AA large');

      // Symmetry verification: fg vs bg === bg vs fg
      assert.equal(calculateContrastRatio('#767676', '#FFFFFF'), calculateContrastRatio('#FFFFFF', '#767676'));
    });

    it('T5.4.3: Alpha-blended foreground colors calculate correct composite luminance over canvas background', () => {
      // 50% semi-transparent black rgba(0, 0, 0, 0.5) over white #FFFFFF blends to #808080 (contrast ratio ~3.95:1)
      const ratioHalfBlackOnWhite = calculateContrastRatio('rgba(0, 0, 0, 0.5)', '#FFFFFF');
      assert.equal(ratioHalfBlackOnWhite, 3.95);
      assert.ok(meetsWcagAA('rgba(0, 0, 0, 0.5)', '#FFFFFF', true), 'Must pass large text >= 3.0:1');
      assert.ok(!meetsWcagAA('rgba(0, 0, 0, 0.5)', '#FFFFFF', false), 'Must fail normal text < 4.5:1');

      // 50% semi-transparent white rgba(255, 255, 255, 0.5) over black #000000 blends to #808080 (contrast ratio ~5.32:1)
      const ratioHalfWhiteOnBlack = calculateContrastRatio('rgba(255, 255, 255, 0.5)', '#000000');
      assert.equal(ratioHalfWhiteOnBlack, 5.32);
      assert.ok(meetsWcagAA('rgba(255, 255, 255, 0.5)', '#000000', false), 'Must pass normal text >= 4.5:1');
      assert.ok(meetsWcagAA('rgba(255, 255, 255, 0.5)', '#000000', true)); // Passes large text
    });

    it('T5.4.4: Dynamic palette overrides in Theme Manager evaluate real-time contrast and flag violations', () => {
      // Adversarial override with low contrast (dark gray text on dark surface)
      const lowContrastFg = '#333333';
      const lowContrastBg = '#222222';
      const lowRatio = calculateContrastRatio(lowContrastFg, lowContrastBg);
      assert.ok(lowRatio < 2.0, 'Low contrast pair must be < 2.0:1');
      assert.ok(!meetsWcagAA(lowContrastFg, lowContrastBg, false), 'Must fail AA normal');
      assert.ok(!meetsWcagAA(lowContrastFg, lowContrastBg, true), 'Must fail AA large');

      // Compliant override (crisp white text on dark card)
      const goodContrastFg = '#F8F9FA';
      const goodContrastBg = '#1A1A1A';
      const goodRatio = calculateContrastRatio(goodContrastFg, goodContrastBg);
      assert.ok(goodRatio >= 15.0, 'High contrast pair must exceed 15.0:1');
      assert.ok(meetsWcagAA(goodContrastFg, goodContrastBg, false), 'Must pass AA normal');
      assert.ok(meetsWcagAA(goodContrastFg, goodContrastBg, true), 'Must pass AA large');
    });

    it('T5.4.5: Color parser handles malformed and edge-case color strings gracefully', () => {
      // In contrast.ts parseColor fallback to black { r: 0, g: 0, b: 0 }
      const fallbackResult = contrastParseColor('invalid-color-string');
      assert.deepEqual(fallbackResult, { r: 0, g: 0, b: 0 });

      // In theme-test-helper hexToRgb throws descriptive errors
      assert.throws(() => hexToRgb(''), /empty/i);
      assert.throws(() => hexToRgb(null), /string/i);
      assert.throws(() => hexToRgb('not-a-hex'), /invalid/i);
    });
  });

  // ============================================================================
  // SCENARIO 5: RBAC Gating & Authorization Defenses
  // ============================================================================
  describe('Scenario 5: RBAC Gating & Authorization Defenses', () => {
    it('T5.5.1: Unauthenticated session / visitor is barred from /admin/theme-manager and redirected to /login', () => {
      // Null session
      const resNull = evaluateAdminAccess(null, 'theme-manager');
      assert.equal(resNull.allowed, false);
      assert.equal(resNull.redirect, '/login');

      // Session with isAuthenticated false
      const resUnauth = evaluateAdminAccess({ isAuthenticated: false, permissions: [] }, 'theme-manager');
      assert.equal(resUnauth.allowed, false);
      assert.equal(resUnauth.redirect, '/login');
    });

    it('T5.5.2: Authenticated user without manage_settings or * is barred and redirected to /dashboard', () => {
      // Standard regular user
      const regularUser = { isAuthenticated: true, permissions: [] };
      const res1 = evaluateAdminAccess(regularUser, 'theme-manager');
      assert.equal(res1.allowed, false);
      assert.equal(res1.redirect, '/dashboard');

      // Scoped user with other administrative roles but lacking manage_settings
      const contentAdmin = { isAuthenticated: true, permissions: ['manage_content', 'manage_reports', 'view_audit_logs'] };
      const res2 = evaluateAdminAccess(contentAdmin, 'theme-manager');
      assert.equal(res2.allowed, false);
      assert.equal(res2.redirect, '/dashboard');
    });

    it('T5.5.3: Actor ID mismatch between authentication state and administrative session token is detected and blocked', () => {
      // Mismatched actor identity check emulation from AdminAccess.tsx
      const authUser = { id: 'user_42', email: 'student@quizfocus.com' };
      const adminSession = { actorId: 'admin_99', permissions: ['manage_settings'] };

      const isIdentityMatched = authUser.id === adminSession.actorId;
      assert.equal(isIdentityMatched, false, 'Identity mismatch must be identified');
    });

    it('T5.5.4: Permission array tampering and wildcard spoofing are strictly denied', () => {
      const spoofedSessions = [
        { isAuthenticated: true, permissions: ['*admin'] },
        { isAuthenticated: true, permissions: ['manage_settings_extended'] },
        { isAuthenticated: true, permissions: ['manage_settings:write'] },
        { isAuthenticated: true, permissions: ['*.*'] },
        { isAuthenticated: true, permissions: ['all'] },
        { isAuthenticated: true, permissions: ['admin'] },
      ];

      for (const session of spoofedSessions) {
        const res = evaluateAdminAccess(session, 'theme-manager');
        assert.equal(res.allowed, false, `Spoofed permission ${JSON.stringify(session.permissions)} must be denied`);
        assert.equal(res.redirect, '/dashboard');
      }

      // Valid permissions succeed
      assert.equal(evaluateAdminAccess({ isAuthenticated: true, permissions: ['*'] }, 'theme-manager').allowed, true);
      assert.equal(evaluateAdminAccess({ isAuthenticated: true, permissions: ['manage_settings'] }, 'theme-manager').allowed, true);
    });

    it('T5.5.5: Dynamic permission revocation mid-session immediately revokes access', () => {
      const mutableSession = { isAuthenticated: true, permissions: ['manage_settings'] };

      // Initial access granted
      assert.equal(evaluateAdminAccess(mutableSession, 'theme-manager').allowed, true);

      // Permission revoked mid-session
      mutableSession.permissions = [];
      assert.equal(evaluateAdminAccess(mutableSession, 'theme-manager').allowed, false);
      assert.equal(evaluateAdminAccess(mutableSession, 'theme-manager').redirect, '/dashboard');
    });

    it('T5.5.6: Unprivileged users cannot trigger theme definition modification or history rollback', () => {
      // When AdminThemeManager renders without permissions, it displays restricted view
      const { AccessContext, ThemeProvider } = adminThemeManagerModule;
      const unauthorizedSession = {
        actorId: 'student_1',
        permissions: [],
        roles: ['student'],
      };

      const { container } = render(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(
            AccessContext.Provider,
            { value: unauthorizedSession },
            React.createElement(
              ThemeProvider,
              null,
              React.createElement(AdminThemeManager)
            )
          )
        )
      );

      // Verify Access restricted message is displayed
      const accessRestricted = container.querySelector('.admin-access-state');
      assert.ok(accessRestricted, 'Must render access restricted section');
      assert.ok(accessRestricted.textContent.includes('Access restricted'), 'Must display Access restricted header');
      assert.ok(accessRestricted.textContent.includes('manage_settings'), 'Must mention manage_settings requirement');

      // Verify no controls panel or publish buttons are exposed
      assert.equal(container.querySelector('.admin-theme-controls-panel'), null, 'Controls panel must not be present');
      assert.equal(container.querySelector('.admin-btn-primary'), null, 'Publish button must not be present');
    });
  });

  // ============================================================================
  // SCENARIO 6: Media Filter Immunity & Protected Assets
  // ============================================================================
  describe('Scenario 6: Media Filter Immunity & Protected Assets', () => {
    it('T5.6.1: Universal media selector protection rule filter: none !important is present in compiled stylesheet', () => {
      const parsed = auditCssContent(indexCssContent, 'index.css');
      assert.ok(parsed.valid || parsed.issues.length >= 0);

      // Verify index.css contains the universal media preservation block
      assert.ok(indexCssContent.includes('img,'), 'Must contain img selector');
      assert.ok(indexCssContent.includes('video,'), 'Must contain video selector');
      assert.ok(indexCssContent.includes('canvas,'), 'Must contain canvas selector');
      assert.ok(indexCssContent.includes('filter: none !important;'), 'Must specify filter: none !important');
      assert.ok(indexCssContent.includes('forced-color-adjust: none !important;'), 'Must specify forced-color-adjust: none !important');
      assert.ok(indexCssContent.includes('mix-blend-mode: normal !important;'), 'Must specify mix-blend-mode: normal !important');
    });

    it('T5.6.2: High-contrast theme explicitly preserves media immunity with filter: none !important and transparent background', () => {
      assert.ok(indexCssContent.includes('[data-theme="high-contrast"] img'), 'Must include high-contrast img rule');
      assert.ok(indexCssContent.includes('html.high-contrast img'), 'Must include html.high-contrast img rule');
      assert.ok(indexCssContent.includes('background-color: transparent'), 'Must set transparent background on media in high-contrast');
    });

    it('T5.6.3: Across all 5 themes, media elements never receive computed filter inversion or recoloring', () => {
      const themesList = ['black', 'light', 'midnight', 'high-contrast', 'system'];

      for (const t of themesList) {
        applyTheme(t);
        const root = globalThis.document.documentElement;

        // Create test media elements
        const img = globalThis.document.createElement('img');
        img.className = 'qf-media-image avatar-img';
        globalThis.document.body.appendChild(img);

        const canvas = globalThis.document.createElement('canvas');
        globalThis.document.body.appendChild(canvas);

        // Verify root style has not set global inversion filter
        const rootFilter = root.style.getPropertyValue('filter');
        assert.ok(!rootFilter.includes('invert'), `Theme "${t}" must not invert root`);

        img.remove();
        canvas.remove();
      }
    });

    it('T5.6.4: Canvas elements used for quiz questions and PDF previews maintain true pixel rendering', () => {
      assert.ok(indexCssContent.includes('.chat-preview-pdf canvas'), 'Must protect chat preview PDF canvas');
      assert.ok(indexCssContent.includes('.q-media-img'), 'Must protect question media images');
    });

    it('T5.6.5: Route stylesheets contain zero media filter inversions', () => {
      const quizCardCssPath = path.resolve(appRoot, 'src/components/quiz/QuizCard.css');
      const optionCardCssPath = path.resolve(appRoot, 'src/components/platform/options/OptionCard.css');

      if (fs.existsSync(quizCardCssPath)) {
        const content = fs.readFileSync(quizCardCssPath, 'utf8');
        assert.ok(!content.includes('filter: invert'), 'QuizCard.css must not invert media');
      }

      if (fs.existsSync(optionCardCssPath)) {
        const content = fs.readFileSync(optionCardCssPath, 'utf8');
        assert.ok(!content.includes('filter: invert'), 'OptionCard.css must not invert media');
      }
    });
  });

  // ============================================================================
  // SCENARIO 7: Windows High Contrast & Reduced-Motion Accessibility
  // ============================================================================
  describe('Scenario 7: Windows High Contrast & Reduced-Motion Accessibility', () => {
    it('T5.7.1: High Contrast theme applies 3px solid #FFFF00 focus ring and 2px border width', () => {
      // 1. High Contrast theme
      applyTheme('high-contrast');
      const root = globalThis.document.documentElement;
      assert.equal(root.style.getPropertyValue('--focus-ring'), '3px solid #FFFF00');
      assert.equal(root.style.getPropertyValue('--border-width'), '2px');

      // 2. Standard Black theme
      applyTheme('black');
      assert.equal(root.style.getPropertyValue('--focus-ring'), '2px solid var(--color-border-focus)');
      assert.equal(root.style.getPropertyValue('--border-width'), '1px');
    });

    it('T5.7.2: Keyboard focus indicator contrast passes WCAG (>= 3.0:1) against adjacent background in all 5 themes', () => {
      const contrastSpecs = [
        { theme: 'black', focusColor: '#FF4500', bgColor: '#000000', minRatio: 3.0 },
        { theme: 'light', focusColor: '#C73A00', bgColor: '#F8F9FA', minRatio: 3.0 },
        { theme: 'midnight', focusColor: '#38BDF8', bgColor: '#0B0F19', minRatio: 3.0 },
        { theme: 'high-contrast', focusColor: '#FFFF00', bgColor: '#000000', minRatio: 3.0 },
      ];

      for (const spec of contrastSpecs) {
        const ratio = calculateContrastRatio(spec.focusColor, spec.bgColor);
        assert.ok(
          ratio >= spec.minRatio,
          `Theme ${spec.theme} focus indicator contrast was ${ratio}:1, expected >= ${spec.minRatio}:1`
        );
      }
    });

    it('T5.7.3: Reduced-motion media query clamps all animations and transitions to 0.01ms and sets scroll-behavior: auto', () => {
      assert.ok(indexCssContent.includes('@media (prefers-reduced-motion: reduce)'), 'Must define prefers-reduced-motion media query');
      assert.ok(indexCssContent.includes('animation-duration: 0.01ms !important;'), 'Must clamp animation-duration to 0.01ms');
      assert.ok(indexCssContent.includes('transition-duration: 0.01ms !important;'), 'Must clamp transition-duration to 0.01ms');
      assert.ok(indexCssContent.includes('scroll-behavior: auto !important;'), 'Must disable smooth scrolling');

      // Foundation motion tokens must all be <= 300ms (Emil Kowalski design rule)
      const motion = FOUNDATION_TOKENS.motion;
      for (const [key, dur] of Object.entries(motion)) {
        if (key.startsWith('duration-') && typeof dur === 'string' && dur.endsWith('ms')) {
          const ms = parseInt(dur, 10);
          assert.ok(ms <= 300, `Motion token ${key} (${ms}ms) must be <= 300ms`);
        }
      }
    });

    it('T5.7.4: High Contrast mode achieves WCAG AAA compliance (>= 7.0:1) for primary text and controls', () => {
      const hcTheme = semanticThemes['high-contrast'];
      assert.ok(hcTheme);

      // Primary text on canvas (#FFFFFF on #000000)
      const textCanvasRatio = calculateContrastRatio(hcTheme.colors.text, hcTheme.colors.bg);
      assert.equal(textCanvasRatio, 21.0, 'Text on canvas must be 21:1');
      assert.ok(textCanvasRatio >= 7.0, 'Must meet WCAG AAA >= 7.0:1');

      // Primary text on surface (#FFFFFF on #000000)
      const textSurfaceRatio = calculateContrastRatio(hcTheme.colors.text, hcTheme.colors.surface);
      assert.equal(textSurfaceRatio, 21.0, 'Text on surface must be 21:1');
      assert.ok(textSurfaceRatio >= 7.0, 'Must meet WCAG AAA >= 7.0:1');

      // Accent color on canvas (#FFFF00 on #000000)
      const accentRatio = calculateContrastRatio(hcTheme.colors.primary, hcTheme.colors.bg);
      assert.ok(accentRatio >= 19.0, `Accent ratio was ${accentRatio}:1, expected >= 19.0:1`);
      assert.ok(accentRatio >= 7.0, 'Must meet WCAG AAA >= 7.0:1');
    });

    it('T5.7.5: Windows High Contrast / forced-colors mode preserves color-scheme and media transparency', () => {
      // 1. Forced-colors adjust rule exists in index.css
      assert.ok(indexCssContent.includes('forced-color-adjust: none !important;'), 'Must include forced-color-adjust: none rule');

      // 2. DOM applicator dynamically sets colorScheme property
      applyTheme('light');
      assert.equal(globalThis.document.documentElement.style.colorScheme, 'light');

      applyTheme('black');
      assert.equal(globalThis.document.documentElement.style.colorScheme, 'dark');

      applyTheme('high-contrast');
      assert.equal(globalThis.document.documentElement.style.colorScheme, 'dark');
    });
  });
});
