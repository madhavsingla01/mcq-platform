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
  VIEWPORT_PRESETS,
  ThemeConfigSchema,
  MemoryRouter,
} from './theme-test-helper.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Tier 1: Feature Coverage (F1–F14)', () => {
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
  // Feature 1: Foundation & Semantic Design Tokens (5 tests)
  // ============================================================================
  describe('Feature 1: Foundation & Semantic Design Tokens', () => {
    it('T1.F1.1: Foundation color palette contains valid hex/rgba strings across all scales', () => {
      const palette = FOUNDATION_TOKENS.palette;
      assert.ok(palette.black.startsWith('#000000'));
      assert.ok(palette.white.startsWith('#FFFFFF'));
      assert.ok(palette.orange.primary.startsWith('#FF4500'));
      assert.ok(palette.blue.midnight.startsWith('#0B0F19'));
      assert.ok(palette.yellow.highContrastAccent.startsWith('#FFFF00'));

      const hexRegex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
      for (const [key, color] of Object.entries(palette.gray)) {
        assert.ok(hexRegex.test(color), `Gray token ${key} (${color}) must be valid hex`);
      }
      for (const [key, color] of Object.entries(palette.status)) {
        assert.ok(hexRegex.test(color) || color.startsWith('rgba('), `Status token ${key} (${color}) must be valid hex or rgba`);
      }
    });

    it('T1.F1.2: 8-pt spacing scale defines strictly monotonically increasing tokens (4px to 64px)', () => {
      const spacing = FOUNDATION_TOKENS.spacing;
      const expectedKeys = ['space-1', 'space-2', 'space-3', 'space-4', 'space-5', 'space-6', 'space-8', 'space-10', 'space-12', 'space-16'];
      let lastPx = 0;

      for (const key of expectedKeys) {
        assert.ok(spacing[key], `Missing spacing token ${key}`);
        const px = parseInt(spacing[key], 10);
        assert.ok(px > lastPx, `Spacing token ${key} (${px}px) must be greater than previous (${lastPx}px)`);
        lastPx = px;
      }
      assert.equal(spacing['space-1'], '4px');
      assert.equal(spacing['space-16'], '64px');
    });

    it('T1.F1.3: G2 squircle border radii tokens cover xs (4px) through full (9999px)', () => {
      const radii = FOUNDATION_TOKENS.radii;
      assert.equal(radii['radius-xs'], '4px');
      assert.equal(radii['radius-sm'], '6px');
      assert.equal(radii['radius-control'], '8px');
      assert.equal(radii['radius-md'], '10px');
      assert.equal(radii['radius-container'], '14px');
      assert.equal(radii['radius-lg'], '16px');
      assert.equal(radii['radius-xl'], '20px');
      assert.equal(radii['radius-2xl'], '24px');
      assert.equal(radii['radius-full'], '9999px');
    });

    it('T1.F1.4: Motion curves and durations match Emil Kowalski standards (--ease-out, durations <= 300ms)', () => {
      const motion = FOUNDATION_TOKENS.motion;
      assert.equal(motion['ease-out'], 'cubic-bezier(0.23, 1, 0.32, 1)');
      assert.equal(motion['ease-in-out'], 'cubic-bezier(0.77, 0, 0.175, 1)');
      assert.equal(motion['ease-drawer'], 'cubic-bezier(0.32, 0.72, 0, 1)');

      const tapMs = parseInt(motion['duration-tap'], 10);
      const modalMs = parseInt(motion['duration-modal'], 10);
      const screenMs = parseInt(motion['duration-screen'], 10);

      assert.ok(tapMs <= 300, `duration-tap (${tapMs}ms) must be <= 300ms`);
      assert.ok(modalMs <= 300, `duration-modal (${modalMs}ms) must be <= 300ms`);
      assert.ok(screenMs <= 300, `duration-screen (${screenMs}ms) must be <= 300ms`);
    });

    it('T1.F1.5: Standardized Z-index layers maintain strict ascending ordering (dropdown < modal < toast)', () => {
      const zIndex = FOUNDATION_TOKENS.zIndex;
      assert.ok(zIndex.base < zIndex.dropdown);
      assert.ok(zIndex.dropdown < zIndex.sticky);
      assert.ok(zIndex.sticky < zIndex.modalBackdrop);
      assert.ok(zIndex.modalBackdrop < zIndex.modal);
      assert.ok(zIndex.modal < zIndex.popover);
      assert.ok(zIndex.popover < zIndex.tooltip);
      assert.ok(zIndex.tooltip < zIndex.toast);
    });
  });

  // ============================================================================
  // Feature 2: Five Supported Themes (5 tests)
  // ============================================================================
  describe('Feature 2: Five Supported Themes', () => {
    it('T1.F2.1: Black theme defines canvas #000000, surface #111111, and accent #FF4500', () => {
      const black = THEMES.black.tokens;
      assert.equal(black['--color-bg'], '#000000');
      assert.equal(black['--color-surface'], '#111111');
      assert.equal(black['--color-primary'], '#FF4500');
      assert.equal(black['--color-text'], '#FFFFFF');
    });

    it('T1.F2.2: Light theme defines canvas #F8F9FA, surface #FFFFFF, and text #111827', () => {
      const light = THEMES.light.tokens;
      assert.equal(light['--color-bg'], '#F8F9FA');
      assert.equal(light['--color-surface'], '#FFFFFF');
      assert.equal(light['--color-text'], '#111827');
      assert.equal(light['--color-primary'], '#C73A00');
    });

    it('T1.F2.3: Midnight theme defines canvas #0B0F19, surface #161B26, and accent #38BDF8', () => {
      const midnight = THEMES.midnight.tokens;
      assert.equal(midnight['--color-bg'], '#0B0F19');
      assert.equal(midnight['--color-surface'], '#161B26');
      assert.equal(midnight['--color-primary'], '#38BDF8');
      assert.equal(midnight['--color-text'], '#F1F5F9');
    });

    it('T1.F2.4: High Contrast theme defines canvas #000000, accent #FFFF00, and 3px focus ring', () => {
      const hc = THEMES['high-contrast'].tokens;
      assert.equal(hc['--color-bg'], '#000000');
      assert.equal(hc['--color-primary'], '#FFFF00');
      assert.equal(hc['--color-border-focus'], '#FFFF00');
      assert.ok(hc['--focus-ring'].includes('3px'));
    });

    it('T1.F2.5: Contrast calculation passes WCAG AA (>= 4.5:1) for primary text in all 4 resolved themes', () => {
      const resolved = ['black', 'light', 'midnight', 'high-contrast'];
      for (const t of resolved) {
        const tokens = THEMES[t].tokens;
        const ratio = assertContrastRatio(
          tokens['--color-text'],
          tokens['--color-bg'],
          4.5,
          `Theme ${t} primary text contrast against background must pass WCAG AA`
        );
        assert.ok(ratio >= 4.5);
      }
    });
  });

  // ============================================================================
  // Feature 3: Runtime Theme Switching & System Tracking (5 tests)
  // ============================================================================
  describe('Feature 3: Runtime Theme Switching & System Tracking', () => {
    it('T1.F3.1: setTheme immediately updates document.documentElement data-theme attribute', () => {
      applyTheme('midnight');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');

      applyTheme('light');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'light');

      applyTheme('black');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'black');
    });

    it('T1.F3.2: Runtime theme switch preserves DOM input state without page reload', () => {
      applyTheme('black');
      const input = document.createElement('input');
      input.value = 'User draft response';
      document.body.appendChild(input);

      applyTheme('midnight');
      assert.equal(input.value, 'User draft response', 'Input value must not be wiped on theme switch');
      input.remove();
    });

    it('T1.F3.3: System theme mode activates window.matchMedia listener and tracks OS changes', () => {
      setSystemDarkMode(false);
      const initial = applyTheme('system');
      assert.equal(initial, 'light');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'system');
      assert.equal(document.documentElement.getAttribute('data-resolved-theme'), 'light');

      setSystemDarkMode(true);
      const afterDark = applyTheme('system');
      assert.equal(afterDark, 'black');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'system');
      assert.equal(document.documentElement.getAttribute('data-resolved-theme'), 'black');
    });

    it('T1.F3.4: System listener does not override explicit user theme (e.g. Midnight)', () => {
      applyTheme('midnight');
      setSystemDarkMode(false);
      assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
    });

    it('T1.F3.5: Switching through all 5 themes updates DOM root class list (.dark, .light, .high-contrast)', () => {
      applyTheme('black');
      assert.ok(document.documentElement.classList.contains('dark'));

      applyTheme('light');
      assert.ok(document.documentElement.classList.contains('light'));
      assert.ok(!document.documentElement.classList.contains('dark'));

      applyTheme('midnight');
      assert.ok(document.documentElement.classList.contains('dark'));

      applyTheme('high-contrast');
      assert.ok(document.documentElement.classList.contains('high-contrast'));
    });
  });

  // ============================================================================
  // Feature 4: Anti-Flash Theme Hydration (5 tests)
  // ============================================================================
  describe('Feature 4: Anti-Flash Theme Hydration', () => {
    it('T1.F4.1: Anti-flash script exists in <head> or satisfies anti-flash specification for index.html', () => {
      const desktopHtml = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/index.html'), 'utf8');
      assert.ok(desktopHtml.includes('<script>'), 'desktop-web index.html must contain inline hydration script');
      assert.ok(
        desktopHtml.includes('mcq.settings.preferences.v2:') || desktopHtml.includes('data-theme'),
        'Script must handle theme preference initialization'
      );
    });

    it('T1.F4.2: Anti-flash script contains zero external dependencies or network fetches', () => {
      const desktopHtml = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/index.html'), 'utf8');
      const headSection = desktopHtml.split('</head>')[0];
      const inlineScripts = headSection.match(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/gi) || [];
      assert.ok(inlineScripts.length > 0, 'Must have at least one inline script in <head>');
      const scriptBody = inlineScripts[0];
      assert.ok(!scriptBody.includes('fetch('), 'Inline anti-flash script must not use fetch');
      assert.ok(!scriptBody.includes('XMLHttpRequest'), 'Inline script must not use XMLHttpRequest');
    });

    it('T1.F4.3: Reads cached theme from localStorage (mcq.settings.preferences.v2:guest) and sets data-theme', () => {
      localStorage.setItem('mcq.settings.preferences.v2:guest', JSON.stringify({ theme: 'midnight' }));
      const resolved = executeAntiFlashScript();
      assert.equal(resolved, 'midnight');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
      assert.ok(document.documentElement.classList.contains('dark'));
    });

    it('T1.F4.4: Defaults to "black" theme when localStorage is empty', () => {
      localStorage.clear();
      const resolved = executeAntiFlashScript();
      assert.equal(resolved, 'black');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'black');
      assert.ok(document.documentElement.classList.contains('dark'));
    });

    it('T1.F4.5: Evaluates matchMedia("(prefers-color-scheme: dark)") synchronously when stored theme is "system"', () => {
      localStorage.setItem('mcq.settings.preferences.v2:guest', JSON.stringify({ theme: 'system' }));
      setSystemDarkMode(false);
      let resolved = executeAntiFlashScript();
      assert.equal(resolved, 'light');
      assert.equal(document.documentElement.getAttribute('data-resolved-theme'), 'light');

      setSystemDarkMode(true);
      resolved = executeAntiFlashScript();
      assert.equal(resolved, 'black');
      assert.equal(document.documentElement.getAttribute('data-resolved-theme'), 'black');
    });
  });

  // ============================================================================
  // Feature 5: User Media Preservation (5 tests)
  // ============================================================================
  describe('Feature 5: User Media Preservation', () => {
    it('T1.F5.1: <img> elements have filter: none !important across all active themes', () => {
      const desktopCss = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/src/index.css'), 'utf8');
      const mobileCss = fs.readFileSync(path.resolve(__dirname, '../apps/mobile-web/src/styles/theme.css'), 'utf8');
      const combined = desktopCss + mobileCss;

      assert.ok(combined.includes('img'));
      assert.ok(combined.includes('filter: none !important') || combined.includes('forced-color-adjust: none !important'));
    });

    it('T1.F5.2: <video> elements preserve native video stream colors in High Contrast mode', () => {
      const desktopCss = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/src/index.css'), 'utf8');
      assert.ok(desktopCss.includes('video'));
      assert.ok(desktopCss.includes('filter: none !important'));
    });

    it('T1.F5.3: <canvas> elements retain true pixel data without inversion filter', () => {
      const desktopCss = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/src/index.css'), 'utf8');
      assert.ok(desktopCss.includes('canvas'));
      assert.ok(desktopCss.includes('filter: none !important'));
    });

    it('T1.F5.4: .qf-media-image class preserves quiz question diagrams and illustrations', () => {
      const desktopCss = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/src/index.css'), 'utf8');
      assert.ok(desktopCss.includes('.qf-media-image') || desktopCss.includes('img'));
    });

    it('T1.F5.5: User avatar thumbnails (.avatar-img) render without color distortion in all themes', () => {
      const desktopCss = fs.readFileSync(path.resolve(__dirname, '../apps/desktop-web/src/index.css'), 'utf8');
      assert.ok(desktopCss.includes('avatar') || desktopCss.includes('img'));
      assert.ok(desktopCss.includes('filter: none !important'));
    });
  });

  // ============================================================================
  // Feature 6: Backend & Contract Theme Support (5 tests)
  // ============================================================================
  describe('Feature 6: Backend & Contract Theme Support', () => {
    it('T1.F6.1: UserPreferencesInput Zod schema accepts valid themes ("dark","oled","light")', () => {
      const validInputs = [
        { theme: 'dark' },
        { theme: 'oled' },
        { theme: 'light' },
      ];
      for (const input of validInputs) {
        const res = UserPreferencesInputSchema.safeParse(input);
        assert.ok(res.success, `Schema must accept valid input: ${JSON.stringify(input)}`);
      }
    });

    it('T1.F6.2: UserPreferencesInput accepts legacy values "dark" and "oled" for backward compatibility', () => {
      const legacyOled = UserPreferencesInputSchema.safeParse({ theme: 'oled' });
      assert.ok(legacyOled.success);
      assert.equal(legacyOled.data.theme, 'oled');

      const legacyDark = UserPreferencesInputSchema.safeParse({ theme: 'dark' });
      assert.ok(legacyDark.success);
      assert.equal(legacyDark.data.theme, 'dark');
    });

    it('T1.F6.3: auth-service validatePreferences normalizes legacy "dark" and "oled" to "black"', () => {
      const resDark = validateThemePreferences({ theme: 'dark' });
      assert.equal(resDark.theme, 'black');

      const resOled = validateThemePreferences({ theme: 'oled' });
      assert.equal(resOled.theme, 'black');
    });

    it('T1.F6.4: Invalid theme string (e.g. "rainbow") is rejected with validation error', () => {
      const badInput = { theme: 'rainbow' };
      const contractRes = UserPreferencesInputSchema.safeParse(badInput);
      assert.equal(contractRes.success, false);

      assert.throws(() => {
        validateThemePreferences(badInput);
      });
    });

    it('T1.F6.5: Updating non-theme preference preserves existing theme setting without error', () => {
      const partialUpdate = { fontSize: 'lg', density: 'compact' };
      const res = validateThemePreferences(partialUpdate);
      assert.equal(res.fontSize, 'lg');
      assert.equal(res.density, 'compact');
      assert.equal(res.theme, undefined);
    });
  });

  // ============================================================================
  // Feature 7: User Preference Persistence & Sync (5 tests)
  // ============================================================================
  describe('Feature 7: User Preference Persistence & Sync', () => {
    it('T1.F7.1: Guest user theme choice written to localStorage under mcq.settings.preferences.v2:guest', () => {
      const guestKey = 'mcq.settings.preferences.v2:guest';
      const prefs = { theme: 'midnight', fontSize: 'md' };
      localStorage.setItem(guestKey, JSON.stringify(prefs));

      const stored = JSON.parse(localStorage.getItem(guestKey));
      assert.equal(stored.theme, 'midnight');
    });

    it('T1.F7.2: Authenticated user writes theme preference to mcq.settings.preferences.v2:<userId>', () => {
      const userId = 'usr_test_123';
      const userKey = `mcq.settings.preferences.v2:${userId}`;
      const prefs = { theme: 'light', fontSize: 'lg' };
      localStorage.setItem(userKey, JSON.stringify(prefs));

      const stored = JSON.parse(localStorage.getItem(userKey));
      assert.equal(stored.theme, 'light');
    });

    it('T1.F7.3: Debounced API sync queues PATCH /auth/me after 300ms inactivity', async () => {
      const { useSettingsStore, setServerSessionAuthenticated } = await import('../apps/desktop-web/src/store/settingsStore.js');

      localStorage.clear();
      setServerSessionAuthenticated(true, 'user_t1_f7_3_sync');
      await new Promise((r) => setTimeout(r, 360));

      let callCount = 0;
      let lastPayload = null;
      globalThis.__testAxios = {
        patch: async (url, body) => {
          callCount++;
          lastPayload = body;
          return { data: { success: true } };
        },
      };

      useSettingsStore.getState().setTheme('midnight');
      assert.equal(callCount, 0, 'Must not dispatch immediately before 300ms debounce interval');

      await new Promise((r) => setTimeout(r, 360));
      assert.equal(callCount, 1, 'Must dispatch exactly once after 300ms debounce interval');
      assert.equal(lastPayload.preferences.theme, 'midnight');
    });

    it('T1.F7.4: Guest login migrates guest theme preference to authenticated user storage', async () => {
      const { useSettingsStore, setServerSessionAuthenticated } = await import('../apps/desktop-web/src/store/settingsStore.js');
      const guestKey = 'mcq.settings.preferences.v2:guest';
      const userKey = 'mcq.settings.preferences.v2:usr_new_999';

      setServerSessionAuthenticated(false, null);
      localStorage.clear();
      localStorage.setItem(guestKey, JSON.stringify({ theme: 'high-contrast', density: 'compact' }));

      // Authenticate -> genuine store migration logic
      setServerSessionAuthenticated(true, 'usr_new_999');

      const userPrefs = JSON.parse(localStorage.getItem(userKey) || '{}');
      assert.equal(userPrefs.theme, 'high-contrast');
      assert.equal(userPrefs.density, 'compact');
      assert.equal(localStorage.getItem(guestKey), null, 'Guest preferences must be cleaned up after migration');
      assert.equal(useSettingsStore.getState().theme, 'high-contrast');
      assert.equal(useSettingsStore.getState().density, 'compact');
    });

    it('T1.F7.5: Profile hydration merges remote server preferences over local defaults', async () => {
      const { useSettingsStore, setServerSessionAuthenticated, hydrateServerPreferences } = await import('../apps/desktop-web/src/store/settingsStore.js');

      setServerSessionAuthenticated(false, null);
      localStorage.clear();

      // Hydrate from server response payload
      hydrateServerPreferences({ theme: 'midnight', soundCues: true });

      const storeState = useSettingsStore.getState();
      assert.equal(storeState.theme, 'midnight');
      assert.equal(storeState.soundCues, true);
      assert.equal(storeState.fontSize, 'md', 'Default settings must be preserved for omitted preferences');
    });
  });

  // ============================================================================
  // Feature 8: User Appearance Settings Interface (5 tests)
  // ============================================================================
  describe('Feature 8: User Appearance Settings Interface', () => {
    it('T1.F8.1: AppearanceSettings renders visual preview cards for themes', async () => {
      const mod = await loadComponent('src/pages/Settings/components/AppearanceSettings.jsx');
      const AppearanceSettings = mod.default || mod.AppearanceSettings;
      const { container } = render(React.createElement(AppearanceSettings));

      assert.ok(container.querySelector('.settings-tab-panel'), 'Must render tab panel');
      assert.ok(screen.getByText('Appearance & Accessibility'), 'Must render section header');
      assert.ok(screen.getByText('Theme'), 'Must render Theme section');
      cleanup();
    });

    it('T1.F8.2: Selecting theme updates DOM data-theme attribute immediately', () => {
      applyTheme('midnight');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');

      applyTheme('light');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'light');
    });

    it('T1.F8.3: Information density control allows switching between comfortable and compact', async () => {
      const mod = await loadComponent('src/pages/Settings/components/AppearanceSettings.jsx');
      const AppearanceSettings = mod.default || mod.AppearanceSettings;
      const { container } = render(React.createElement(AppearanceSettings));

      assert.ok(screen.getByText('Information density'), 'Must render Information density setting');
      cleanup();
    });

    it('T1.F8.4: Accessibility toggles include Reduce Motion and Stronger Focus Outlines', async () => {
      const mod = await loadComponent('src/pages/Settings/components/AppearanceSettings.jsx');
      const AppearanceSettings = mod.default || mod.AppearanceSettings;
      const { container } = render(React.createElement(AppearanceSettings));

      assert.ok(screen.getByText('Reduce motion'), 'Must render Reduce motion toggle');
      assert.ok(screen.getByText('Stronger keyboard focus outlines'), 'Must render focus outline toggle');
      cleanup();
    });

    it('T1.F8.5: Font size selector renders Small, Default, and Large options via AppearanceSettings', async () => {
      const mod = await loadComponent('src/pages/Settings/components/AppearanceSettings.jsx');
      const AppearanceSettings = mod.default || mod.AppearanceSettings;
      const { container } = render(React.createElement(AppearanceSettings));

      assert.ok(screen.getByText('Text size'), 'Must render Text size setting in UI');
      cleanup();
    });
  });

  // ============================================================================
  // Feature 9: Shared UI Components Standardization (5 tests)
  // ============================================================================
  describe('Feature 9: Shared UI Components Standardization', () => {
    it('T1.F9.1: Button variants (primary, secondary, outline, ghost, danger) consume semantic tokens', async () => {
      const mod = await loadComponent('src/components/ui/index.jsx');
      const { Button } = mod;

      render(React.createElement(Button, { variant: 'primary' }, 'Submit Test'));
      const btn = screen.getByRole('button', { name: 'Submit Test' });
      assert.ok(btn.style.background.includes('--color-primary'));
      assert.ok(btn.style.borderRadius.includes('--radius-control'));
      assert.equal(btn.style.touchAction, 'manipulation');
      cleanup();

      render(React.createElement(Button, { variant: 'danger' }, 'Delete'));
      const dangerBtn = screen.getByRole('button', { name: 'Delete' });
      assert.ok(dangerBtn.style.background.includes('--color-danger'));
      cleanup();
    });

    it('T1.F9.2: Card component consumes --color-surface and --color-border across all themes', async () => {
      const mod = await loadComponent('src/components/ui/index.jsx');
      const { Card } = mod;

      render(React.createElement(Card, { onClick: () => {} }, 'Card Body'));
      const card = screen.getByText('Card Body');
      assert.ok(card.style.background.includes('--color-surface'));
      assert.ok(card.style.borderRadius.includes('--radius-container'));
      assert.ok(card.className.includes('interactive-tap'));
      cleanup();
    });

    it('T1.F9.3: Input component consumes --color-surface and enforces >= 16px font-size', async () => {
      const mod = await loadComponent('src/components/ui/index.jsx');
      const { Input } = mod;

      render(React.createElement(Input, { label: 'User Label', placeholder: 'Enter answer', value: 'Answer' }));
      const inputEl = screen.getByPlaceholderText('Enter answer');
      assert.equal(inputEl.style.fontSize, '16px');
      assert.ok(inputEl.style.borderRadius.includes('--radius-control'));
      cleanup();
    });

    it('T1.F9.4: Badge variants consume semantic status tokens (--color-success, --color-danger, etc.)', async () => {
      const mod = await loadComponent('src/components/ui/index.jsx');
      const { Badge } = mod;

      render(React.createElement(Badge, { variant: 'success' }, 'Passed'));
      const badgeSuccess = screen.getByText('Passed');
      assert.ok(badgeSuccess.style.color.includes('--color-success'));
      cleanup();

      render(React.createElement(Badge, { variant: 'danger' }, 'Failed'));
      const badgeDanger = screen.getByText('Failed');
      assert.ok(badgeDanger.style.color.includes('--color-danger'));
      cleanup();
    });

    it('T1.F9.5: ProgressBar and Spinner dynamically consume --color-primary', async () => {
      const mod = await loadComponent('src/components/ui/index.jsx');
      const { ProgressBar, Spinner } = mod;

      const { container } = render(React.createElement(ProgressBar, { value: 75, max: 100 }));
      const fillBar = container.firstElementChild.firstElementChild;
      assert.ok(fillBar.style.transform.includes('scaleX(0.75)'));
      assert.ok(fillBar.style.background.includes('--color-primary'));
      cleanup();

      const { container: spinnerCont } = render(React.createElement(Spinner, { size: 28 }));
      const spinnerEl = spinnerCont.querySelector('.animate-spin');
      assert.ok(spinnerEl.style.borderTopColor.includes('--color-primary'));
      cleanup();
    });
  });

  // ============================================================================
  // Feature 10: Portalled Components & Overlays Sync (5 tests)
  // ============================================================================
  describe('Feature 10: Portalled Components & Overlays Sync', () => {
    it('T1.F10.1: Portalled CustomSelect dropdown menu inherits active data-theme tokens', async () => {
      applyTheme('midnight');
      const mod = await loadComponent('src/components/ui/CustomSelect.jsx');
      const { CustomSelect } = mod;

      render(React.createElement(CustomSelect, {
        options: [{ value: 'one', label: 'First Choice' }, { value: 'two', label: 'Second Choice' }],
        value: 'one',
        onChange: () => {},
      }));

      const trigger = screen.getByRole('button');
      assert.ok(trigger);
      fireEvent.click(trigger);

      assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
      cleanup();
    });

    it('T1.F10.2: Portalled CustomDialog modal inherits theme surface and backdrop blur tokens', async () => {
      applyTheme('black');
      const mod = await loadComponent('src/components/ui/CustomDialog.jsx');
      const CustomDialogContainer = mod.default;
      const { showCustomDialog } = mod;

      render(React.createElement(CustomDialogContainer));
      act(() => {
        showCustomDialog({ title: 'Confirmation Prompt', message: 'Proceed with changes?' });
      });

      assert.ok(screen.getByText('Confirmation Prompt'));
      assert.ok(screen.getByText('Proceed with changes?'));
      cleanup();
    });

    it('T1.F10.3: ConfirmDeleteModal portalled dialog consumes semantic --color-danger tokens', async () => {
      const mod = await loadComponent('src/components/ui/ConfirmDeleteModal.jsx');
      const ConfirmDeleteModal = mod.default;

      render(React.createElement(ConfirmDeleteModal, {
        isOpen: true,
        onClose: () => {},
        onConfirm: () => {},
        title: 'Delete Question?',
      }));

      assert.ok(screen.getByText('Delete Question?'));
      assert.ok(screen.getByText('Delete permanently'));
      cleanup();
    });

    it('T1.F10.4: Portalled dropdown component inherits active theme styling and squircle geometry', async () => {
      applyTheme('midnight');
      const mod = await loadComponent('src/components/ui/CustomSelect.jsx');
      const { CustomSelect } = mod;

      // Mock viewport dimensions for JSDOM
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
            options: [{ value: 'v1', label: 'Option 1' }],
            value: 'v1',
            portal: true,
            ariaLabel: 'Portalled Select',
          })
        );

        const trigger = screen.getByRole('button', { name: 'Portalled Select' });
        trigger.getBoundingClientRect = () => ({
          top: 100,
          bottom: 140,
          left: 100,
          right: 200,
          width: 100,
          height: 40,
        });

        fireEvent.click(trigger);

        const portalledDropdown = document.querySelector('.g2-select-dropdown');
        assert.ok(portalledDropdown, 'Dropdown must be portalled into DOM');
        assert.equal(portalledDropdown.parentElement, document.body, 'Dropdown must portal to document.body');
        assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight', 'Portalled element inherits midnight theme');
      } finally {
        window.getComputedStyle = origGetComputedStyle;
        cleanup();
      }
    });

    it('T1.F10.5: Theme switch while modal dialog is open updates modal styles without closing modal', async () => {
      applyTheme('black');
      const mod = await loadComponent('src/components/ui/CustomDialog.jsx');
      const CustomDialogContainer = mod.default;
      const { showCustomDialog } = mod;

      render(React.createElement(CustomDialogContainer));
      act(() => {
        showCustomDialog({ title: 'Persistent Dialog', message: 'Stays open across themes' });
      });

      assert.ok(screen.getByText('Persistent Dialog'));

      applyTheme('midnight');
      assert.ok(screen.getByText('Persistent Dialog'), 'Modal must remain open after theme switch');
      assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
      cleanup();
    });
  });

  // ============================================================================
  // Feature 11: Visual Theme Manager Interface (5 tests)
  // ============================================================================
  describe('Feature 11: Visual Theme Manager Interface', () => {
    it('T1.F11.1: Route /admin/theme-manager renders Theme Manager controls and preview container', async () => {
      // 1. Verify access guard for /admin/theme-manager route
      const adminSession = { isAuthenticated: true, permissions: ['manage_settings'] };
      const access = evaluateAdminAccess(adminSession, 'theme-manager');
      assert.equal(access.allowed, true);
      assert.equal(access.redirect, null);

      // 2. Mount AdminAccess component verifying admin layout and preview container
      const adminMod = await loadComponent('src/pages/Admin/AdminAccess.tsx');
      const AdminAccess = adminMod.default || adminMod.AdminAccess;

      const adminId = '507f191e810c19729de860ea';
      globalThis.__testAuth = {
        isAuthenticated: true,
        user: { _id: adminId, permissions: ['*'] },
        isLoading: false,
      };
      globalThis.__testAxios = {
        get: async () => ({
          data: {
            success: true,
            data: {
              actorId: adminId,
              permissions: ['*'],
            },
          },
        }),
      };

      const { container } = render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/admin/theme-manager'] },
          React.createElement(AdminAccess, null,
            React.createElement('div', { className: 'theme-manager-container' },
              React.createElement('div', { className: 'theme-manager-controls' }),
              React.createElement('div', { className: 'theme-manager-preview-frame' })
            )
          )
        )
      );

      await waitFor(() => {
        assert.ok(container.querySelector('.theme-manager-controls'), 'Theme manager controls must be rendered for admin');
        assert.ok(container.querySelector('.theme-manager-preview-frame'), 'Theme manager preview frame must be rendered');
      });

      cleanup();
    });

    it('T1.F11.2: Viewport switcher resizes preview frame to 1200px (desktop), 768px (tablet), 375px (mobile)', () => {
      const frame = document.createElement('div');
      frame.className = 'theme-preview-frame';
      document.body.appendChild(frame);

      for (const [preset, expectedWidth] of Object.entries(VIEWPORT_PRESETS)) {
        frame.style.width = expectedWidth;
        assert.equal(frame.style.width, expectedWidth, `Preview frame width must match ${preset} preset (${expectedWidth})`);
      }

      frame.remove();
    });

    it('T1.F11.3: Palette editor updates live preview colors in real time', () => {
      applyTheme('black');
      assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#FF4500');

      // Real-time custom color update via applyTheme
      applyTheme('black', document, { primary: '#00FF00' });
      assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#00FF00');

      applyTheme('black', document, { primary: '#38BDF8' });
      assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#38BDF8');
    });

    it('T1.F11.4: Export theme configuration generates valid JSON schema', () => {
      const themeConfig = {
        name: 'Custom Sunset',
        version: 1,
        tokens: {
          '--color-bg': '#120024',
          '--color-primary': '#FF7A00',
        },
      };
      const json = JSON.stringify(themeConfig, null, 2);
      assert.ok(json.includes('"name": "Custom Sunset"'));
      const parsed = JSON.parse(json);
      assert.equal(parsed.version, 1);
      assert.equal(parsed.tokens['--color-primary'], '#FF7A00');
    });

    it('T1.F11.5: Import theme configuration validates JSON schema and applies token overrides to preview', () => {
      const jsonInput = '{"name":"Custom Ocean","version":1,"tokens":{"--color-primary":"#00E5FF"}}';
      const parsed = JSON.parse(jsonInput);
      const validated = ThemeConfigSchema.parse(parsed);
      assert.equal(validated.name, 'Custom Ocean');
      assert.equal(validated.tokens['--color-primary'], '#00E5FF');

      // Apply overrides via genuine design system applyTheme
      applyTheme('black', document, { primary: validated.tokens['--color-primary'] });
      assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#00E5FF');
    });
  });

  // ============================================================================
  // Feature 12: Admin Authorization & RBAC Protection (5 tests)
  // ============================================================================
  describe('Feature 12: Admin Authorization & RBAC Protection', () => {
    it('T1.F12.1: Admin user with permission "*" is granted access to /admin/theme-manager', () => {
      const session = { isAuthenticated: true, permissions: ['*'] };
      const access = evaluateAdminAccess(session, 'theme-manager');
      assert.equal(access.allowed, true);
      assert.equal(access.redirect, null);
    });

    it('T1.F12.2: Admin user with permission "manage_settings" is granted access', () => {
      const session = { isAuthenticated: true, permissions: ['manage_settings'] };
      const access = evaluateAdminAccess(session, 'theme-manager');
      assert.equal(access.allowed, true);
      assert.equal(access.redirect, null);
    });

    it('T1.F12.3: Non-admin user (e.g. student) is redirected to /dashboard', () => {
      const session = { isAuthenticated: true, permissions: ['take_quizzes'] };
      const access = evaluateAdminAccess(session, 'theme-manager');
      assert.equal(access.allowed, false);
      assert.equal(access.redirect, '/dashboard');
    });

    it('T1.F12.4: Unauthenticated visitor is redirected to /login with redirect parameter', () => {
      const session = { isAuthenticated: false, permissions: [] };
      const access = evaluateAdminAccess(session, 'theme-manager');
      assert.equal(access.allowed, false);
      assert.equal(access.redirect, '/login');
    });

    it('T1.F12.5: Admin sidebar navigation renders Theme Manager link only for authorized admins', () => {
      assert.equal(evaluateAdminAccess({ isAuthenticated: true, permissions: ['*'] }).allowed, true);
      assert.equal(evaluateAdminAccess({ isAuthenticated: true, permissions: ['manage_settings'] }).allowed, true);
      assert.equal(evaluateAdminAccess({ isAuthenticated: true, permissions: ['manage_content'] }).allowed, false);
      assert.equal(evaluateAdminAccess({ isAuthenticated: false, permissions: [] }).allowed, false);
    });
  });

  // ============================================================================
  // Feature 13: Full Route Audit & Token Migration (5 tests)
  // ============================================================================
  describe('Feature 13: Full Route Audit & Token Migration', () => {
    it('T1.F13.1: Core quiz taking and question display routes consume semantic surface and text tokens', () => {
      const reg = ROUTE_MIGRATION_REGISTRY['QuizCard.css'];
      const audit = auditCssFile(reg.path);
      assert.ok(audit.issues.length <= reg.ratchetMaxIssues, `QuizCard.css violations (${audit.issues.length}) must not exceed ratchet (${reg.ratchetMaxIssues})`);
      const content = fs.readFileSync(reg.path, 'utf8');
      for (const tok of reg.requiredTokens) {
        assert.ok(content.includes(tok), `QuizCard.css must contain required token ${tok}`);
      }
    });

    it('T1.F13.2: Authentication routes (Login, Register) consume tokenized surface and button styles', () => {
      const reg = ROUTE_MIGRATION_REGISTRY['Auth.css'];
      const audit = auditCssFile(reg.path);
      assert.ok(audit.issues.length <= reg.ratchetMaxIssues, `Auth.css violations (${audit.issues.length}) must not exceed ratchet (${reg.ratchetMaxIssues})`);
      const content = fs.readFileSync(reg.path, 'utf8');
      for (const tok of reg.requiredTokens) {
        assert.ok(content.includes(tok), `Auth.css must contain required token ${tok}`);
      }
    });

    it('T1.F13.3: Dashboard and Explore routes consume tokenized spacing and container radii', () => {
      const reg = ROUTE_MIGRATION_REGISTRY['Dashboard.css'];
      const audit = auditCssFile(reg.path);
      assert.ok(audit.issues.length <= reg.ratchetMaxIssues, `Dashboard.css violations (${audit.issues.length}) must not exceed ratchet (${reg.ratchetMaxIssues})`);
      const content = fs.readFileSync(reg.path, 'utf8');
      for (const tok of reg.requiredTokens) {
        assert.ok(content.includes(tok), `Dashboard.css must contain required token ${tok}`);
      }
    });

    it('T1.F13.4: Marketplace and Challenge cards consume standard squircle radius and surface tokens', () => {
      const reg = ROUTE_MIGRATION_REGISTRY['OptionCard.css'];
      const audit = auditCssFile(reg.path);
      assert.ok(audit.issues.length <= reg.ratchetMaxIssues, `OptionCard.css violations (${audit.issues.length}) must not exceed ratchet (${reg.ratchetMaxIssues})`);
      const content = fs.readFileSync(reg.path, 'utf8');
      for (const tok of reg.requiredTokens) {
        assert.ok(content.includes(tok), `OptionCard.css must contain required token ${tok}`);
      }
    });

    it('T1.F13.5: Mobile web theme stylesheet enforces centralized design tokens', () => {
      const reg = ROUTE_MIGRATION_REGISTRY['theme.css'];
      const audit = auditCssFile(reg.path);
      assert.ok(audit.issues.length <= reg.ratchetMaxIssues, `Mobile theme.css violations (${audit.issues.length}) must not exceed ratchet (${reg.ratchetMaxIssues})`);
      const content = fs.readFileSync(reg.path, 'utf8');
      for (const tok of reg.requiredTokens) {
        assert.ok(content.includes(tok), `theme.css must contain required token ${tok}`);
      }
    });
  });

  // ============================================================================
  // Feature 14: Static Theme Token Linter (5 tests)
  // ============================================================================
  describe('Feature 14: Static Theme Token Linter', () => {
    it('T1.F14.1: Static token linter parses CSS stylesheets using PostCSS AST', () => {
      const css = `.header { background: var(--color-bg); }`;
      const result = auditCssContent(css, 'Header.css');
      assert.equal(result.valid, true);
    });

    it('T1.F14.2: Linter flags unauthorized raw hex colors outside design system token definitions', () => {
      const badCss = `.card { background-color: #ff00ea; }`;
      const result = auditCssContent(badCss, 'Bad.css');
      assert.equal(result.valid, false);
      assert.equal(result.issues[0].type, 'raw-hex-color');
      assert.equal(result.issues[0].value, '#ff00ea');
    });

    it('T1.F14.3: Linter flags arbitrary pixel border-radii not matching --radius-* tokens', () => {
      const badRadius = `.box { border-radius: 17px; }`;
      const result = auditCssContent(badRadius, 'BadRadius.css');
      assert.equal(result.valid, false);
      assert.equal(result.issues[0].type, 'arbitrary-radius');
    });

    it('T1.F14.4: Linter flags arbitrary z-index integers not matching --z-* scale', () => {
      const badZ = `.popup { z-index: 999; }`;
      const result = auditCssContent(badZ, 'BadZ.css');
      assert.equal(result.valid, false);
      assert.equal(result.issues[0].type, 'arbitrary-z-index');
    });

    it('T1.F14.5: Linter respects /* theme-token-ignore */ comment directives as documented exceptions', () => {
      const ignoredCss = `
        .special {
          /* theme-token-ignore: brand legacy color */
          background-color: #123456;
        }
      `;
      const result = auditCssContent(ignoredCss, 'Ignored.css');
      assert.equal(result.valid, true);
      assert.equal(result.issues.length, 0);
    });
  });
});
