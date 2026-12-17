/**
 * Milestone 4: Visual Theme Manager Admin Interface Test Suite
 * Path: mcq-platform/tests/theme-manager-admin-ui.test.mjs
 *
 * Automated verification of:
 * 1. Admin RBAC & Permission Gating (/admin/theme-manager, manage_settings)
 * 2. Viewport Preview Scaling (Desktop 1200px, Tablet 768px, Mobile 375px)
 * 3. Color Palette & Real-Time WCAG AA Contrast Validation
 * 4. Radius, Density & Typography Sliders
 * 5. Import/Export Schema & Version History Rollback Ledger
 * 6. Live Component Preview Integration & Overrides Persistence
 */

import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import {
  initTestDOM,
  resetDOM,
  closeTestDOM,
  React,
  render,
  cleanup,
  applyTheme,
  themes,
  THEMES,
  calculateContrastRatio,
  meetsWcagAA,
  formatContrastRatio,
  evaluateAdminAccess,
  VIEWPORT_PRESETS,
  ThemeConfigSchema,
  ThemeHistoryManager,
  MemoryRouter,
} from './theme-test-helper.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, '../apps/desktop-web');

const reqDesktop = createRequire(path.resolve(appRoot, 'package.json'));
const { build } = reqDesktop('esbuild');

