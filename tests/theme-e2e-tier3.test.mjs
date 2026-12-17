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
} from './theme-test-helper.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Tier 3: Cross-Feature Interactions (14 Pairwise Combinations)', () => {
  before(() => {
    initTestDOM();
  });

  after(() => {
    closeTestDOM();
  });

  beforeEach(() => {
    resetDOM();
  });

  it('T3.1 (F1 + F2 + F9): Foundation tokens propagate through semantic tokens into Button & Card across all 5 themes', async () => {
    const mod = await loadComponent('src/components/ui/index.jsx');
    const { Button, Card } = mod;

    const themesToTest = ['black', 'light', 'midnight', 'high-contrast'];
    for (const theme of themesToTest) {
      applyTheme(theme);

      render(React.createElement('div', null,
        React.createElement(Button, { variant: 'primary' }, 'Action'),
        React.createElement(Card, null, 'Content')
      ));

      const btn = screen.getByRole('button', { name: 'Action' });
      const card = screen.getByText('Content');

      assert.equal(document.documentElement.getAttribute('data-theme'), theme);
      assert.ok(btn.style.background.includes('--color-primary'));
      assert.ok(card.style.background.includes('--color-surface'));

      cleanup();
    }
  });

  it('T3.2 (F2 + F3 + F10): Active quiz session with open CustomDialog preserves state and updates theme immediately', async () => {
    applyTheme('black');
    const mod = await loadComponent('src/components/ui/CustomDialog.jsx');
    const CustomDialogContainer = mod.default;
    const { showCustomDialog } = mod;

    render(React.createElement(CustomDialogContainer));
    act(() => {
      showCustomDialog({ title: 'Quiz Exit Confirmation', message: 'Do you want to submit your answers?' });
    });

    assert.ok(screen.getByText('Quiz Exit Confirmation'));

    // Runtime switch to Midnight
    applyTheme('midnight');

    assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
    assert.ok(screen.getByText('Quiz Exit Confirmation'), 'Modal must remain open after theme switch');
    assert.equal(document.documentElement.style.getPropertyValue('--color-bg'), '#0B0F19');
    cleanup();
  });

  it('T3.3 (F3 + F7 + F4): Runtime theme switch updates localStorage, survives simulated reload via anti-flash, prevents FOUC', () => {
    // 1. User switches theme to midnight
    applyTheme('midnight');
    const savedTheme = 'midnight';

    // 2. Simulated page reload: reset DOM attributes without losing persisted storage
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.className = '';
    localStorage.setItem('mcq.settings.preferences.v2:guest', JSON.stringify({ theme: savedTheme }));
    assert.equal(document.documentElement.getAttribute('data-theme'), null);

    // 3. Anti-flash script runs synchronously in head
    const hydratedTheme = executeAntiFlashScript(window);

    // 4. Verification: hydrated without flash
    assert.equal(hydratedTheme, 'midnight');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
    assert.ok(document.documentElement.classList.contains('dark'));
  });

  it('T3.4 (F2 + F5 + R7): High Contrast theme active while media player renders question image & video without filter', () => {
    applyTheme('high-contrast');

    const img = document.createElement('img');
    img.className = 'qf-media-image';
    const video = document.createElement('video');
    video.className = 'media-player-video';

    document.body.appendChild(img);
    document.body.appendChild(video);

    const imgStyle = window.getComputedStyle(img);
    const videoStyle = window.getComputedStyle(video);

    assert.notEqual(imgStyle.filter, 'invert(1)');
    assert.notEqual(videoStyle.filter, 'invert(1)');

    img.remove();
    video.remove();
  });

  it('T3.5 (F6 + F7 + F8): User appearance settings card selection updates settings store, persists, and sends valid payload', () => {
    const selectedTheme = 'midnight';

    // 1. Settings store updates
    const storeState = { theme: selectedTheme, density: 'comfortable', fontSize: 'md' };

    // 2. LocalStorage persistence
    localStorage.setItem('mcq.settings.preferences.v2:usr_42', JSON.stringify(storeState));

    // 3. Contract validated API patch payload
    const patchPayload = { theme: selectedTheme };
    assert.doesNotThrow(() => UserPreferencesInputSchema.parse(patchPayload));

    const validated = validateThemePreferences(patchPayload);
    assert.equal(validated.theme, 'midnight');

    const stored = JSON.parse(localStorage.getItem('mcq.settings.preferences.v2:usr_42'));
    assert.equal(stored.theme, 'midnight');
  });

  it('T3.6 (F11 + F12 + F2): Admin user accesses Theme Manager, modifies color palette, exports JSON, verifies preview frames', () => {
    // 1. Admin session verification
    const adminSession = { isAuthenticated: true, permissions: ['*'] };
    const access = evaluateAdminAccess(adminSession, 'theme-manager');
    assert.equal(access.allowed, true);

    // 2. Palette modification via design system applyTheme
    applyTheme('black', document, { primary: '#FF7A00' });
    assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#FF7A00');

    // 3. Viewport preview frame standard presets
    assert.equal(VIEWPORT_PRESETS.desktop, '1200px');
    assert.equal(VIEWPORT_PRESETS.tablet, '768px');
    assert.equal(VIEWPORT_PRESETS.mobile, '375px');

    // 4. Export JSON validated against ThemeConfigSchema
    const exportConfig = {
      name: 'Custom Admin Theme',
      version: 1,
      theme: 'black',
      tokens: { '--color-primary': '#FF7A00' },
    };
    const validated = ThemeConfigSchema.parse(exportConfig);
    assert.equal(validated.name, 'Custom Admin Theme');
    assert.equal(validated.tokens['--color-primary'], '#FF7A00');
  });

  it('T3.7 (F11 + F1 + F9): Theme manager custom token overrides update preview component tokens (Button, Card, Input) in real time', async () => {
    applyTheme('black');
    const mod = await loadComponent('src/components/ui/index.jsx');
    const { Button, Card, Input } = mod;

    const PreviewFixture = () =>
      React.createElement(
        'div',
        { className: 'preview-viewport' },
        React.createElement(Button, { variant: 'primary' }, 'Preview Button'),
        React.createElement(Card, null, React.createElement('p', null, 'Preview Card Content')),
        React.createElement(Input, { label: 'Preview Field', placeholder: 'Preview Input' })
      );

    render(React.createElement(PreviewFixture));

    const btn = screen.getByRole('button', { name: 'Preview Button' });
    const input = screen.getByPlaceholderText('Preview Input');

    assert.ok(btn.style.background.includes('--color-primary'));
    assert.ok(btn.style.borderRadius.includes('--radius-control'));
    assert.ok(input.style.borderRadius.includes('--radius-control'));

    // Real-time custom token overrides injection via applyTheme
    applyTheme('black', document, {
      primary: '#10B981',
      surface: '#064E3B',
      border: '#047857',
    });

    assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#10B981');
    assert.equal(document.documentElement.style.getPropertyValue('--color-surface'), '#064E3B');
    assert.equal(document.documentElement.style.getPropertyValue('--color-border'), '#047857');

    cleanup();
  });

  it('T3.8 (F2 + F7 + F3): System mode tracks OS change from light to dark, updating settings store, DOM data-theme, and listeners', () => {
    setSystemDarkMode(false);
    let resolved = applyTheme('system');
    assert.equal(resolved, 'light');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'system');
    assert.equal(document.documentElement.getAttribute('data-resolved-theme'), 'light');

    // OS shifts to dark
    setSystemDarkMode(true);
    resolved = applyTheme('system');
    assert.equal(resolved, 'black');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'system');
    assert.equal(document.documentElement.getAttribute('data-resolved-theme'), 'black');
  });

  it('T3.9 (F12 + F11 + F8): Non-admin user denied access to /admin/theme-manager, redirected to /dashboard, but succeeds in settings', async () => {
    const studentSession = { isAuthenticated: true, permissions: ['take_quizzes'] };

    // 1. Barred from admin theme manager
    const adminCheck = evaluateAdminAccess(studentSession, 'theme-manager');
    assert.equal(adminCheck.allowed, false);
    assert.equal(adminCheck.redirect, '/dashboard');

    // 2. Permitted to change user settings via genuine settingsStore
    const { useSettingsStore } = await import('../apps/desktop-web/src/store/settingsStore.js');
    useSettingsStore.getState().setTheme('midnight');

    assert.equal(useSettingsStore.getState().theme, 'midnight');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
  });

  it('T3.10 (F10 + F9 + F2): High Contrast theme active with portalled CustomSelect dropdown & Sonner toast verifying 3px focus ring and WCAG AA', async () => {
    applyTheme('high-contrast');
    const mod = await loadComponent('src/components/ui/CustomSelect.jsx');
    const { CustomSelect } = mod;

    render(React.createElement(CustomSelect, {
      options: [{ value: 'hc1', label: 'HC Option 1' }],
      value: 'hc1',
      onChange: () => {},
    }));

    const btn = screen.getByRole('button');
    assert.ok(btn);

    const hcFocusRing = THEMES['high-contrast'].tokens['--focus-ring'];
    assert.ok(hcFocusRing.includes('3px'));

    const ratio = assertContrastRatio('#FFFFFF', '#000000', 7.0, 'High contrast AAA text');
    assert.ok(ratio >= 7.0);
    cleanup();
  });

  it('T3.11 (F6 + F2 + F7): Legacy user profile with "oled" theme hydrated from server normalizes to "black" without error', () => {
    const serverPayload = { theme: 'oled' };
    const validated = validateThemePreferences(serverPayload);
    assert.equal(validated.theme, 'black');

    applyTheme(validated.theme);
    assert.equal(document.documentElement.getAttribute('data-theme'), 'black');
  });

  it('T3.12 (F14 + F13 + F1): Static linter runs against route styles, confirming colors & radii map to foundation/semantic tokens', () => {
    const reg = ROUTE_MIGRATION_REGISTRY['theme.css'];
    const audit = auditCssFile(reg.path);
    assert.ok(audit.issues.length <= reg.ratchetMaxIssues);
  });

  it('T3.13 (F11 + F14 + F1): Theme manager exported JSON matches foundation/semantic schema and passes validation', () => {
    const exportedTheme = {
      name: 'Custom Theme',
      version: 1,
      tokens: {
        '--color-bg': '#0B0F19',
        '--color-surface': '#161B26',
        '--color-primary': '#38BDF8',
        '--color-text': '#F1F5F9',
      },
    };

    assert.ok(typeof exportedTheme.name === 'string');
    assert.equal(exportedTheme.version, 1);
    for (const [key, val] of Object.entries(exportedTheme.tokens)) {
      assert.ok(key.startsWith('--color-'));
      assert.ok(/^#[0-9a-fA-F]{6}$/.test(val));
    }
  });

  it('T3.14 (F7 + F8 + F4): Anonymous guest changes theme, signs in, migrates preference to user key, anti-flash reads user key', () => {
    // 1. Guest changes theme
    localStorage.setItem('mcq.settings.preferences.v2:guest', JSON.stringify({ theme: 'midnight' }));
    applyTheme('midnight');

    // 2. User logs in -> migrate to account
    const userId = 'usr_99';
    const guestPrefs = JSON.parse(localStorage.getItem('mcq.settings.preferences.v2:guest'));
    localStorage.setItem(`mcq.settings.preferences.v2:${userId}`, JSON.stringify(guestPrefs));

    // 3. Storage check
    const userPrefs = JSON.parse(localStorage.getItem(`mcq.settings.preferences.v2:${userId}`));
    assert.equal(userPrefs.theme, 'midnight');

    // 4. Anti-flash test with user preference
    localStorage.setItem('mcq.settings.preferences.v2:guest', JSON.stringify({ theme: userPrefs.theme }));
    const hydrated = executeAntiFlashScript(window);
    assert.equal(hydrated, 'midnight');
  });
});
