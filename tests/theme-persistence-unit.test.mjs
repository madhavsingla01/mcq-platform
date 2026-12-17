import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  initTestDOM,
  resetDOM,
  closeTestDOM,
  loadComponent,
  React,
  render,
  fireEvent,
  cleanup,
  act,
  validatePreferences,
  preferenceUpdates,
} from './theme-test-helper.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 1. Contracts & Zod Schemas
const { UserPreferencesInput } = await import('../contracts/dist/v1/social.js');

// 3. Settings Store
const storeModule = await loadComponent('src/store/settingsStore.js');
const {
  useSettingsStore,
  setServerSessionAuthenticated,
  hydrateServerPreferences,
  DEFAULT_SETTINGS,
  normalizeTheme,
  uiStore,
} = storeModule;

// 4. AppearanceSettings Component
const appearanceModule = await loadComponent('src/pages/Settings/components/AppearanceSettings.jsx');
const AppearanceSettings = appearanceModule.AppearanceSettings || appearanceModule.default || appearanceModule;

describe('Milestone 2: Theme Persistence & User Settings Integration Unit Tests', () => {
  before(() => {
    initTestDOM();
  });

  after(() => {
    closeTestDOM();
  });

  beforeEach(() => {
    cleanup();
    resetDOM();
    setServerSessionAuthenticated(false);
    if (globalThis.localStorage) {
      globalThis.localStorage.clear();
    }
    if (globalThis.__quizFocusSettings) {
      globalThis.__quizFocusSettings.pendingPatch = {};
      globalThis.__quizFocusSettings.failedPatch = {};
      globalThis.__quizFocusSettings.inFlightPatch = {};
    }
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      theme: 'black',
      fontSize: 'md',
      density: 'comfortable',
      syncStatus: 'idle',
      syncError: '',
    });
  });

  afterEach(() => {
    cleanup();
  });

  // ============================================================================
  // Suite 1: Contract Validation for All 5 Themes + Legacy Normalization
  // ============================================================================
  describe('Suite 1: Contract Validation for All 5 Themes + Legacy Normalization', () => {
    it('1.1: UserPreferencesInput accepts all 5 canonical themes', () => {
      const canonicalThemes = ['black', 'light', 'midnight', 'high-contrast', 'system'];
      for (const theme of canonicalThemes) {
        const parsed = UserPreferencesInput.parse({ theme });
        assert.equal(parsed.theme, theme);
      }
    });

    it('1.2: UserPreferencesInput accepts legacy values "dark" and "oled" for backward compatibility', () => {
      const parsedDark = UserPreferencesInput.parse({ theme: 'dark' });
      assert.equal(parsedDark.theme, 'dark');

      const parsedOled = UserPreferencesInput.parse({ theme: 'oled' });
      assert.equal(parsedOled.theme, 'oled');
    });

    it('1.3: UserPreferencesInput rejects unsupported theme strings with validation error', () => {
      const invalidThemes = ['rainbow', 'neon', 'sepia', '', 'BLACK', 'Light'];
      for (const theme of invalidThemes) {
        const res = UserPreferencesInput.safeParse({ theme });
        assert.equal(res.success, false, `Theme "${theme}" must be rejected by contract schema`);
      }
    });

    it('1.4: UserPreferencesInput rejects non-string theme types', () => {
      for (const invalid of [123, true, null, {}, []]) {
        const res = UserPreferencesInput.safeParse({ theme: invalid });
        assert.equal(res.success, false, `Theme value "${invalid}" must be rejected`);
      }
    });

    it('1.5: UserPreferencesInput allows partial payloads omitting theme', () => {
      const partial = { fontSize: 'lg', density: 'compact', reducedMotion: true };
      const parsed = UserPreferencesInput.parse(partial);
      assert.equal(parsed.fontSize, 'lg');
      assert.equal(parsed.density, 'compact');
      assert.equal(parsed.reducedMotion, true);
      assert.equal(parsed.theme, undefined);
    });
  });

  // ============================================================================
  // Suite 2: Auth Service validatePreferences & Normalization
  // ============================================================================
  describe('Suite 2: Auth Service validatePreferences & Normalization', () => {
    it('2.1: validatePreferences validates all 5 canonical themes without modification', () => {
      const themes = ['black', 'light', 'midnight', 'high-contrast', 'system'];
      for (const theme of themes) {
        const validated = validatePreferences({ theme });
        assert.equal(validated.theme, theme);
      }
    });

    it('2.2: validatePreferences normalizes legacy "dark" theme to "black"', () => {
      const result = validatePreferences({ theme: 'dark' });
      assert.equal(result.theme, 'black', 'Legacy "dark" must be normalized to "black"');
    });

    it('2.3: validatePreferences normalizes legacy "oled" theme to "black"', () => {
      const result = validatePreferences({ theme: 'oled' });
      assert.equal(result.theme, 'black', 'Legacy "oled" must be normalized to "black"');
    });

    it('2.4: validatePreferences throws 400 AppError on invalid theme values', () => {
      assert.throws(
        () => validatePreferences({ theme: 'rainbow' }),
        (err) => err.statusCode === 400 && err.message.includes('preferences.theme')
      );
      assert.throws(
        () => validatePreferences({ theme: 999 }),
        (err) => err.statusCode === 400
      );
    });

    it('2.5: validatePreferences throws 400 AppError on non-object inputs', () => {
      assert.throws(() => validatePreferences(null), (err) => err.statusCode === 400);
      assert.throws(() => validatePreferences('not-object'), (err) => err.statusCode === 400);
      assert.throws(() => validatePreferences([]), (err) => err.statusCode === 400);
    });

    it('2.6: validatePreferences normalizes legacy theme while preserving other fields', () => {
      const input = { theme: 'oled', fontSize: 'sm', timerVisibility: 'hidden' };
      const output = validatePreferences(input);
      assert.equal(output.theme, 'black');
      assert.equal(output.fontSize, 'sm');
      assert.equal(output.timerVisibility, 'hidden');
    });

    it('2.7: preferenceUpdates transforms preferences into MongoDB dot-notation update paths', () => {
      const patch = preferenceUpdates({ theme: 'midnight', fontSize: 'lg' });
      assert.deepEqual(patch, {
        'preferences.theme': 'midnight',
        'preferences.fontSize': 'lg',
      });
    });
  });

  // ============================================================================
  // Suite 3: settingsStore Persistence, Migration & Debounced API Sync
  // ============================================================================
  describe('Suite 3: settingsStore Persistence, Migration & Debounced API Sync', () => {
    it('3.1: DEFAULT_SETTINGS specifies "black" as default theme', () => {
      assert.equal(DEFAULT_SETTINGS.theme, 'black');
      assert.equal(useSettingsStore.getState().theme, 'black');
    });

    it('3.2: normalizeTheme utility maps legacy and invalid themes to canonical values', () => {
      assert.equal(normalizeTheme('dark'), 'black');
      assert.equal(normalizeTheme('oled'), 'black');
      assert.equal(normalizeTheme('black'), 'black');
      assert.equal(normalizeTheme('light'), 'light');
      assert.equal(normalizeTheme('midnight'), 'midnight');
      assert.equal(normalizeTheme('high-contrast'), 'high-contrast');
      assert.equal(normalizeTheme('system'), 'system');
      assert.equal(normalizeTheme('unknown-value'), 'black');
      assert.equal(normalizeTheme(null), 'black');
      assert.equal(normalizeTheme(undefined), 'black');
    });

    it('3.3: In guest mode, theme choice is written to mcq.settings.preferences.v2:guest without API sync', async () => {
      let apiCalled = false;
      globalThis.__testAxios = {
        patch: async () => {
          apiCalled = true;
          return { data: { success: true } };
        },
      };

      setServerSessionAuthenticated(false);
      useSettingsStore.getState().setTheme('midnight');

      const guestKey = 'mcq.settings.preferences.v2:guest';
      const stored = JSON.parse(localStorage.getItem(guestKey));
      assert.equal(stored.theme, 'midnight');
      assert.equal(useSettingsStore.getState().theme, 'midnight');

      // Wait 350ms to confirm no API sync is triggered for guests
      await new Promise((r) => setTimeout(r, 350));
      assert.equal(apiCalled, false, 'Unauthenticated guests must not dispatch server sync requests');
    });

    it('3.4: Seamless guest-to-account migration copies guest preferences, removes guest key, and queues patch', async () => {
      const guestKey = 'mcq.settings.preferences.v2:guest';
      const accountId = 'usr_migration_test_88';
      const accountKey = `mcq.settings.preferences.v2:${accountId}`;

      // 1. Guest sets preferences
      setServerSessionAuthenticated(false);
      localStorage.setItem(guestKey, JSON.stringify({ theme: 'high-contrast', fontSize: 'lg' }));

      const syncCalls = [];
      globalThis.__testAxios = {
        patch: async (url, payload) => {
          syncCalls.push({ url, payload });
          return { data: { success: true } };
        },
      };

      // 2. User logs in
      setServerSessionAuthenticated(true, accountId);

      // 3. Guest storage removed
      assert.equal(localStorage.getItem(guestKey), null, 'Guest storage key must be removed upon login migration');

      // 4. Account storage contains migrated preferences
      const accountStored = JSON.parse(localStorage.getItem(accountKey));
      assert.equal(accountStored.theme, 'high-contrast');
      assert.equal(accountStored.fontSize, 'lg');

      // 5. In-memory store reflects migrated values
      assert.equal(useSettingsStore.getState().theme, 'high-contrast');
      assert.equal(useSettingsStore.getState().fontSize, 'lg');

      // 6. Migrated preferences are queued for debounced sync to backend
      await new Promise((r) => setTimeout(r, 380));
      assert.equal(syncCalls.length, 1);
      assert.equal(syncCalls[0].url, '/auth/me');
      assert.equal(syncCalls[0].payload.preferences.theme, 'high-contrast');
      assert.equal(syncCalls[0].payload.preferences.fontSize, 'lg');
    });

    it('3.5: Debounced sync queue flushes PATCH /auth/me after 300ms inactivity', async () => {
      const syncCalls = [];
      globalThis.__testAxios = {
        patch: async (url, payload) => {
          syncCalls.push({ url, payload });
          return { data: { success: true } };
        },
      };

      setServerSessionAuthenticated(true, 'usr_debounce_test');

      // Trigger theme change
      useSettingsStore.getState().setTheme('light');
      assert.equal(useSettingsStore.getState().syncStatus, 'saving');

      // Check at 100ms: sync should NOT have fired yet
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(syncCalls.length, 0, 'Sync must be debounced and not fire at 100ms');

      // Check after 350ms total: sync should have fired
      await new Promise((r) => setTimeout(r, 280));
      assert.equal(syncCalls.length, 1, 'Sync must fire after 300ms debounce');
      assert.equal(syncCalls[0].url, '/auth/me');
      assert.deepEqual(syncCalls[0].payload, { preferences: { theme: 'light' } });
      assert.equal(useSettingsStore.getState().syncStatus, 'saved');
    });

    it('3.6: Dedicated setTheme action normalizes legacy theme, updates store, and notifies uiStore', () => {
      setServerSessionAuthenticated(false);
      useSettingsStore.getState().setTheme('oled');

      // Normalization
      assert.equal(useSettingsStore.getState().theme, 'black');

      // uiStore synchronization
      if (uiStore?.getState) {
        assert.equal(uiStore.getState().theme, 'black');
      }

      // DOM attribute synchronization
      assert.equal(document.documentElement.getAttribute('data-theme'), 'black');
    });

    it('3.7: Sync error sets syncStatus to "error" and preserves local preferences', async () => {
      globalThis.__testAxios = {
        patch: async () => {
          const err = new Error('Network timeout');
          err.response = { data: { message: 'Network error connecting to auth service' } };
          throw err;
        },
      };

      setServerSessionAuthenticated(true, 'usr_error_test');
      useSettingsStore.getState().setTheme('midnight');

      // Wait for debounce and rejection
      await new Promise((r) => setTimeout(r, 380));
      assert.equal(useSettingsStore.getState().syncStatus, 'error');
      assert.ok(useSettingsStore.getState().syncError.includes('Network error'));
      assert.equal(useSettingsStore.getState().theme, 'midnight', 'Local preference must be preserved on sync error');
    });
  });

  // ============================================================================
  // Suite 4: AppearanceSettings UI Rendering & Interaction
  // ============================================================================
  describe('Suite 4: AppearanceSettings UI Rendering & Interaction', () => {
    it('4.1: Component renders .theme-preview-grid container with role="radiogroup"', () => {
      let container;
      act(() => {
        ({ container } = render(React.createElement(AppearanceSettings)));
      });
      const grid = container.querySelector('.theme-preview-grid');
      assert.ok(grid, 'Must render .theme-preview-grid container');
      assert.equal(grid.getAttribute('role'), 'radiogroup');
      assert.ok(grid.getAttribute('aria-label'), 'Grid must have an accessible aria-label');
    });

    it('4.2: Component renders 5 theme preview cards with data-theme-option attributes', () => {
      let container;
      act(() => {
        ({ container } = render(React.createElement(AppearanceSettings)));
      });
      const cards = container.querySelectorAll('.theme-preview-card');
      assert.equal(cards.length, 5, 'Must render exactly 5 theme preview cards');

      const expectedIds = ['black', 'light', 'midnight', 'high-contrast', 'system'];
      const actualIds = Array.from(cards).map((c) => c.getAttribute('data-theme-option'));
      assert.deepEqual(actualIds, expectedIds);
    });

    it('4.3: Each theme preview card renders palette swatches for canvas, surface, accent, and text', () => {
      let container;
      act(() => {
        ({ container } = render(React.createElement(AppearanceSettings)));
      });
      const cards = container.querySelectorAll('.theme-preview-card');

      cards.forEach((card) => {
        const swatchesContainer = card.querySelector('.theme-card-swatches');
        assert.ok(swatchesContainer, 'Card must have .theme-card-swatches row');

        const canvas = card.querySelector('.theme-swatch-canvas');
        const surface = card.querySelector('.theme-swatch-surface');
        const accent = card.querySelector('.theme-swatch-accent');
        const text = card.querySelector('.theme-swatch-text');

        assert.ok(canvas, 'Card must have canvas swatch');
        assert.ok(surface, 'Card must have surface swatch');
        assert.ok(accent, 'Card must have accent swatch');
        assert.ok(text, 'Card must have text swatch');
      });
    });

    it('4.4: Selected theme card has aria-checked="true", .active class, tabIndex=0, and check badge', () => {
      useSettingsStore.setState({ theme: 'black' });
      let container;
      act(() => {
        ({ container } = render(React.createElement(AppearanceSettings)));
      });

      const blackCard = container.querySelector('[data-theme-option="black"]');
      assert.equal(blackCard.getAttribute('aria-checked'), 'true');
      assert.ok(blackCard.classList.contains('active'));
      assert.equal(blackCard.getAttribute('tabIndex'), '0');

      const checkBadge = blackCard.querySelector('.theme-card-check-badge');
      assert.ok(checkBadge, 'Selected card must display check badge');
    });

    it('4.5: Inactive theme cards have aria-checked="false", lack .active class, tabIndex=-1, and lack check badge', () => {
      useSettingsStore.setState({ theme: 'black' });
      let container;
      act(() => {
        ({ container } = render(React.createElement(AppearanceSettings)));
      });

      const inactiveIds = ['light', 'midnight', 'high-contrast', 'system'];
      inactiveIds.forEach((id) => {
        const card = container.querySelector(`[data-theme-option="${id}"]`);
        assert.equal(card.getAttribute('aria-checked'), 'false');
        assert.equal(card.classList.contains('active'), false);
        assert.equal(card.getAttribute('tabIndex'), '-1');
        assert.equal(card.querySelector('.theme-card-check-badge'), null);
      });
    });

    it('4.6: Clicking an inactive card updates theme immediately', () => {
      useSettingsStore.setState({ theme: 'black' });
      let container;
      act(() => {
        ({ container } = render(React.createElement(AppearanceSettings)));
      });

      const midnightCard = container.querySelector('[data-theme-option="midnight"]');
      act(() => {
        fireEvent.click(midnightCard);
      });

      assert.equal(useSettingsStore.getState().theme, 'midnight');
    });

    it('4.7: Clicking the already-active card is a no-op and does not cause duplicate dispatches', () => {
      useSettingsStore.setState({ theme: 'midnight' });
      let themeSetCount = 0;
      const originalSetTheme = useSettingsStore.getState().setTheme;
      useSettingsStore.setState({
        setTheme: (t) => {
          themeSetCount++;
          originalSetTheme(t);
        },
      });

      let container;
      act(() => {
        ({ container } = render(React.createElement(AppearanceSettings)));
      });
      const midnightCard = container.querySelector('[data-theme-option="midnight"]');

      // Click already active
      act(() => {
        fireEvent.click(midnightCard);
      });
      assert.equal(themeSetCount, 0, 'Clicking active card must be a no-op');

      // Restore
      useSettingsStore.setState({ setTheme: originalSetTheme });
    });

    it('4.8: Keyboard navigation roving focus cycles through options on Arrow keys', () => {
      useSettingsStore.setState({ theme: 'black' });
      let container;
      act(() => {
        ({ container } = render(React.createElement(AppearanceSettings)));
      });

      const blackCard = container.querySelector('[data-theme-option="black"]');

      // ArrowRight: black -> light
      act(() => {
        fireEvent.keyDown(blackCard, { key: 'ArrowRight' });
      });
      assert.equal(useSettingsStore.getState().theme, 'light');

      const lightCard = container.querySelector('[data-theme-option="light"]');

      // ArrowDown: light -> midnight
      act(() => {
        fireEvent.keyDown(lightCard, { key: 'ArrowDown' });
      });
      assert.equal(useSettingsStore.getState().theme, 'midnight');

      const midnightCard = container.querySelector('[data-theme-option="midnight"]');

      // ArrowLeft: midnight -> light
      act(() => {
        fireEvent.keyDown(midnightCard, { key: 'ArrowLeft' });
      });
      assert.equal(useSettingsStore.getState().theme, 'light');

      // ArrowUp: light -> black
      act(() => {
        fireEvent.keyDown(lightCard, { key: 'ArrowUp' });
      });
      assert.equal(useSettingsStore.getState().theme, 'black');
    });

    it('4.9: Retains and harmonizes density and font size controls in Reading & Layout section', () => {
      let container;
      act(() => {
        ({ container } = render(React.createElement(AppearanceSettings)));
      });

      // Test density and fontSize settings store hooks exist
      assert.equal(typeof useSettingsStore.getState().setDensity, 'function');
      assert.equal(typeof useSettingsStore.getState().setFontSize, 'function');

      useSettingsStore.getState().setDensity('compact');
      assert.equal(useSettingsStore.getState().density, 'compact');

      useSettingsStore.getState().setFontSize('lg');
      assert.equal(useSettingsStore.getState().fontSize, 'lg');
    });
  });
});