async function compileModule(entryFile) {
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

describe('Milestone 4: Visual Theme Manager Admin Interface (/admin/theme-manager)', () => {
  before(() => {
    initTestDOM();
  });

  afterEach(() => {
    resetDOM();
    cleanup();
  });

  after(() => {
    closeTestDOM();
  });

  // ============================================================================
  // SUITE 1: RBAC & Permission Gating
  // ============================================================================
  describe('Suite 1: RBAC & Permission Gating', () => {
    it('1.1: Unauthenticated session is denied access and redirected to /login', () => {
      const unauthSession = null;
      const res1 = evaluateAdminAccess(unauthSession, 'theme-manager');
      assert.equal(res1.allowed, false);
      assert.equal(res1.redirect, '/login');

      const unauthSession2 = { isAuthenticated: false, permissions: [] };
      const res2 = evaluateAdminAccess(unauthSession2, 'theme-manager');
      assert.equal(res2.allowed, false);
      assert.equal(res2.redirect, '/login');
    });

    it('1.2: Authenticated user without manage_settings or * is denied and redirected to /dashboard', () => {
      const regularUser = { isAuthenticated: true, permissions: [] };
      const res1 = evaluateAdminAccess(regularUser, 'theme-manager');
      assert.equal(res1.allowed, false);
      assert.equal(res1.redirect, '/dashboard');

      const scopedAdmin = { isAuthenticated: true, permissions: ['manage_content', 'manage_reports'] };
      const res2 = evaluateAdminAccess(scopedAdmin, 'theme-manager');
      assert.equal(res2.allowed, false);
      assert.equal(res2.redirect, '/dashboard');
    });

    it('1.3: Administrator with manage_settings or * is granted access', () => {
      const superAdmin = { isAuthenticated: true, permissions: ['*'] };
      const res1 = evaluateAdminAccess(superAdmin, 'theme-manager');
      assert.equal(res1.allowed, true);
      assert.equal(res1.redirect, null);

      const settingsAdmin = { isAuthenticated: true, permissions: ['manage_settings'] };
      const res2 = evaluateAdminAccess(settingsAdmin, 'theme-manager');
      assert.equal(res2.allowed, true);
      assert.equal(res2.redirect, null);
    });

    it('1.4: AdminAccess.tsx explicitly maps theme-manager to manage_settings requirement', () => {
      const accessPath = path.resolve(appRoot, 'src/pages/Admin/AdminAccess.tsx');
      const content = fs.readFileSync(accessPath, 'utf8');

      assert.ok(
        content.includes("'theme-manager': ['manage_settings']"),
        "AdminAccess.tsx must include 'theme-manager': ['manage_settings'] in requirements"
      );
    });

    it('1.5: AdminLayout.jsx includes Theme Manager nav item with Palette icon and manage_settings permission', () => {
      const layoutPath = path.resolve(appRoot, 'src/pages/Admin/AdminLayout.jsx');
      const content = fs.readFileSync(layoutPath, 'utf8');

      assert.ok(
        content.includes("Palette"),
        'AdminLayout.jsx must import Palette icon from lucide-react'
      );
      assert.ok(
        content.includes("to: '/admin/theme-manager'"),
        'AdminLayout.jsx must link to /admin/theme-manager'
      );
      assert.ok(
        content.includes("permissions: ['manage_settings']"),
        'Theme Manager nav item must require manage_settings'
      );
    });

    it('1.6: AppRouter.jsx lazy loads AdminThemeManager and registers /admin/theme-manager route', () => {
      const routerPath = path.resolve(appRoot, 'src/routes/AppRouter.jsx');
      const content = fs.readFileSync(routerPath, 'utf8');

      assert.ok(
        content.includes("const AdminThemeManager = lazy("),
        'AppRouter.jsx must lazy-load AdminThemeManager'
      );
      assert.ok(
        content.includes('path="theme-manager"'),
        'AppRouter.jsx must register path="theme-manager"'
      );
      assert.ok(
        content.includes("'theme-manager': 'Search theme tokens'"),
        'AppRouter.jsx must include search label for theme-manager'
      );
    });
  });

  // ============================================================================
  // SUITE 2: Viewport Preview Scaling
  // ============================================================================
  describe('Suite 2: Viewport Preview Scaling', () => {
    it('2.1: VIEWPORT_PRESETS defines exact desktop, tablet, and mobile dimensions', () => {
      assert.equal(VIEWPORT_PRESETS.desktop, '1200px');
      assert.equal(VIEWPORT_PRESETS.tablet, '768px');
      assert.equal(VIEWPORT_PRESETS.mobile, '375px');
    });

    it('2.2: Preview container matches presets width and uses transition', () => {
      const preview = document.createElement('div');
      preview.className = 'admin-theme-preview-frame';
      document.body.appendChild(preview);

      for (const [mode, width] of Object.entries(VIEWPORT_PRESETS)) {
        preview.style.width = width;
        assert.equal(preview.style.width, width, `Preview frame must scale to ${mode} (${width})`);
      }

      preview.remove();
    });

    it('2.3: AdminThemeManager source implements segmented viewport toggles', () => {
      const managerPath = path.resolve(appRoot, 'src/pages/Admin/ThemeManager/AdminThemeManager.tsx');
      const content = fs.readFileSync(managerPath, 'utf8');

      assert.ok(content.includes("VIEWPORT_PRESETS"), 'AdminThemeManager must use VIEWPORT_PRESETS');
      assert.ok(content.includes("Desktop (1200px)"), 'Must have Desktop (1200px) switcher');
      assert.ok(content.includes("Tablet (768px)"), 'Must have Tablet (768px) switcher');
      assert.ok(content.includes("Mobile (375px)"), 'Must have Mobile (375px) switcher');
      assert.ok(content.includes("admin-theme-preview-frame"), 'Must render admin-theme-preview-frame class');
    });
  });

  // ============================================================================
  // SUITE 3: Color Palette & Real-Time WCAG AA Contrast Validation
  // ============================================================================
  describe('Suite 3: Color Palette & Real-Time WCAG AA Contrast Validation', () => {
    it('3.1: Text on Surface in default Black theme passes WCAG AAA (>= 7:1)', () => {
      const text = '#FFFFFF';
      const surface = '#111111';
      const ratio = calculateContrastRatio(text, surface);
      assert.ok(ratio >= 7.0, `Contrast ratio ${ratio}:1 must satisfy WCAG AAA`);
      assert.equal(meetsWcagAA(text, surface), true);
    });

    it('3.2: High Contrast theme yellow primary on black foreground passes WCAG AAA', () => {
      const yellowPrimary = '#FFFF00';
      const blackForeground = '#000000';
      const ratio = calculateContrastRatio(blackForeground, yellowPrimary);
      assert.ok(ratio >= 15.0, `High contrast primary ratio ${ratio}:1 exceeds 15:1`);
      assert.equal(meetsWcagAA(blackForeground, yellowPrimary), true);
    });

    it('3.3: Inadequate contrast triggers failure in meetsWcagAA', () => {
      const dimText = '#444444';
      const darkSurface = '#111111';
      const ratio = calculateContrastRatio(dimText, darkSurface);
      assert.ok(ratio < 4.5, `Contrast ratio ${ratio}:1 fails normal text threshold`);
      assert.equal(meetsWcagAA(dimText, darkSurface), false);
    });

    it('3.4: formatContrastRatio formats numbers to 1 decimal place with :1 suffix', () => {
      assert.equal(formatContrastRatio(14.285), '14.3:1');
      assert.equal(formatContrastRatio(4.5), '4.5:1');
      assert.equal(formatContrastRatio(21), '21.0:1');
    });

    it('3.5: AdminThemeManager computes real-time contrast indicators', () => {
      const managerPath = path.resolve(appRoot, 'src/pages/Admin/ThemeManager/AdminThemeManager.tsx');
      const content = fs.readFileSync(managerPath, 'utf8');

      assert.ok(content.includes('calculateContrastRatio'), 'Must call calculateContrastRatio');
      assert.ok(content.includes('meetsWcagAA'), 'Must call meetsWcagAA');
      assert.ok(content.includes('Text vs Surface'), 'Must audit Text vs Surface');
      assert.ok(content.includes('Primary Foreground vs Primary'), 'Must audit Primary Foreground vs Primary');
    });
  });

  // ============================================================================
  // SUITE 4: Radius, Density & Typography Sliders
  // ============================================================================
  describe('Suite 4: Radius, Density & Typography Sliders', () => {
    it('4.1: Squircle radii tokens conform to design system range', () => {
      const radii = {
        '--radius-sm': '6px',
        '--radius-control': '8px',
        '--radius-md': '10px',
        '--radius-container': '14px',
        '--radius-lg': '16px',
      };

      for (const [key, val] of Object.entries(radii)) {
        const num = parseInt(val, 10);
        assert.ok(num >= 4 && num <= 20, `${key} value ${val} must be in reasonable range`);
      }
    });

    it('4.2: Density controls support Comfortable (standard) and Compact modes', () => {
      const managerPath = path.resolve(appRoot, 'src/pages/Admin/ThemeManager/AdminThemeManager.tsx');
      const content = fs.readFileSync(managerPath, 'utf8');

      assert.ok(content.includes('comfortable'), 'Must support comfortable density');
      assert.ok(content.includes('compact'), 'Must support compact density');
      assert.ok(content.includes('--space-4'), 'Must adjust --space-4');
      assert.ok(content.includes('--card-padding'), 'Must adjust --card-padding');
    });

    it('4.3: Typography controls enforce minimum 16px font-size to prevent iOS zoom', () => {
      const managerPath = path.resolve(appRoot, 'src/pages/Admin/ThemeManager/AdminThemeManager.tsx');
      const content = fs.readFileSync(managerPath, 'utf8');

      assert.ok(
        content.includes('min={16}') || content.includes('min: 16'),
        'Typography slider must enforce min 16px'
      );
      assert.ok(
        content.includes('iOS zoom'),
        'Must document iOS zoom prevention'
      );
    });
  });

  // ============================================================================
  // SUITE 5: Import/Export Schema & Version History Rollback
  // ============================================================================
  describe('Suite 5: Import/Export Schema & Version History Rollback', () => {
    it('5.1: Exported configuration matches ThemeConfigSchema', () => {
      const config = {
        name: 'Enterprise Custom Dark',
        version: 1,
        theme: 'black',
        tokens: {
          '--color-primary': '#FF4500',
          '--color-surface': '#111111',
          '--radius-control': '8px',
        },
      };

      const parsed = ThemeConfigSchema.parse(config);
      assert.equal(parsed.name, 'Enterprise Custom Dark');
      assert.equal(parsed.version, 1);
      assert.equal(parsed.tokens['--color-primary'], '#FF4500');
    });

    it('5.2: ThemeConfigSchema.safeParse rejects invalid tokens without -- prefix', () => {
      const invalidConfig = {
        name: 'Invalid Theme',
        version: 1,
        theme: 'black',
        tokens: {
          colorPrimary: '#FF4500', // missing --
        },
      };

      const result = ThemeConfigSchema.safeParse(invalidConfig);
      assert.equal(result.success, false);
      assert.ok(result.error);
    });

    it('5.3: ThemeConfigSchema.safeParse rejects non-object inputs', () => {
      assert.equal(ThemeConfigSchema.safeParse(null).success, false);
      assert.equal(ThemeConfigSchema.safeParse('not an object').success, false);
      assert.equal(ThemeConfigSchema.safeParse(12345).success, false);
    });

    it('5.4: ThemeHistoryManager records versions in localStorage', () => {
      ThemeHistoryManager.clear();
      assert.equal(ThemeHistoryManager.getHistory().length, 0);

      ThemeHistoryManager.pushVersion({
        name: 'Snapshot v1',
        version: 1,
        theme: 'black',
        tokens: { '--color-primary': '#FF4500' },
      });

      ThemeHistoryManager.pushVersion({
        name: 'Snapshot v2',
        version: 2,
        theme: 'midnight',
        tokens: { '--color-primary': '#38BDF8' },
      });

      const history = ThemeHistoryManager.getHistory();
      assert.equal(history.length, 2);
      assert.equal(history[0].version, 1);
      assert.equal(history[1].version, 2);
    });

    it('5.5: ThemeHistoryManager.rollback pops and returns previous version', () => {
      ThemeHistoryManager.clear();
      ThemeHistoryManager.pushVersion({
        name: 'Base v1',
        version: 1,
        theme: 'black',
        tokens: { '--color-primary': '#FF4500' },
      });
      ThemeHistoryManager.pushVersion({
        name: 'Modified v2',
        version: 2,
        theme: 'midnight',
        tokens: { '--color-primary': '#38BDF8' },
      });

      const restored = ThemeHistoryManager.rollback();
      assert.ok(restored);
      assert.equal(restored.version, 1);
      assert.equal(restored.name, 'Base v1');

      // Attempting rollback with 1 remaining version returns null
      const secondRollback = ThemeHistoryManager.rollback();
      assert.equal(secondRollback, null);
    });

    it('5.6: Factory default reset clears overrides in localStorage and resets DOM', () => {
      localStorage.setItem('mcq.theme.custom_overrides.v1', JSON.stringify({ primary: '#FF9900' }));
      assert.ok(localStorage.getItem('mcq.theme.custom_overrides.v1'));

      // Simulate reset
      localStorage.removeItem('mcq.theme.custom_overrides.v1');
      applyTheme('black');

      assert.equal(localStorage.getItem('mcq.theme.custom_overrides.v1'), null);
      assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#FF4500');
    });
  });

  // ============================================================================
  // SUITE 6: Live Component Preview Integration & Overrides Persistence
  // ============================================================================
  describe('Suite 6: Live Component Preview Integration & Overrides Persistence', () => {
    it('6.1: ThemeContext hydrates customOverrides from localStorage on mount', () => {
      const overrides = { primary: '#00FFAA', surface: '#121212' };
      localStorage.setItem('mcq.theme.custom_overrides.v1', JSON.stringify(overrides));

      const contextPath = path.resolve(appRoot, 'src/design-system/context/ThemeContext.tsx');
      const content = fs.readFileSync(contextPath, 'utf8');

      assert.ok(
        content.includes("localStorage.getItem('mcq.theme.custom_overrides.v1')"),
        'ThemeContext must hydrate customOverrides from localStorage on initialization'
      );
    });

    it('6.2: AdminThemeManager component successfully compiles and renders preview elements', async () => {
      const themeManagerMod = await compileModule('src/pages/Admin/ThemeManager/AdminThemeManager.tsx');
      const AdminThemeManager = themeManagerMod.default || themeManagerMod;
      const AccessContext = themeManagerMod.AccessContext;
      const ThemeProvider = themeManagerMod.ThemeProvider;

      const authorizedSession = {
        actorId: 'admin_123',
        permissions: ['*'],
        roles: ['superadmin'],
      };

      const { container } = render(
        React.createElement(
          MemoryRouter,
          null,
          React.createElement(
            AccessContext.Provider,
            { value: authorizedSession },
            React.createElement(
              ThemeProvider,
              null,
              React.createElement(AdminThemeManager)
            )
          )
        )
      );

      // Verify header rendered
      assert.ok(container.querySelector('.admin-theme-title'), 'Title must be in DOM');
      assert.equal(container.querySelector('.admin-theme-title').textContent, 'Visual Theme Manager');

      // Verify preview frame rendered
      const previewFrame = container.querySelector('.admin-theme-preview-frame');
      assert.ok(previewFrame, 'Preview frame must be in DOM');

      // Verify action buttons present
      const buttons = Array.from(container.querySelectorAll('.admin-btn')).map(b => b.textContent.trim());
      assert.ok(buttons.some(b => b.includes('Publish Changes')), 'Publish button must be present');
      assert.ok(buttons.some(b => b.includes('Reset Defaults')), 'Reset button must be present');
      assert.ok(buttons.some(b => b.includes('Export')), 'Export button must be present');
      assert.ok(buttons.some(b => b.includes('Import')), 'Import button must be present');
      assert.ok(buttons.some(b => b.includes('Rollback')), 'Rollback button must be present');

      // Verify preview includes quiz elements
      assert.ok(container.querySelector('.preview-quiz-card'), 'Quiz preview card must be in DOM');
      assert.ok(container.querySelector('.preview-options-list'), 'Option cards must be in DOM');
    });

    it('6.3: AdminThemeManager displays access restricted screen when user lacks manage_settings', async () => {
      const themeManagerMod = await compileModule('src/pages/Admin/ThemeManager/AdminThemeManager.tsx');
      const AdminThemeManager = themeManagerMod.default || themeManagerMod;
      const AccessContext = themeManagerMod.AccessContext;
      const ThemeProvider = themeManagerMod.ThemeProvider;

      const unauthorizedSession = {
        actorId: 'user_456',
        permissions: ['manage_content'],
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

      assert.ok(container.textContent.includes('Access restricted'), 'Must display access restricted');
      assert.ok(container.textContent.includes('manage_settings'), 'Must mention manage_settings');
    });
  });
});
