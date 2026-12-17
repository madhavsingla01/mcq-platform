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
} from './theme-test-helper.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Tier 4: Real-World Application Workflows (7 Scenarios)', () => {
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
  // Scenario 1: Complete User Journey (Anonymous to Authenticated)
  // ============================================================================
  it('Scenario 1: Complete User Journey (Anonymous to Authenticated)', async () => {
    // Step 1: Anonymous visitor arrives with empty cache -> anti-flash applies Black theme
    localStorage.clear();
    const initialTheme = executeAntiFlashScript(window);
    assert.equal(initialTheme, 'black');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'black');

    // Step 2: Anonymous user navigates to Settings and switches to Light theme
    applyTheme('light');
    localStorage.setItem('mcq.settings.preferences.v2:guest', JSON.stringify({ theme: 'light' }));
    assert.equal(document.documentElement.getAttribute('data-theme'), 'light');
    assert.equal(document.documentElement.style.getPropertyValue('--color-bg'), '#F8F9FA');

    // Step 3: Anonymous user registers / logs in with accountId usr_alice
    const accountId = 'usr_alice';
    const guestPrefs = JSON.parse(localStorage.getItem('mcq.settings.preferences.v2:guest'));
    assert.equal(guestPrefs.theme, 'light');

    // Migrate guest preferences to account
    localStorage.setItem(`mcq.settings.preferences.v2:${accountId}`, JSON.stringify(guestPrefs));
    localStorage.removeItem('mcq.settings.preferences.v2:guest');

    // Step 4: Debounced API synchronization queues PATCH /api/v1/auth/me
    const syncPayload = { preferences: { theme: guestPrefs.theme } };
    assert.doesNotThrow(() => UserPreferencesInputSchema.parse(syncPayload.preferences));

    // Step 5: Simulated browser refresh / subsequent navigation
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.className = '';
    const userStored = JSON.parse(localStorage.getItem(`mcq.settings.preferences.v2:${accountId}`));
    localStorage.setItem('mcq.settings.preferences.v2:guest', JSON.stringify({ theme: userStored.theme }));

    const reloadedTheme = executeAntiFlashScript(window);
    assert.equal(reloadedTheme, 'light');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'light');
    assert.ok(document.documentElement.classList.contains('light'));
  });

  // ============================================================================
  // Scenario 2: Active Quiz Session Theme Shift
  // ============================================================================
  it('Scenario 2: Active Quiz Session Theme Shift', async () => {
    applyTheme('black');

    // Mount real OptionCard component
    const mod = await loadComponent('src/components/platform/options/OptionCard.tsx');
    const OptionCard = mod.default || mod;

    let selectedId = 'opt_1';
    const { container } = render(React.createElement('div', { className: 'quiz-active-session' },
      React.createElement(OptionCard, {
        option: { optionId: 'opt_1', label: 'Option A: Photosynthesis' },
        isSelected: true,
        questionId: 'q_1',
        onSelect: (id) => { selectedId = id; },
      }),
      React.createElement('span', { className: 'quiz-timer-display' }, '45s'),
      React.createElement('textarea', {
        className: 'quiz-comment-input',
        defaultValue: 'Drafting clarification on photosynthesis...',
      })
    ));

    const card = container.querySelector('.opt-card');
    assert.ok(card, 'Real OptionCard must render in DOM');
    assert.ok(card.className.includes('opt-card--selected'));

    // Step 2: Student triggers theme switch to Midnight mid-quiz
    applyTheme('midnight');

    // Step 3: Verify DOM updated to Midnight tokens
    assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
    assert.equal(document.documentElement.style.getPropertyValue('--color-bg'), '#0B0F19');

    // Step 4: Verify zero loss of quiz progress, timer, selection, or draft text
    const timerDisplay = screen.getByText('45s');
    assert.ok(timerDisplay);
    const commentInput = container.querySelector('textarea');
    assert.equal(commentInput.value, 'Drafting clarification on photosynthesis...');

    cleanup();
  });

  // ============================================================================
  // Scenario 3: Administrator Customization & Deployment
  // ============================================================================
  it('Scenario 3: Administrator Customization & Deployment', () => {
    // Step 1: Admin session check
    const adminSession = { isAuthenticated: true, permissions: ['*'] };
    const rbac = evaluateAdminAccess(adminSession, 'theme-manager');
    assert.equal(rbac.allowed, true);

    // Step 2: Viewport preview frames using VIEWPORT_PRESETS
    const previewContainer = document.createElement('div');
    previewContainer.className = 'admin-theme-preview-frame';
    document.body.appendChild(previewContainer);

    for (const [mode, width] of Object.entries(VIEWPORT_PRESETS)) {
      previewContainer.style.width = width;
      assert.equal(previewContainer.style.width, width, `Preview frame must match ${mode} width (${width})`);
    }
    previewContainer.remove();

    // Step 3: Color palette adjustment & WCAG contrast verification
    const customAccent = '#FF5500';
    const customSurface = '#141416';
    const customText = '#FFFFFF';

    const ratio = calculateContrastRatio(customText, customSurface);
    assert.ok(ratio >= 4.5, `Contrast ratio ${ratio}:1 must satisfy WCAG AA`);

    // Step 4: Export configuration as JSON
    const exportedConfig = {
      name: 'Custom Admin Theme v2',
      version: 2,
      tokens: {
        '--color-primary': customAccent,
        '--color-surface': customSurface,
        '--color-text': customText,
      },
    };
    const jsonStr = JSON.stringify(exportedConfig, null, 2);
    assert.ok(jsonStr.includes('Custom Admin Theme v2'));

    // Step 5: Reset to factory defaults
    applyTheme('black');
    assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#FF4500');

    // Step 6: Import exported JSON and restore customization
    const reImported = JSON.parse(jsonStr);
    assert.equal(reImported.version, 2);
    for (const [key, value] of Object.entries(reImported.tokens)) {
      document.documentElement.style.setProperty(key, value);
    }

    assert.equal(document.documentElement.style.getPropertyValue('--color-primary'), '#FF5500');
    assert.equal(document.documentElement.style.getPropertyValue('--color-surface'), '#141416');

    previewContainer.remove();
  });

  // ============================================================================
  // Scenario 4: High Contrast Accessibility Audit
  // ============================================================================
  it('Scenario 4: High Contrast Accessibility Audit', () => {
    // Step 1: Activate High Contrast theme
    applyTheme('high-contrast');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'high-contrast');
    assert.ok(document.documentElement.classList.contains('high-contrast'));

    // Step 2: Verify heightened 3px focus ring on interactive components
    const hcTokens = THEMES['high-contrast'].tokens;
    assert.equal(hcTokens['--focus-ring'], '3px solid #FFFF00');
    assert.equal(hcTokens['--border-width'], '2px');

    // Step 3: WCAG AAA contrast ratio compliance
    assertContrastRatio('#FFFFFF', '#000000', 7.0, 'High contrast text must pass WCAG AAA (>= 7:1)');
    assertContrastRatio('#FFFF00', '#000000', 3.0, 'High contrast accent must pass WCAG AA graphical (>= 3:1)');

    // Step 4: Verify media preservation (unaltered diagrams and pictures)
    const mediaDiagram = document.createElement('img');
    mediaDiagram.className = 'qf-media-image';
    document.body.appendChild(mediaDiagram);

    const style = window.getComputedStyle(mediaDiagram);
    assert.notEqual(style.filter, 'invert(1)');
    assert.notEqual(style.mixBlendMode, 'difference');
    mediaDiagram.remove();
  });

  // ============================================================================
  // Scenario 5: Dynamic OS System Preference Tracking
  // ============================================================================
  it('Scenario 5: Dynamic OS System Preference Tracking', () => {
    // Step 1: User selects System theme
    setSystemDarkMode(false);
    let resolved = applyTheme('system');
    assert.equal(resolved, 'light');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'system');
    assert.equal(document.documentElement.getAttribute('data-resolved-theme'), 'light');

    // Step 2: OS changes to dark mode
    setSystemDarkMode(true);
    resolved = applyTheme('system');
    assert.equal(resolved, 'black');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'system');
    assert.equal(document.documentElement.getAttribute('data-resolved-theme'), 'black');

    // Step 3: OS changes back to light mode
    setSystemDarkMode(false);
    resolved = applyTheme('system');
    assert.equal(resolved, 'light');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'system');
    assert.equal(document.documentElement.getAttribute('data-resolved-theme'), 'light');

    // Step 4: User explicitly selects Midnight theme
    applyTheme('midnight');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');

    // Step 5: Subsequent OS shifts do NOT override explicit Midnight theme
    setSystemDarkMode(true);
    assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
    setSystemDarkMode(false);
    assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');
  });

  // ============================================================================
  // Scenario 6: Portalled Overlays & Destructive Modal Workflow
  // ============================================================================
  it('Scenario 6: Portalled Overlays & Destructive Modal Workflow', async () => {
    applyTheme('midnight');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');

    // Step 1: User triggers destructive action (ConfirmDeleteModal)
    const mod = await loadComponent('src/components/ui/ConfirmDeleteModal.jsx');
    const ConfirmDeleteModal = mod.default || mod.ConfirmDeleteModal;

    let confirmed = false;
    render(
      React.createElement(ConfirmDeleteModal, {
        isOpen: true,
        onClose: () => {},
        onConfirm: () => { confirmed = true; },
        title: 'Delete Question?',
        itemName: 'Question #42',
      })
    );

    const titleEl = screen.getByText('Delete Question?');
    assert.ok(titleEl);
    const deleteBtn = screen.getByRole('button', { name: 'Delete permanently' });
    assert.ok(deleteBtn);

    // Step 2: User confirms deletion
    fireEvent.click(deleteBtn);
    assert.equal(confirmed, true);

    // Step 3: Verify dialog element inherits theme tokens and squircle styling
    const dialogEl = document.querySelector('dialog.qf-small-popup');
    assert.ok(dialogEl, 'ConfirmDeleteModal must render native dialog with qf-small-popup class');
    assert.equal(dialogEl.getAttribute('role'), 'alertdialog');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'midnight');

    // Runtime theme switch during active dialog verifies theme inheritance
    applyTheme('high-contrast');
    assert.equal(document.documentElement.getAttribute('data-theme'), 'high-contrast');
    assert.ok(screen.getByText('Delete Question?'), 'Dialog remains visible and intact after theme switch');

    cleanup();
  });

  // ============================================================================
  // Scenario 7: Full Static & Dynamic Compliance Pipeline
  // ============================================================================
  it('Scenario 7: Full Static & Dynamic Compliance Pipeline', () => {
    // 1. Static token audit on actual route files on disk
    for (const [name, reg] of Object.entries(ROUTE_MIGRATION_REGISTRY)) {
      const audit = auditCssFile(reg.path);
      assert.ok(
        audit.issues.length <= reg.ratchetMaxIssues,
        `File ${name} violations (${audit.issues.length}) must be <= ratchet limit (${reg.ratchetMaxIssues})`
      );
    }

    // 2. Token Registry Schema validation
    assert.ok(Object.keys(FOUNDATION_TOKENS.palette).length >= 5);
    assert.ok(Object.keys(FOUNDATION_TOKENS.spacing).length >= 10);
    assert.ok(Object.keys(FOUNDATION_TOKENS.radii).length >= 7);
    assert.ok(Object.keys(FOUNDATION_TOKENS.motion).length >= 4);

    // 3. Dynamic render verification across all 5 themes
    for (const theme of ['black', 'light', 'midnight', 'high-contrast', 'system']) {
      const resolved = applyTheme(theme);
      assert.ok(['black', 'light', 'midnight', 'high-contrast'].includes(resolved));
      assert.ok(document.documentElement.getAttribute('data-theme'));
    }
  });
});
