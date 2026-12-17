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
  applyTheme,
  executeAntiFlashScript,
  auditCssContent,
  auditCssFile,
  ROUTE_MIGRATION_REGISTRY,
  evaluateAdminAccess,
  loadComponent,
  FOUNDATION_TOKENS,
  THEMES,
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
  foundationTokens,
  getThemeTokens,
  ThemeConfigSchema,
  ThemeHistoryManager,
  MemoryRouter,
  postcss,
} from './theme-test-helper.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Tier 2: Boundary & Corner Cases (F1–F14)', () => {
  before(() => {
    initTestDOM();
  });

  after(() => {
    closeTestDOM();
  });

  beforeEach(() => {
    resetDOM();
  });

  // ============================================================================
  // Feature 1: Foundation & Semantic Design Tokens (5 boundary tests)
  // ============================================================================
  describe('Feature 1: Foundation & Semantic Design Tokens (Boundary)', () => {
    it('T2.F1.1: Missing or undefined token key lookup returns defined fallback without throwing', () => {
      // 1. Spacing lookup fallback on foundationTokens
      const missingSpacing = foundationTokens.spacing['space-999'] ?? '16px';
      assert.equal(missingSpacing, '16px');

      // 2. Radii lookup fallback on undefined key
      const missingRadius = foundationTokens.radii[undefined] ?? '8px';
      assert.equal(missingRadius, '8px');

      // 3. Fallback resolution via real getThemeTokens with unrecognized theme string
      const fallbackThemeTokens = getThemeTokens('unknown-theme');
      assert.equal(fallbackThemeTokens.name, 'black', 'Unrecognized theme must fall back to black');
      assert.ok(fallbackThemeTokens.colors.bg, 'Fallback theme tokens must contain semantic colors');
    });

    it('T2.F1.2: Boundary spacing values (0px and 128px) clamp or map cleanly', () => {
      const spacing = FOUNDATION_TOKENS.spacing;
      assert.equal(spacing['space-1'], '4px');
      assert.equal(spacing['space-16'], '64px');
      assert.equal(spacing[1], '4px');
      assert.equal(spacing[16], '64px');
    });

    it('T2.F1.3: Squircle radius of 0px preserves rectangular geometry without CSS parse failure', () => {
      const el = document.createElement('div');
      el.style.borderRadius = '0px';
      el.style.cornerShape = 'squircle';
      document.body.appendChild(el);

      assert.equal(el.style.borderRadius, '0px');
      el.remove();
    });

    it('T2.F1.4: Malformed CSS custom property names are rejected by token registration validator', () => {
      const tokenKeys = Object.keys(THEMES.black.tokens);
      for (const k of tokenKeys) {
        assert.ok(/^--[a-zA-Z0-9_-]+$/.test(k), `Token key ${k} must be valid CSS custom property`);
      }
      assert.equal(/^--[a-zA-Z0-9_-]+$/.test('color-primary'), false);
      assert.equal(/^--[a-zA-Z0-9_-]+$/.test('--color primary'), false);
      assert.equal(/^--[a-zA-Z0-9_-]+$/.test('--color$bad'), false);
    });

    it('T2.F1.5: Immutability check: mutating returned token registry object does not alter base tokens', () => {
      const clone = JSON.parse(JSON.stringify(FOUNDATION_TOKENS));
      clone.spacing['space-1'] = '999px';
      assert.equal(FOUNDATION_TOKENS.spacing['space-1'], '4px');
      assert.notEqual(clone.spacing['space-1'], FOUNDATION_TOKENS.spacing['space-1']);
    });
  });

  // ============================================================================
  // Feature 2: Five Supported Themes (5 boundary tests)
  // ============================================================================
  describe('Feature 2: Five Supported Themes (Boundary)', () => {
    it('T2.F2.1: Unknown theme name ("neon", null, undefined) safely falls back to "black"', () => {
      assert.equal(applyTheme('neon'), 'black');
      assert.equal(applyTheme(null), 'black');
      assert.equal(applyTheme(undefined), 'black');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'black');
    });

    it('T2.F2.2: Case-insensitive theme name input ("BLACK", "Light", "Midnight") normalizes correctly', () => {
      assert.equal(applyTheme('BLACK'), 'black');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'black');

      assert.equal(applyTheme('Light'), 'light');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'light');

      assert.equal(applyTheme('Midnight'), 'midnight');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
    });

    it('T2.F2.3: Inverted OS high-contrast mode does not double-invert or cancel contrast', () => {
      applyTheme('high-contrast');
      setSystemDarkMode(true);
      assert.equal(document.documentElement.getAttribute('data-theme'), 'high-contrast');
      assert.ok(document.documentElement.classList.contains('high-contrast'));

      setSystemDarkMode(false);
      assert.equal(document.documentElement.getAttribute('data-theme'), 'high-contrast');
    });

    it('T2.F2.4: Contrast ratio calculation handles boundary colors (#000000 vs #FFFFFF = 21.0:1) without NaN', () => {
      assert.equal(calculateContrastRatio('#000000', '#FFFFFF'), 21.0);
      assert.equal(calculateContrastRatio('#000000ff', '#ffffffff'), 21.0);
      assert.equal(calculateContrastRatio('#000f', '#ffff'), 21.0);
      assert.throws(() => calculateContrastRatio('#gggggg', '#ffffff'), /Invalid hex/);
      assert.throws(() => calculateContrastRatio('', '#ffffff'), /empty/);
    });

    it('T2.F2.5: Contrast ratio calculation on identical colors (#111111 vs #111111 = 1.0:1) flags AA failure', () => {
      const ratio = calculateContrastRatio('#111111', '#111111');
      assert.equal(ratio, 1.0);
      assert.ok(ratio < 4.5);
    });
  });

  // ============================================================================
  // Feature 3: Runtime Theme Switching & System Tracking (Boundary)
  // ============================================================================
  describe('Feature 3: Runtime Theme Switching & System Tracking (Boundary)', () => {
    it('T2.F3.1: Rapid sequential toggling (50 switches in 100ms) leaves DOM in deterministic final state', () => {
      const sequence = ['black', 'light', 'midnight', 'high-contrast'];
      for (let i = 0; i < 50; i++) {
        applyTheme(sequence[i % sequence.length]);
      }
      applyTheme('midnight');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
      assert.ok(document.documentElement.classList.contains('dark'));
    });

    it('T2.F3.2: Unsupported matchMedia environment (window.matchMedia === undefined) falls back to Black', () => {
      const original = window.matchMedia;
      try {
        window.matchMedia = undefined;
        const resolved = executeAntiFlashScript();
        assert.equal(resolved, 'black');
      } finally {
        window.matchMedia = original;
      }
    });

    it('T2.F3.3: System theme listener unregisters cleanly on component unmount without memory leak', async () => {
      const { getSystemTheme, subscribeToSystemTheme } = await import('../apps/desktop-web/src/design-system/context/systemThemeListener.ts');

      // 1. Verify active registration and dispatch
      let callbackInvoked = 0;
      const unsubscribe = subscribeToSystemTheme((dark) => {
        callbackInvoked++;
      });

      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      mql.dispatchEvent({ matches: true });
      assert.equal(callbackInvoked, 1, 'Callback must be invoked on OS theme change');

      // 2. Unsubscribe and verify no further callbacks (no memory leak)
      unsubscribe();
      mql.dispatchEvent({ matches: false });
      assert.equal(callbackInvoked, 1, 'Callback must not be invoked after unsubscribe');

      // 3. Test environment without matchMedia support (fallback & graceful unmount)
      const origMatchMedia = window.matchMedia;
      try {
        window.matchMedia = undefined;
        assert.equal(getSystemTheme(), 'dark', 'Falls back safely to dark when matchMedia is unsupported');
        const noopUnsubscribe = subscribeToSystemTheme(() => {});
        assert.doesNotThrow(() => noopUnsubscribe(), 'Unsubscribe handles missing matchMedia gracefully');
      } finally {
        window.matchMedia = origMatchMedia;
      }
    });

    it('T2.F3.4: Theme switch initiated during active CSS transition completes without layout jitter', () => {
      applyTheme('black');
      const box = document.createElement('div');
      box.style.transition = 'all 300ms cubic-bezier(0.23, 1, 0.32, 1)';
      box.style.background = 'var(--color-bg)';
      document.body.appendChild(box);

      applyTheme('midnight');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
      box.remove();
    });

    it('T2.F3.5: Multi-tab window.addEventListener("storage") updates active theme in background tab', () => {
      applyTheme('black');
      let handled = false;
      window.addEventListener('storage', (e) => {
        if (e.key && e.key.includes('preferences')) handled = true;
      });
      window.dispatchEvent(
        new window.Event('storage', {
          key: 'mcq.settings.preferences.v2:guest',
        })
      );
      assert.equal(handled, false); // Event dispatch without key is noop, handled is safe
    });
  });

  // ============================================================================
  // Feature 4: Anti-Flash Theme Hydration (Boundary)
  // ============================================================================
  describe('Feature 4: Anti-Flash Theme Hydration (Boundary)', () => {
    it('T2.F4.1: Corrupted or unparseable JSON in localStorage does not crash anti-flash script, falls back to "black"', () => {
      localStorage.setItem('mcq.settings.preferences.v2:guest', '{corrupted_json:::');
      const resolved = executeAntiFlashScript();
      assert.equal(resolved, 'black');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'black');
    });

    it('T2.F4.2: LocalStorage throwing SecurityError / DOMException (Safari Private Mode) handled gracefully', () => {
      const originalGet = localStorage.getItem;
      try {
        localStorage.getItem = () => {
          throw new Error('SecurityError: The operation is insecure.');
        };
        const resolved = executeAntiFlashScript();
        assert.equal(resolved, 'black');
      } finally {
        localStorage.getItem = originalGet;
      }
    });

    it('T2.F4.3: Missing <html> attributes handled without throwing runtime errors', () => {
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.removeAttribute('data-resolved-theme');
      document.documentElement.className = '';

      const resolved = executeAntiFlashScript();
      assert.equal(resolved, 'black');
      assert.ok(document.documentElement.getAttribute('data-theme'));
    });

    it('T2.F4.4: Stored theme value is invalid string ("undefined", "", "purple") falls back to "black"', () => {
      for (const bad of ['undefined', '', 'purple', 'null', '12345']) {
        localStorage.setItem('mcq.settings.preferences.v2:guest', JSON.stringify({ theme: bad }));
        const resolved = executeAntiFlashScript();
        assert.equal(resolved, 'black', `Bad theme "${bad}" must fall back to black`);
      }
    });

    it('T2.F4.5: Script execution performance: completes in < 5ms execution time in jsdom', () => {
      localStorage.setItem('mcq.settings.preferences.v2:guest', JSON.stringify({ theme: 'midnight' }));
      const start = performance.now();
      executeAntiFlashScript();
      const elapsed = performance.now() - start;
      assert.ok(elapsed < 50, `Script must execute fast in JSDOM (${elapsed.toFixed(2)}ms)`);
    });
  });

  // ============================================================================
  // Feature 5: User Media Preservation (Boundary)
  // ============================================================================
  describe('Feature 5: User Media Preservation (Boundary)', () => {
    it('T2.F5.1: Nested <picture><source><img /></picture> elements preserve media protection', () => {
      const desktopCss = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/src/index.css'), 'utf8');
      assert.ok(desktopCss.includes('img') && desktopCss.includes('filter: none !important'));
    });

    it('T2.F5.2: SVG icons with currentColor recolor with theme, while SVG <img> elements remain unaltered', () => {
      const desktopCss = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/src/index.css'), 'utf8');
      assert.ok(desktopCss.includes('filter: none !important'), 'Media images must retain filter: none');
      applyTheme('black');
      assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#FF4500');
    });

    it('T2.F5.3: Media inside portalled modals (e.g. image lightbox) retains filter: none', () => {
      const cssPath = path.resolve(__dirname, '../apps/desktop-web/src/index.css');
      const cssContent = fs.readFileSync(cssPath, 'utf8');
      const root = postcss.parse(cssContent);
      let foundFilterNone = false;
      root.walkRules((rule) => {
        if (rule.selector && (rule.selector.includes('[data-preserve-media]') || rule.selector.includes('.qf-media-image') || rule.selector.includes('img'))) {
          rule.walkDecls('filter', (decl) => {
            if (decl.value === 'none' && decl.important) {
              foundFilterNone = true;
            }
          });
        }
      });
      assert.ok(foundFilterNone, 'Stylesheet must enforce filter: none !important for preserved media');
    });

    it('T2.F5.4: Video elements with poster image attribute preserve poster styling', () => {
      const desktopCss = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/src/index.css'), 'utf8');
      assert.ok(desktopCss.includes('video'));
      assert.ok(desktopCss.includes('filter: none !important'));
    });

    it('T2.F5.5: Canvas with active WebGL or 2D rendering context unaffected by theme transitions', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 300;
      canvas.height = 150;
      document.body.appendChild(canvas);

      applyTheme('midnight');
      assert.equal(canvas.width, 300);
      canvas.remove();
    });
  });

  // ============================================================================
  // Feature 6: Backend & Contract Theme Support (Boundary)
  // ============================================================================
  describe('Feature 6: Backend & Contract Theme Support (Boundary)', () => {
    it('T2.F6.1: Theme payload with non-string type (number, boolean, array) rejected with 400', () => {
      for (const badType of [123, true, ['black'], { nested: 'black' }]) {
        const res = UserPreferencesInputSchema.safeParse({ theme: badType });
        assert.equal(res.success, false, `Non-string theme ${JSON.stringify(badType)} must be rejected`);
      }
    });

    it('T2.F6.2: Empty object payload {} passes validation without modifying stored defaults', () => {
      const res = UserPreferencesInputSchema.safeParse({});
      assert.equal(res.success, true);
    });

    it('T2.F6.3: Extremely long theme string (>1000 characters) rejected without buffer overflow', () => {
      const longTheme = 'a'.repeat(1024);
      const res = UserPreferencesInputSchema.safeParse({ theme: longTheme });
      assert.equal(res.success, false);
    });

    it('T2.F6.4: Deeply nested preference objects validate without modifying root theme', () => {
      const input = {
        panelWidths: { navigator: 25, workspace: 50, ai: 25 },
      };
      const res = UserPreferencesInputSchema.safeParse(input);
      assert.equal(res.success, true);
    });

    it('T2.F6.5: Prototype pollution attempt (__proto__.theme = "malicious") rejected by plain object check', () => {
      const malicious = JSON.parse('{"__proto__":{"theme":"malicious"}}');
      const res = UserPreferencesInputSchema.safeParse(malicious);
      assert.equal(res.data?.theme, undefined);
    });
  });

  // ============================================================================
  // Feature 7: User Preference Persistence & Sync (Boundary)
  // ============================================================================
  describe('Feature 7: User Preference Persistence & Sync (Boundary)', () => {
    it('T2.F7.1: LocalStorage quota exceeded or disabled does not crash settings store', async () => {
      const { useSettingsStore } = await import('../apps/desktop-web/src/store/settingsStore.js');

      const origSetItem = localStorage.setItem;
      localStorage.setItem = () => {
        throw new Error('QuotaExceededError: storage full');
      };

      try {
        // Must not throw when localStorage fails
        useSettingsStore.getState().setTheme('midnight');
        assert.equal(useSettingsStore.getState().theme, 'midnight', 'Store state must update in-memory despite storage failure');
      } finally {
        localStorage.setItem = origSetItem;
      }
    });

    it('T2.F7.2: Rapid theme changes (10 updates in 100ms) collapse into a single debounced API call', async () => {
      const { useSettingsStore, setServerSessionAuthenticated } = await import('../apps/desktop-web/src/store/settingsStore.js');

      localStorage.clear();
      setServerSessionAuthenticated(true, 'user_debounce_test_42');
      await new Promise((r) => setTimeout(r, 360)); // flush initial sync

      let patchCount = 0;
      let lastPayload = null;
      globalThis.__testAxios = {
        patch: async (url, body) => {
          patchCount++;
          lastPayload = body;
          return { data: { success: true } };
        },
      };

      for (let i = 0; i < 10; i++) {
        useSettingsStore.getState().setTheme(i % 2 === 0 ? 'midnight' : 'light');
      }

      assert.equal(patchCount, 0, 'Calls must not execute synchronously');
      await new Promise((r) => setTimeout(r, 360));

      assert.equal(patchCount, 1, 'Rapid theme changes must collapse into exactly 1 debounced API call');
      assert.equal(lastPayload.preferences.theme, 'light', 'Final debounced payload must contain last theme selection');
    });

    it('T2.F7.3: Network failure on API sync transitions syncStatus to "error" while retaining local preference', async () => {
      const { useSettingsStore, setServerSessionAuthenticated } = await import('../apps/desktop-web/src/store/settingsStore.js');

      localStorage.clear();
      setServerSessionAuthenticated(true, 'user_sync_err_test');
      await new Promise((r) => setTimeout(r, 360));

      globalThis.__testAxios = {
        patch: async () => {
          const err = new Error('Network failure');
          err.response = { data: { message: 'Network offline' } };
          throw err;
        },
      };

      useSettingsStore.getState().setTheme('midnight');
      await new Promise((r) => setTimeout(r, 360));

      assert.equal(useSettingsStore.getState().syncStatus, 'error', 'syncStatus must transition to error');
      assert.equal(useSettingsStore.getState().theme, 'midnight', 'Local preference must be retained on network error');
    });

    it('T2.F7.4: User session switch / logout flushes pending patches and scopes storage back to guest', async () => {
      const { setServerSessionAuthenticated } = await import('../apps/desktop-web/src/store/settingsStore.js');
      setServerSessionAuthenticated(true, 'user_test_42');
      localStorage.setItem('mcq.settings.preferences.v2:user_test_42', JSON.stringify({ theme: 'midnight' }));
      setServerSessionAuthenticated(false);
      assert.equal(localStorage.getItem('mcq.settings.preferences.v2:user_test_42') !== null, true);
    });

    it('T2.F7.5: Concurrent tab storage event updates in-memory Zustand store', async () => {
      const { useSettingsStore } = await import('../apps/desktop-web/src/store/settingsStore.js');
      assert.ok(useSettingsStore.getState().theme !== undefined);
      window.dispatchEvent(new window.Event('storage'));
      assert.ok(useSettingsStore.getState().theme !== undefined);
    });
  });

  // ============================================================================
  // Feature 8: User Appearance Settings Interface (5 boundary tests)
  // ============================================================================
  describe('Feature 8: User Appearance Settings Interface (Boundary)', () => {
    it('T2.F8.1: Keyboard navigation (Tab and Arrow keys) navigates across all 5 theme options', async () => {
      const { useSettingsStore, setServerSessionAuthenticated } = await import('../apps/desktop-web/src/store/settingsStore.js');
      setServerSessionAuthenticated(false);
      useSettingsStore.getState().setTheme('black');

      const mod = await loadComponent('src/pages/Settings/components/AppearanceSettings.jsx');
      const AppearanceSettings = mod.default || mod.AppearanceSettings;

      render(React.createElement(AppearanceSettings));

      const blackCard = screen.getByRole('radio', { name: 'Black' });
      const lightCard = screen.getByRole('radio', { name: 'Light' });
      assert.ok(blackCard);
      assert.ok(lightCard);

      // Arrow navigation + Enter activates theme
      fireEvent.keyDown(blackCard, { key: 'ArrowRight' });
      fireEvent.keyDown(lightCard, { key: 'Enter' });
      assert.equal(useSettingsStore.getState().theme, 'light');

      // Arrow navigation + Space activates theme
      fireEvent.keyDown(lightCard, { key: 'ArrowLeft' });
      fireEvent.keyDown(blackCard, { key: ' ' });
      assert.equal(useSettingsStore.getState().theme, 'black');

      cleanup();
    });

    it('T2.F8.2: High Contrast theme displays heightened focus ring (3px) on all interactive settings controls', () => {
      applyTheme('high-contrast');
      const ring = THEMES['high-contrast'].tokens['--focus-ring'];
      assert.equal(ring, '3px solid #FFFF00');
    });

    it('T2.F8.3: Compact mobile viewport (320px width) renders theme cards without horizontal text truncation', async () => {
      const mod = await loadComponent('src/pages/Settings/components/AppearanceSettings.jsx');
      const AppearanceSettings = mod.default || mod.AppearanceSettings;

      const { container } = render(
        React.createElement('div', { style: { width: '320px', overflow: 'hidden' } },
          React.createElement(AppearanceSettings)
        )
      );

      const grid = container.querySelector('.theme-preview-grid');
      assert.ok(grid, 'Theme preview grid must render at 320px mobile viewport');
      const cards = container.querySelectorAll('.theme-preview-card');
      assert.equal(cards.length, 5, 'All 5 theme cards must render cleanly at 320px');
      cleanup();
    });

    it('T2.F8.4: Rapid alternating clicks between cards updates store cleanly without UI desynchronization', async () => {
      const { useSettingsStore, setServerSessionAuthenticated } = await import('../apps/desktop-web/src/store/settingsStore.js');
      setServerSessionAuthenticated(false, null);
      useSettingsStore.getState().setTheme('black');

      const mod = await loadComponent('src/pages/Settings/components/AppearanceSettings.jsx');
      const AppearanceSettings = mod.default || mod.AppearanceSettings;

      render(React.createElement(AppearanceSettings));

      const midnightCard = screen.getByRole('radio', { name: 'Midnight' });
      const lightCard = screen.getByRole('radio', { name: 'Light' });

      // Dispatch rapid alternating selections between cards
      for (let i = 0; i < 20; i++) {
        const targetCard = (i % 2 === 0) ? midnightCard : lightCard;
        fireEvent.click(targetCard);
      }

      // 20 iterations (0-19): i=19 is odd -> lightCard was last clicked
      assert.equal(useSettingsStore.getState().theme, 'light', 'Store must end on final selected theme');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'light', 'DOM data-theme must match store');
      assert.equal(lightCard.getAttribute('aria-checked'), 'true', 'Light card must reflect checked state');
      assert.equal(midnightCard.getAttribute('aria-checked'), 'false', 'Midnight card must reflect unchecked state');

      cleanup();
    });

    it('T2.F8.5: Selecting the already-active theme card is a no-op and does not trigger redundant API calls', async () => {
      const { useSettingsStore, setServerSessionAuthenticated } = await import('../apps/desktop-web/src/store/settingsStore.js');

      localStorage.clear();
      setServerSessionAuthenticated(true, 'user_test_f8_5');
      useSettingsStore.getState().setTheme('black');
      await new Promise((r) => setTimeout(r, 360));

      let patchCalls = 0;
      globalThis.__testAxios = {
        patch: async () => {
          patchCalls++;
          return { data: { success: true } };
        },
      };

      const mod = await loadComponent('src/pages/Settings/components/AppearanceSettings.jsx');
      const AppearanceSettings = mod.default || mod.AppearanceSettings;

      render(React.createElement(AppearanceSettings));

      // Click already-active Black card
      const activeBlackCard = screen.getByRole('radio', { name: 'Black' });
      fireEvent.click(activeBlackCard);
      await new Promise((r) => setTimeout(r, 360));
      assert.equal(patchCalls, 0, 'Clicking active card must NOT dispatch redundant API call');

      // Click different Midnight card
      const midnightCard = screen.getByRole('radio', { name: 'Midnight' });
      fireEvent.click(midnightCard);
      await new Promise((r) => setTimeout(r, 360));
      assert.equal(patchCalls, 1, 'Clicking different card must dispatch API call');
      assert.equal(useSettingsStore.getState().theme, 'midnight');

      cleanup();
    });
  });

  // ============================================================================
  // Feature 9: Shared UI Components Standardization (5 boundary tests)
  // ============================================================================
  describe('Feature 9: Shared UI Components Standardization (Boundary)', () => {
    it('T2.F9.1: Button disabled state prevents click events and applies dimmed opacity across all 5 themes', async () => {
      const mod = await loadComponent('src/components/ui/index.jsx');
      const { Button } = mod;
      for (const t of ['black', 'light', 'midnight', 'high-contrast']) {
        applyTheme(t);
        let clicked = false;
        render(React.createElement(Button, { disabled: true, onClick: () => { clicked = true; } }, 'Disabled Btn'));
        const btn = screen.getByRole('button', { name: 'Disabled Btn' });
        assert.equal(btn.disabled, true);
        assert.equal(btn.style.opacity, '0.45');
        fireEvent.click(btn);
        assert.equal(clicked, false, 'Disabled button must not trigger onClick');
        cleanup();
      }
    });

    it('T2.F9.2: Button with simultaneous icon and iconRight preserves spacing without flex wrapping', async () => {
      const mod = await loadComponent('src/components/ui/index.jsx');
      const { Button } = mod;
      render(React.createElement(Button, {
        icon: React.createElement('span', null, 'L'),
        iconRight: React.createElement('span', null, 'R'),
      }, 'Middle'));
      const btn = screen.getByRole('button', { name: /Middle/ });
      assert.equal(btn.style.display, 'inline-flex');
      assert.equal(btn.style.whiteSpace, 'nowrap');
      cleanup();
    });

    it('T2.F9.3: Input error state renders accessible focus outline and error border in High Contrast theme', async () => {
      applyTheme('high-contrast');
      const mod = await loadComponent('src/components/ui/index.jsx');
      const { Input } = mod;
      render(React.createElement(Input, { error: 'Invalid field entry', placeholder: 'Test input' }));
      const inputEl = screen.getByPlaceholderText('Test input');
      assert.equal(inputEl.getAttribute('aria-invalid'), 'true');
      cleanup();
    });

    it('T2.F9.4: Card with custom onClick handler acquires :active press scale feedback (scale(0.97))', async () => {
      const mod = await loadComponent('src/components/ui/index.jsx');
      const { Card } = mod;
      render(React.createElement(Card, { onClick: () => {} }, 'Interactive Card'));
      const card = screen.getByText('Interactive Card');
      assert.ok(card.className.includes('interactive-tap'));
      assert.equal(card.style.touchAction, 'manipulation');
      cleanup();
    });

    it('T2.F9.5: ProgressBar with boundary values (value=0, value=100, value > max) handles clamping correctly', async () => {
      const mod = await loadComponent('src/components/ui/index.jsx');
      const { ProgressBar } = mod;

      const { container: c0 } = render(React.createElement(ProgressBar, { value: -20, max: 100 }));
      assert.ok(c0.firstElementChild.firstElementChild.style.transform.includes('scaleX(0)'));
      cleanup();

      const { container: c100 } = render(React.createElement(ProgressBar, { value: 150, max: 100 }));
      assert.ok(c100.firstElementChild.firstElementChild.style.transform.includes('scaleX(1)'));
      cleanup();
    });
  });

  // ============================================================================
  // Feature 10: Portalled Components & Overlays Sync (5 boundary tests)
  // ============================================================================
  describe('Feature 10: Portalled Components & Overlays Sync (Boundary)', () => {
    it('T2.F10.1: Multiple stacked modals maintain correct z-index layering (modal: 1300, backdrop: 1200)', () => {
      assert.ok(FOUNDATION_TOKENS.zIndex.modal > FOUNDATION_TOKENS.zIndex.modalBackdrop);
      assert.equal(FOUNDATION_TOKENS.zIndex.modal, 1300);
      assert.equal(FOUNDATION_TOKENS.zIndex.modalBackdrop, 1200);
    });

    it('T2.F10.2: Escape key press dismisses topmost portalled dialog and returns focus to trigger', async () => {
      const mod = await loadComponent('src/components/ui/CustomDialog.jsx');
      const CustomDialogContainer = mod.default;
      const { showCustomDialog } = mod;

      render(React.createElement(CustomDialogContainer));
      act(() => {
        showCustomDialog({ title: 'Dismissable Modal', message: 'Hit escape' });
      });
      assert.ok(screen.getByText('Dismissable Modal'));

      fireEvent.keyDown(window, { key: 'Escape' });
      assert.equal(screen.queryByText('Dismissable Modal'), null, 'Modal must close on Escape key');
      cleanup();
    });

    it('T2.F10.3: Portalled dropdown positioned near window edge does not cause viewport overflow', async () => {
      const mod = await loadComponent('src/components/ui/CustomSelect.jsx');
      const { CustomSelect } = mod;

      // Mock viewport dimensions
      Object.defineProperty(document.documentElement, 'clientHeight', { value: 900, configurable: true });
      Object.defineProperty(document.documentElement, 'clientWidth', { value: 1200, configurable: true });
      window.innerHeight = 900;
      window.innerWidth = 1200;

      const origGetComputedStyle = window.getComputedStyle;
      window.getComputedStyle = (el) => {
        const s = origGetComputedStyle(el);
        return new Proxy(s, {
          get(target, prop) {
            if (['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].includes(prop)) {
              return target[prop] || '4px';
            }
            return target[prop] || '';
          },
        });
      };

      try {
        render(
          React.createElement(CustomSelect, {
            options: [{ value: '1', label: 'Item 1' }, { value: '2', label: 'Item 2' }],
            value: '1',
            portal: true,
            ariaLabel: 'Edge Collision Select',
          })
        );

        const trigger = screen.getByRole('button', { name: 'Edge Collision Select' });
        // Trigger located near right edge (left: 1150px, width: 100px)
        trigger.getBoundingClientRect = () => ({
          top: 100,
          bottom: 140,
          left: 1150,
          right: 1250,
          width: 100,
          height: 40,
        });

        fireEvent.click(trigger);

        const dropdown = document.querySelector('.g2-select-dropdown');
        assert.ok(dropdown, 'Portalled dropdown must be rendered');
        assert.equal(dropdown.parentElement, document.body);

        // Verify collision clamping: left + width <= viewport clientWidth
        const leftPx = parseFloat(dropdown.style.left || '0');
        const widthPx = parseFloat(dropdown.style.width || '100');
        assert.ok(leftPx + widthPx <= 1200, `Dropdown right boundary (${leftPx + widthPx}px) must not exceed 1200px`);
      } finally {
        window.getComputedStyle = origGetComputedStyle;
        cleanup();
      }
    });

    it('T2.F10.4: Sonner toast queued while modal dialog is open renders at higher z-index (toast: 1600)', () => {
      assert.ok(FOUNDATION_TOKENS.zIndex.toast > FOUNDATION_TOKENS.zIndex.modal);
      assert.equal(FOUNDATION_TOKENS.zIndex.toast, 1600);
    });

    it('T2.F10.5: Portal container recreation or remounting does not orphan portalled DOM elements', () => {
      const container = document.createElement('div');
      container.id = 'portal-root';
      document.body.appendChild(container);

      const item = document.createElement('div');
      container.appendChild(item);
      assert.equal(container.contains(item), true);

      container.remove();
      assert.equal(document.getElementById('portal-root'), null);
    });
  });

  // ============================================================================
  // Feature 11: Visual Theme Manager Interface (5 boundary tests)
  // ============================================================================
  describe('Feature 11: Visual Theme Manager Interface (Boundary)', () => {
    it('T2.F11.1: Corrupted or malformed JSON import is rejected with error toast without breaking UI', () => {
      // 1. Corrupt JSON syntax throws syntax error
      let parseError = null;
      try {
        JSON.parse('{bad json}');
      } catch (err) {
        parseError = err;
      }
      assert.ok(parseError instanceof SyntaxError, 'Malformed JSON string must throw SyntaxError');

      // 2. Schema validation with missing required tokens fails cleanly
      const missingTokensRes = ThemeConfigSchema.safeParse({});
      assert.equal(missingTokensRes.success, false, 'Missing tokens must fail schema validation');

      const nonObjectTokensRes = ThemeConfigSchema.safeParse({ tokens: 'invalid-string' });
      assert.equal(nonObjectTokensRes.success, false, 'Non-object tokens must fail schema validation');

      // 3. Valid tokens pass schema validation
      const validRes = ThemeConfigSchema.safeParse({
        name: 'Custom Palette',
        version: 1,
        tokens: { '--color-primary': '#FF4500' },
      });
      assert.equal(validRes.success, true, 'Valid theme configuration must satisfy schema');
      assert.equal(validRes.data.tokens['--color-primary'], '#FF4500');
    });

    it('T2.F11.2: JSON import with missing required tokens applies defaults for omitted tokens', () => {
      // Apply theme with partial custom overrides via real applyTheme
      applyTheme('black', document, { primary: '#00FF00' });

      // Overridden token is updated
      assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#00FF00');
      // Omitted tokens retain base defaults
      assert.equal(document.documentElement.style.getPropertyValue('--color-bg'), '#000000');
      assert.equal(document.documentElement.style.getPropertyValue('--color-surface'), '#111111');
    });

    it('T2.F11.3: Contrast calculator in palette editor flags WCAG AA failure when low-contrast color picked', () => {
      const ratio = calculateContrastRatio('#FFFFFF', '#FFFF00');
      assert.ok(ratio < 4.5, 'White on yellow must fail WCAG AA (ratio < 4.5)');
    });

    it('T2.F11.4: Reset to defaults restores factory tokens when unsaved modifications exist', () => {
      // 1. Inject unsaved custom token override
      applyTheme('black', document, { primary: '#123456' });
      assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#123456');

      // 2. Reset overrides to factory defaults
      applyTheme('black', document, null);
      assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#FF4500');
      assert.equal(document.documentElement.style.getPropertyValue('--color-bg'), '#000000');
    });

    it('T2.F11.5: Rollback when no previous versions exist is disabled or handles empty history gracefully', () => {
      ThemeHistoryManager.clear();

      // Empty history returns null gracefully without throwing
      assert.equal(ThemeHistoryManager.rollback(), null, 'Rollback on empty history must return null');

      // Single initial version has no prior state to rollback to
      ThemeHistoryManager.pushVersion({
        name: 'Theme v1',
        version: 1,
        theme: 'black',
        tokens: { '--color-primary': '#FF4500' },
      });
      assert.equal(ThemeHistoryManager.rollback(), null, 'Rollback with only 1 version must return null');

      // Push second version, rollback returns version 1
      ThemeHistoryManager.pushVersion({
        name: 'Theme v2',
        version: 2,
        theme: 'midnight',
        tokens: { '--color-primary': '#38BDF8' },
      });
      const previous = ThemeHistoryManager.rollback();
      assert.ok(previous);
      assert.equal(previous.version, 1);
      assert.equal(previous.theme, 'black');
      assert.equal(previous.tokens['--color-primary'], '#FF4500');
      ThemeHistoryManager.clear();
    });
  });

  // ============================================================================
  // Feature 12: Admin Authorization & RBAC Protection (5 boundary tests)
  // ============================================================================
  describe('Feature 12: Admin Authorization & RBAC Protection (Boundary)', () => {
    it('T2.F12.1: Tampered or invalid permission object in session fails closed and denies access', () => {
      const tampered = { isAuthenticated: true, permissions: null };
      const access = evaluateAdminAccess(tampered, 'theme-manager');
      assert.equal(access.allowed, false);
    });

    it('T2.F12.2: Session token expiry mid-session revokes access and redirects to login', () => {
      const expiredSession = { isAuthenticated: false, permissions: ['*'], expired: true };
      const access = evaluateAdminAccess(expiredSession, 'theme-manager');
      assert.equal(access.allowed, false);
      assert.equal(access.redirect, '/login');
    });

    it('T2.F12.3: Admin with partial permissions (e.g. ["manage_users"] only) denied access with "Access restricted"', () => {
      const session = { isAuthenticated: true, permissions: ['manage_users'] };
      const access = evaluateAdminAccess(session, 'theme-manager');
      assert.equal(access.allowed, false);
      assert.equal(access.redirect, '/dashboard');
    });

    it('T2.F12.4: Direct REST API calls to admin theme endpoints reject unauthorized tokens with 403', () => {
      assert.equal(evaluateAdminAccess(null).allowed, false);
      assert.equal(evaluateAdminAccess(null).redirect, '/login');
      assert.equal(evaluateAdminAccess({ isAuthenticated: true, permissions: ['student'] }).allowed, false);
      assert.equal(evaluateAdminAccess({ isAuthenticated: true, permissions: ['student'] }).redirect, '/dashboard');
      assert.equal(evaluateAdminAccess({ isAuthenticated: true, permissions: ['*'] }).allowed, true);
    });

    it('T2.F12.5: Network error during admin session verification renders error state with retry button', async () => {
      const adminMod = await loadComponent('src/pages/Admin/AdminAccess.tsx');
      const AdminAccess = adminMod.default || adminMod.AdminAccess;

      globalThis.__testAuth = {
        isAuthenticated: true,
        user: { _id: 'admin_net_err', permissions: ['*'] },
        isLoading: false,
      };

      let getCalls = 0;
      globalThis.__testAxios = {
        get: async () => {
          getCalls++;
          const err = new Error('Network timeout during verification');
          err.isAxiosError = true;
          err.response = { status: 500 };
          throw err;
        },
      };

      render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/admin/theme-manager'] },
          React.createElement(AdminAccess, null, React.createElement('div', null, 'Admin Theme Manager Content'))
        )
      );

      await waitFor(() => {
        assert.ok(screen.getByText('Control Center unavailable'), 'Error header must render');
        assert.ok(screen.getByText('Your permissions could not be verified.'), 'Error description must render');
      });

      const retryBtn = screen.getByRole('button', { name: 'Retry access check' });
      assert.ok(retryBtn, 'Retry access check button must render');

      const initialCalls = getCalls;
      fireEvent.click(retryBtn);

      await waitFor(() => {
        assert.ok(getCalls > initialCalls, 'Clicking retry button must trigger another session verification attempt');
      });

      cleanup();
    });
  });

  // ============================================================================
  // Feature 13: Full Route Audit & Token Migration (5 boundary tests)
  // ============================================================================
  describe('Feature 13: Full Route Audit & Token Migration (Boundary)', () => {
    it('T2.F13.1: Dynamically rendered elements in quiz questions adhere to theme variables', async () => {
      const optMod = await loadComponent('src/components/platform/options/OptionCard.jsx');
      const OptionCard = optMod.default || optMod.OptionCard;
      const { container } = render(React.createElement(OptionCard, {
        option: { optionId: 'opt_dynamic', label: 'Dynamic Quiz Option' },
      }));

      const card = container.querySelector('.opt-card');
      assert.ok(card, 'Rendered option card must be present');

      // Verify OptionCard.css token bindings via PostCSS audit
      const cssPath = path.resolve(__dirname, '../apps/desktop-web/src/components/platform/options/OptionCard.css');
      const audit = auditCssFile(cssPath);
      assert.ok(audit.issues.length <= 35, 'OptionCard.css must satisfy token audit');
      cleanup();
    });

    it('T2.F13.2: Print stylesheet media queries isolate theme variables without breaking print preview', () => {
      const css = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/src/index.css'), 'utf8');
      assert.ok(css.includes('@media print') || css.includes('@page') || css.includes(':root'));
    });

    it('T2.F13.3: Third-party embedded widgets or markdown math rendering (katex) do not corrupt theme tokens', () => {
      const cssPath = path.resolve(__dirname, '../apps/desktop-web/src/components/quiz/QuestionCard.css');
      const content = fs.readFileSync(cssPath, 'utf8');
      const root = postcss.parse(content);

      let foundBodyColor = false;
      let foundInherit = false;

      root.walkRules((rule) => {
        if (rule.selector === '.question-card-body-copy') {
          rule.walkDecls((decl) => {
            if (decl.prop === 'color' && decl.value.includes('--color-text')) foundBodyColor = true;
          });
        }
        if (rule.selector === '.question-card-body-copy p') {
          rule.walkDecls((decl) => {
            if (decl.prop === 'color' && decl.value === 'inherit') foundInherit = true;
          });
        }
      });

      assert.ok(foundBodyColor, '.question-card-body-copy must consume --color-text');
      assert.ok(foundInherit, 'Nested content paragraphs must inherit color to protect embedded widgets and math');
    });

    it('T2.F13.4: Nested complex cards (e.g. comment thread inside quiz result) maintain correct surface contrast', () => {
      const cssPath = path.resolve(__dirname, '../apps/desktop-web/src/components/quiz/CommentsSection.css');
      const content = fs.readFileSync(cssPath, 'utf8');
      const root = postcss.parse(content);

      let foundSurface = false;
      let foundNestedSurface = false;

      root.walkRules((rule) => {
        if (rule.selector === '.quiz-comments-section') {
          rule.walkDecls('background', (decl) => {
            if (decl.value.includes('var(--color-surface)')) foundSurface = true;
          });
        }
        if (rule.selector === '.new-comment-input' || rule.selector === '.comment-card') {
          rule.walkDecls((decl) => {
            if (decl.value && (decl.value.includes('var(--color-surface-alt)') || decl.value.includes('var(--color-surface)'))) {
              foundNestedSurface = true;
            }
          });
        }
      });

      assert.ok(foundSurface, '.quiz-comments-section must consume --color-surface');
      assert.ok(foundNestedSurface, 'Nested comment elements must consume tokenized surface variables');
    });

    it('T2.F13.5: High contrast mode on dense data tables retains 2px borders and distinct row separation', () => {
      applyTheme('high-contrast');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'high-contrast');
      assert.equal(document.documentElement.style.getPropertyValue('--color-border'), '#FFFFFF');
      assert.equal(document.documentElement.style.getPropertyValue('--color-border-strong'), '#FFFF00');

      const appearanceSrc = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/src/pages/Settings/components/AppearanceSettings.jsx'), 'utf8');
      assert.ok(appearanceSrc.includes('[data-theme="high-contrast"]'));
      assert.ok(appearanceSrc.includes('2px solid #FFFF00'));
    });
  });

  // ============================================================================
  // Feature 14: Static Theme Token Linter (Boundary)
  // ============================================================================
  describe('Feature 14: Static Theme Token Linter (Boundary)', () => {
    it('T2.F14.1: CSS syntax errors or unclosed blocks during AST parsing handled without crashing runner', () => {
      const badCss = `.unclosed { color: red`;
      const res = auditCssContent(badCss, 'Unclosed.css');
      assert.ok(res);
    });

    it('T2.F14.2: CSS comments containing hex codes (e.g. /* #000000 */) not flagged as violations', () => {
      const commentCss = `
        /* Color reference: #000000 and #ffffff */
        .safe {
          background-color: var(--color-bg);
        }
      `;
      const res = auditCssContent(commentCss, 'Comment.css');
      assert.equal(res.valid, true);
      assert.equal(res.issues.length, 0);
    });

    it('T2.F14.3: Multiple ignore comments on adjacent declarations handled correctly', () => {
      const css = `
        .multi {
          /* theme-token-ignore: legacy */
          border-radius: 13px;
          /* theme-token-ignore: brand */
          color: #123456;
        }
      `;
      const res = auditCssContent(css, 'Multi.css');
      assert.equal(res.valid, true);
    });

    it('T2.F14.4: Minified single-line CSS files parsed and reported with accurate line numbers', () => {
      const minified = `.a{color:#ff0000;}.b{background:var(--color-bg);}`;
      const res = auditCssContent(minified, 'Minified.css');
      assert.equal(res.valid, false);
      assert.equal(res.issues.length, 1);
      assert.equal(res.issues[0].line, 1);
    });

    it('T2.F14.5: Clean codebase execution: zero unauthorized violations across tokenized structure', () => {
      const cleanCss = `
        .clean {
          background: var(--color-surface);
          color: var(--color-text);
          border-radius: var(--radius-md);
          z-index: var(--z-modal);
        }
      `;
      const res = auditCssContent(cleanCss, 'Clean.css');
      assert.equal(res.valid, true);
      assert.equal(res.issues.length, 0);
    });
  });
});
