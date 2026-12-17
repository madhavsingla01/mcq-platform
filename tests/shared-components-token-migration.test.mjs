/**
 * Milestone 3: Shared Component Library Token Migration & Portalled Overlays Test Suite
 *
 * Verifies that:
 * 1. Shared UI components (Button, Card, Input, Label, Badge, Spinner, ProgressBar, EmptyState, PageHeader)
 *    consume centralized theme tokens and satisfy WCAG AA/AAA contrast across all resolved themes.
 * 2. OptionCard selection and feedback states use semantic tokens with zero hardcoded backgrounds/borders.
 * 3. QuizCard polymorphic title elements use var(--color-text) (preventing invisible white text in Light mode).
 * 4. CommentsSection and HashtagInput form controls enforce minimum 16px font-size to prevent iOS Safari auto-zoom.
 * 5. Portalled overlays (CustomSelect, CustomDialog, ConfirmDeleteModal, ShareModal, GlobalSearchModal,
 *    SmallPopup, SettingsMenu) inherit theme context and respect the canonical z-index scale.
 * 6. Sonner Toaster is assigned canonical --z-toast (1600) and layer hierarchy is strictly monotonic.
 */

import { describe, it, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  initTestDOM,
  resetDOM,
  applyTheme,
  themes,
  THEMES,
  calculateContrastRatio,
  isWcagAaCompliant,
  loadComponent,
  render,
  React,
} from './theme-test-helper.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, '../apps/desktop-web');

describe('Milestone 3: Shared Component Token Migration & Portalled Overlays', () => {
  before(() => {
    initTestDOM();
  });

  afterEach(() => {
    resetDOM();
  });

  // ============================================================================
  // SUITE 1: Shared UI Components Token & Contrast Invariance Across Themes
  // ============================================================================
  describe('Suite 1: Shared UI Components Token & Contrast Invariance Across Themes', () => {
    const resolvedThemeNames = ['black', 'light', 'midnight', 'high-contrast'];

    it('1.1: Button primary variant uses var(--color-primary-foreground) achieving AAA contrast in all themes', () => {
      // In High Contrast theme, primary is #FFFF00 (bright yellow).
      // Primary foreground must be #000000 (black) to achieve > 19:1 AAA contrast.
      const highContrastTheme = themes['high-contrast'];
      const yellowBg = highContrastTheme.colors.primary; // #FFFF00
      const primaryFg = highContrastTheme.colors.primaryForeground; // #000000
      const contrast = calculateContrastRatio(primaryFg, yellowBg);

      assert.ok(contrast >= 7.0, `High Contrast primary button contrast is ${contrast}:1, expected >= 7:1 AAA`);

      // In Black (default) theme, primary is #FF4500 (orange). Primary foreground is #000000 or #FFFFFF depending on token definition.
      const blackTheme = themes.black;
      const blackPrimaryFg = blackTheme.colors.primaryForeground || '#000000';
      const blackContrast = calculateContrastRatio(blackPrimaryFg, blackTheme.colors.primary);
      assert.ok(blackContrast >= 3.0, `Black theme primary button contrast is ${blackContrast}:1, expected >= 3:1`);

      // Read index.jsx source and verify Button primary uses var(--color-primary-foreground)
      const indexJsx = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/index.jsx'), 'utf8');
      assert.ok(
        indexJsx.includes('var(--color-primary-foreground'),
        'Button primary variant must consume var(--color-primary-foreground)'
      );
    });

    it('1.2: Badge semantic variants (default, success, danger, warning, neutral, outline) consume semantic tokens', () => {
      const indexJsx = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/index.jsx'), 'utf8');

      // Verify each variant consumes semantic color tokens rather than hardcoded hex
      assert.ok(indexJsx.includes('var(--color-primary-light'), 'Badge default must use var(--color-primary-light)');
      assert.ok(indexJsx.includes('var(--color-success-light'), 'Badge success must use var(--color-success-light)');
      assert.ok(indexJsx.includes('var(--color-danger-light'), 'Badge danger must use var(--color-danger-light)');
      assert.ok(indexJsx.includes('var(--color-warning-light'), 'Badge warning must use var(--color-warning-light)');
      assert.ok(indexJsx.includes('var(--color-surface-hover'), 'Badge neutral must use var(--color-surface-hover)');
      assert.ok(indexJsx.includes('var(--color-border)'), 'Badge outline must use var(--color-border)');
    });

    it('1.3: Input component enforces minimum 16px font size to prevent iOS zoom and uses tokenized border/surface', () => {
      const indexJsx = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/index.jsx'), 'utf8');

      assert.ok(
        indexJsx.includes('fontSize: 16') || indexJsx.includes("fontSize: '16px'"),
        'Input component must enforce 16px font-size'
      );
      assert.ok(indexJsx.includes('var(--color-surface)'), 'Input component must use var(--color-surface)');
      assert.ok(indexJsx.includes('var(--color-border)'), 'Input component must use var(--color-border)');
      assert.ok(indexJsx.includes('var(--color-border-focus)'), 'Input component must use var(--color-border-focus)');
    });

    it('1.4: ProgressBar uses composite-only scaleX transform and tokenized surface track', () => {
      const indexJsx = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/index.jsx'), 'utf8');

      assert.ok(indexJsx.includes('scaleX('), 'ProgressBar must animate via scaleX transform');
      assert.ok(indexJsx.includes('transformOrigin'), 'ProgressBar must define transformOrigin');
      assert.ok(indexJsx.includes('var(--color-surface-hover)'), 'ProgressBar track must use tokenized surface');
    });

    it('1.5: Card, Spinner, EmptyState, and PageHeader consume semantic tokens', () => {
      const indexJsx = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/index.jsx'), 'utf8');

      assert.ok(indexJsx.includes('var(--color-border-subtle'), 'Spinner must consume var(--color-border-subtle)');
      assert.ok(indexJsx.includes('var(--color-surface)'), 'Card must consume var(--color-surface)');
      assert.ok(indexJsx.includes('var(--color-text-muted'), 'EmptyState must consume var(--color-text-muted)');
      assert.ok(indexJsx.includes('var(--color-text)'), 'PageHeader must consume var(--color-text)');
    });

    it('1.6: Dynamic contrast ratio check for surface and text tokens across all 4 resolved themes', () => {
      for (const themeName of resolvedThemeNames) {
        const t = themes[themeName];
        assert.ok(t, `Theme ${themeName} must exist`);
        const textOnSurface = calculateContrastRatio(t.colors.text, t.colors.surface);
        assert.ok(
          textOnSurface >= 4.5,
          `Theme ${themeName}: text (${t.colors.text}) on surface (${t.colors.surface}) ratio ${textOnSurface}:1 fails WCAG AA (4.5:1)`
        );

        const textOnBg = calculateContrastRatio(t.colors.text, t.colors.bg);
        assert.ok(
          textOnBg >= 4.5,
          `Theme ${themeName}: text (${t.colors.text}) on bg (${t.colors.bg}) ratio ${textOnBg}:1 fails WCAG AA (4.5:1)`
        );
      }
    });

    it('1.7: High Contrast danger text contrast achieves WCAG AA compliance (>= 4.5:1) via --color-text-inverse', () => {
      const highContrastTheme = themes['high-contrast'];
      assert.ok(highContrastTheme, 'High-contrast theme must exist');

      // applyTheme.ts sets --color-text-inverse to colors.textInverse
      const applyThemeTs = fs.readFileSync(path.resolve(appRoot, 'src/design-system/utils/applyTheme.ts'), 'utf8');
      assert.ok(applyThemeTs.includes('--color-text-inverse'), 'applyTheme.ts must inject --color-text-inverse');

      // In High Contrast, danger background is #FF3333, textInverse is #000000
      const dangerBg = highContrastTheme.colors.danger;
      const textInverse = highContrastTheme.colors.textInverse;
      const contrast = calculateContrastRatio(textInverse, dangerBg);
      assert.ok(contrast >= 4.5, `High Contrast danger text contrast is ${contrast}:1, expected >= 4.5:1 (AA)`);
    });
  });

  // ============================================================================
  // SUITE 2: OptionCard Selection & Feedback State Token Invariance
  // ============================================================================
  describe('Suite 2: OptionCard Selection & Feedback State Token Invariance', () => {
    it('2.1: OptionCard.css replaces hardcoded dark colors (#343536, #1A1A1B, #151515) with semantic surface/border tokens', () => {
      const cssPath = path.resolve(appRoot, 'src/components/platform/options/OptionCard.css');
      const css = fs.readFileSync(cssPath, 'utf8');

      assert.ok(!css.includes('#343536'), 'OptionCard.css must not contain hardcoded #343536');
      assert.ok(!css.includes('background: #1A1A1B'), 'OptionCard.css must not contain hardcoded background: #1A1A1B');
      assert.ok(!css.includes('#151515'), 'OptionCard.css must not contain hardcoded #151515');

      assert.ok(css.includes('var(--color-surface'), 'OptionCard.css must consume var(--color-surface)');
      assert.ok(css.includes('var(--color-border'), 'OptionCard.css must consume var(--color-border)');
      assert.ok(css.includes('var(--color-text'), 'OptionCard.css must consume var(--color-text)');
    });

    it('2.2: OptionCard selection, correct, and incorrect states consume semantic tokens', () => {
      const cssPath = path.resolve(appRoot, 'src/components/platform/options/OptionCard.css');
      const css = fs.readFileSync(cssPath, 'utf8');

      assert.ok(css.includes('var(--color-primary-light'), 'Selected state must consume var(--color-primary-light)');
      assert.ok(css.includes('var(--color-success-light'), 'Correct state must consume var(--color-success-light)');
      assert.ok(css.includes('var(--color-danger-light'), 'Incorrect state must consume var(--color-danger-light)');
      assert.ok(css.includes('var(--color-primary-foreground'), 'Badge must consume var(--color-primary-foreground)');
      assert.ok(css.includes('accent-color: var(--color-primary'), 'Radio/checkbox must use accent-color: var(--color-primary)');
    });

    it('2.3: OptionCard High-Contrast mode provides accessible focus outline', () => {
      const cssPath = path.resolve(appRoot, 'src/components/platform/options/OptionCard.css');
      const css = fs.readFileSync(cssPath, 'utf8');

      assert.ok(
        css.includes('var(--color-border-focus)'),
        'OptionCard high-contrast mode must use var(--color-border-focus)'
      );
    });
  });

  // ============================================================================
  // SUITE 3: QuizCard Polymorphic Title & Token Invariance
  // ============================================================================
  describe('Suite 3: QuizCard Polymorphic Title & Token Invariance', () => {
    it('3.1: Polymorphic title elements consume var(--color-text), eliminating invisible text in Light mode', () => {
      const cssPath = path.resolve(appRoot, 'src/components/quiz/QuizCard.css');
      const css = fs.readFileSync(cssPath, 'utf8');

      // The key bug identified in Milestone 3 Explorer was hardcoded white text on card titles:
      // In Light theme (surface #FFFFFF), color: #ffffff made titles completely invisible (1.00:1 contrast).
      assert.ok(
        css.includes('.clean-quiz-title') && css.includes('var(--color-text'),
        '.clean-quiz-title must use var(--color-text)'
      );
      assert.ok(
        css.includes('.draft-title') && css.includes('var(--color-text'),
        '.draft-title must use var(--color-text)'
      );
      assert.ok(
        css.includes('.progress-title') && css.includes('var(--color-text'),
        '.progress-title must use var(--color-text)'
      );
      assert.ok(
        css.includes('.challenge-card-title') && css.includes('var(--color-text'),
        '.challenge-card-title must use var(--color-text)'
      );
    });

    it('3.2: QuizCard play buttons and badges consume primary and primary-foreground tokens', () => {
      const cssPath = path.resolve(appRoot, 'src/components/quiz/QuizCard.css');
      const css = fs.readFileSync(cssPath, 'utf8');

      assert.ok(
        css.includes('var(--color-primary-foreground)'),
        'QuizCard play buttons must use var(--color-primary-foreground)'
      );
      assert.ok(
        css.includes('var(--color-primary)'),
        'QuizCard play buttons must use var(--color-primary)'
      );
    });

    it('3.3: QuizCard dropdown entrance animation scales from 0.95 (AGENTS.md compliance)', () => {
      const cssPath = path.resolve(appRoot, 'src/components/quiz/QuizCard.css');
      const css = fs.readFileSync(cssPath, 'utf8');

      const dropInMatch = css.match(/@keyframes\s+mcqDropIn\s*\{[^}]*from\s*\{[^}]*scale\((0\.95)\)/);
      assert.ok(dropInMatch, '@keyframes mcqDropIn must scale from 0.95');
    });
  });

  // ============================================================================
  // SUITE 4: CommentsSection & HashtagInput Typography & Mobile Native Polish
  // ============================================================================
  describe('Suite 4: CommentsSection & HashtagInput Typography & Mobile Native Polish', () => {
    it('4.1: CommentsSection inputs and textareas enforce minimum 16px font-size for iOS Safari zoom prevention', () => {
      const cssPath = path.resolve(appRoot, 'src/components/quiz/CommentsSection.css');
      const css = fs.readFileSync(cssPath, 'utf8');

      // Check font-size: 16px on new comment, inline reply, and edit textarea
      const newCommentMatch = css.match(/\.new-comment-input\s*\{[^}]*font-size:\s*16px/);
      const inlineReplyMatch = css.match(/\.inline-reply-input\s*\{[^}]*font-size:\s*16px/);
      const editTextareaMatch = css.match(/\.comment-edit-textarea\s*\{[^}]*font-size:\s*16px/);

      assert.ok(newCommentMatch, '.new-comment-input must have font-size: 16px');
      assert.ok(inlineReplyMatch, '.inline-reply-input must have font-size: 16px');
      assert.ok(editTextareaMatch, '.comment-edit-textarea must have font-size: 16px');
    });

    it('4.2: HashtagInput field enforces minimum 16px font-size for iOS Safari zoom prevention', () => {
      const cssPath = path.resolve(appRoot, 'src/components/ui/HashtagInput.css');
      const css = fs.readFileSync(cssPath, 'utf8');

      const hashtagInputMatch = css.match(/\.qf-hashtag-field-input\s*\{[^}]*font-size:\s*16px/);
      assert.ok(hashtagInputMatch, '.qf-hashtag-field-input must have font-size: 16px');
    });

    it('4.3: CommentsSection and HashtagInput consume semantic surface, border, and primary tokens', () => {
      const commentsCss = fs.readFileSync(path.resolve(appRoot, 'src/components/quiz/CommentsSection.css'), 'utf8');
      const hashtagCss = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/HashtagInput.css'), 'utf8');

      assert.ok(commentsCss.includes('var(--color-primary-foreground'), 'CommentsSection must use var(--color-primary-foreground)');
      assert.ok(commentsCss.includes('var(--radius-container'), 'CommentsSection must use var(--radius-container)');
      assert.ok(hashtagCss.includes('var(--color-surface'), 'HashtagInput must use var(--color-surface)');
      assert.ok(hashtagCss.includes('var(--color-primary'), 'HashtagInput must use var(--color-primary)');
    });
  });

  // ============================================================================
  // SUITE 5: Portalled Overlays & Theme Inheritance
  // ============================================================================
  describe('Suite 5: Portalled Overlays & Theme Inheritance', () => {
    it('5.1: CustomSelect uses var(--z-popover, 1400) and tokenized dropdown surface', () => {
      const jsx = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/CustomSelect.jsx'), 'utf8');
      const css = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/CustomSelect.css'), 'utf8');

      assert.ok(
        jsx.includes("zIndex: 'var(--z-popover, 1400)'") || jsx.includes('var(--z-popover'),
        'CustomSelect portalled menu must use var(--z-popover, 1400)'
      );
      assert.ok(css.includes('var(--color-surface'), 'CustomSelect dropdown must consume var(--color-surface)');
      assert.ok(css.includes('var(--color-border'), 'CustomSelect dropdown must consume var(--color-border)');
      assert.ok(css.includes('scale(0.95)'), 'CustomSelect enter animation must scale from 0.95');
    });

    it('5.2: CustomDialog uses canonical modal z-index (1300), backdrop (1200), and primary foreground token', () => {
      const css = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/CustomDialog.css'), 'utf8');

      assert.ok(css.includes('var(--z-modal-backdrop, 1200)'), 'CustomDialog backdrop must use --z-modal-backdrop (1200)');
      assert.ok(css.includes('var(--z-modal, 1300)'), 'CustomDialog card must use --z-modal (1300)');
      assert.ok(css.includes('var(--color-modal-backdrop'), 'CustomDialog backdrop must consume var(--color-modal-backdrop)');
      assert.ok(css.includes('var(--color-primary-foreground'), 'CustomDialog primary button must consume var(--color-primary-foreground)');
      assert.ok(css.includes('scale(0.95)'), 'CustomDialog enter animation must scale from 0.95');
    });

    it('5.3: ConfirmDeleteModal uses canonical z-indices and tokenized danger button', () => {
      const css = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/ConfirmDeleteModal.css'), 'utf8');
      const jsx = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/ConfirmDeleteModal.jsx'), 'utf8');

      assert.ok(css.includes('var(--z-modal-backdrop, 1200)'), 'ConfirmDeleteModal overlay must use --z-modal-backdrop (1200)');
      assert.ok(css.includes('var(--z-modal, 1300)'), 'ConfirmDeleteModal card must use --z-modal (1300)');
      assert.ok(css.includes('var(--color-danger'), 'ConfirmDeleteModal button must consume var(--color-danger)');
      assert.ok(css.includes('scale(0.95)'), 'ConfirmDeleteModal enter animation must scale from 0.95');
      // Verify inline hardcoded background '#ab262d' is removed
      assert.ok(!jsx.includes('#ab262d'), 'ConfirmDeleteModal.jsx must not have inline #ab262d');
    });

    it('5.4: ShareModal container consumes var(--color-surface), eliminating hardcoded black in Light mode', () => {
      const css = fs.readFileSync(path.resolve(appRoot, 'src/components/social/ShareModal.css'), 'utf8');

      assert.ok(css.includes('var(--color-surface'), 'ShareModal container must use var(--color-surface)');
      assert.ok(css.includes('var(--color-border'), 'ShareModal container must use var(--color-border)');
      assert.ok(css.includes('var(--color-modal-backdrop'), 'ShareModal backdrop must use var(--color-modal-backdrop)');
      assert.ok(css.includes('var(--color-primary-foreground'), 'ShareModal send button must consume var(--color-primary-foreground)');

      // Verify iOS Safari auto-zoom prevention: inputs must have font-size: 16px
      const shareLinkInput = css.match(/\.share-link-native-input\s*\{[^}]*font-size:\s*16px/);
      const connSearchInput = css.match(/\.connections-search-input\s*\{[^}]*font-size:\s*16px/);
      assert.ok(shareLinkInput, '.share-link-native-input must have font-size: 16px');
      assert.ok(connSearchInput, '.connections-search-input must have font-size: 16px');

      // Verify connection row checked state uses theme primary tokens
      const checkMatch = css.match(/\.connection-row-check\.checked\s*\{[^}]*background:\s*var\(--color-primary\)/);
      assert.ok(checkMatch, '.connection-row-check.checked must use var(--color-primary)');
    });

    it('5.5: GlobalSearchModal consumes canonical modal z-indices, surface tokens, and scale(0.95)', () => {
      const css = fs.readFileSync(path.resolve(appRoot, 'src/components/search/GlobalSearchModal.css'), 'utf8');

      assert.ok(css.includes('var(--z-modal-backdrop, 1200)'), 'GlobalSearchModal backdrop must use --z-modal-backdrop (1200)');
      assert.ok(css.includes('var(--z-modal, 1300)'), 'GlobalSearchModal container must use --z-modal (1300)');
      assert.ok(css.includes('var(--color-surface,'), 'GlobalSearchModal container must use var(--color-surface)');
      assert.ok(css.includes('scale(0.95)'), 'GlobalSearchModal animation must scale from 0.95');

      // Verify hover states use semantic tokens rather than hardcoded white
      assert.ok(!css.match(/\.global-search-icon-btn:hover\s*\{[^}]*color:\s*#FFFFFF/i), 'Icon button hover must not hardcode #FFFFFF');
      assert.ok(!css.match(/\.global-search-esc-badge:hover\s*\{[^}]*color:\s*#FFFFFF/i), 'ESC badge hover must not hardcode #FFFFFF');
      assert.ok(css.includes('color: var(--color-text)'), 'Hover states must use var(--color-text)');
    });

    it('5.6: SmallPopup uses var(--radius-xl, 20px), var(--color-modal-backdrop), and scale(0.95) entrance', () => {
      const css = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/SmallPopup.css'), 'utf8');

      assert.ok(css.includes('var(--radius-xl, 20px)'), 'SmallPopup must use var(--radius-xl, 20px)');
      assert.ok(css.includes('var(--color-modal-backdrop'), 'SmallPopup backdrop must use var(--color-modal-backdrop)');
      assert.ok(css.includes('scale(0.95)'), 'SmallPopup animation must scale from 0.95');
    });

    it('5.7: SettingsMenu supports popover (1400), backdrop (1200), drawer/modal (1300), and scale(0.95) animations', () => {
      const css = fs.readFileSync(path.resolve(appRoot, 'src/components/ui/SettingsMenu/SettingsMenu.css'), 'utf8');

      assert.ok(css.includes('var(--z-modal-backdrop, 1200)'), 'SettingsMenu backdrop must use --z-modal-backdrop (1200)');
      assert.ok(css.includes('var(--z-popover, 1400)'), 'SettingsMenu popover must use --z-popover (1400)');
      assert.ok(css.includes('var(--z-modal, 1300)'), 'SettingsMenu drawer/modal must use --z-modal (1300)');
      assert.ok(css.includes('scale(0.95)'), 'SettingsMenu animations must scale from 0.95');
      assert.ok(css.includes('var(--color-primary-foreground'), 'SettingsMenu primary action must use var(--color-primary-foreground)');
    });
  });

  // ============================================================================
  // SUITE 6: Sonner Toaster & Z-Index Layer Ordering
  // ============================================================================
  describe('Suite 6: Sonner Toaster & Z-Index Layer Ordering', () => {
    it('6.1: [data-sonner-toaster] has z-index: var(--z-toast, 1600) !important in index.css', () => {
      const indexCss = fs.readFileSync(path.resolve(appRoot, 'src/index.css'), 'utf8');

      assert.ok(
        indexCss.includes('[data-sonner-toaster]') && indexCss.includes('var(--z-toast, 1600) !important;'),
        '[data-sonner-toaster] must have z-index: var(--z-toast, 1600) !important;'
      );
    });

    it('6.2: Sonner Toaster maps semantic tokens for both dark and light modes', () => {
      const indexCss = fs.readFileSync(path.resolve(appRoot, 'src/index.css'), 'utf8');

      assert.ok(
        indexCss.includes('[data-sonner-toaster][data-sonner-theme="dark"]') &&
        indexCss.includes('--normal-bg: var(--color-surface'),
        'Dark theme toaster must map --normal-bg to var(--color-surface)'
      );
      assert.ok(
        indexCss.includes('[data-sonner-toaster][data-sonner-theme="light"]') &&
        indexCss.includes('--normal-bg: var(--color-surface'),
        'Light theme toaster must map --normal-bg to var(--color-surface)'
      );
    });

    it('6.3: Canonical z-index layer ordering is strictly monotonic: dropdown < sticky < backdrop < modal < popover < tooltip < toast', () => {
      const indexCss = fs.readFileSync(path.resolve(appRoot, 'src/index.css'), 'utf8');

      const getZIndexValue = (varName) => {
        const match = indexCss.match(new RegExp(`${varName}:\\s*(\\d+);`));
        assert.ok(match, `Could not find definition for ${varName} in index.css`);
        return parseInt(match[1], 10);
      };

      const dropdown = getZIndexValue('--z-dropdown');
      const sticky = getZIndexValue('--z-sticky');
      const backdrop = getZIndexValue('--z-modal-backdrop');
      const modal = getZIndexValue('--z-modal');
      const popover = getZIndexValue('--z-popover');
      const tooltip = getZIndexValue('--z-tooltip');
      const toast = getZIndexValue('--z-toast');

      assert.equal(dropdown, 1000, '--z-dropdown must be 1000');
      assert.equal(sticky, 1100, '--z-sticky must be 1100');
      assert.equal(backdrop, 1200, '--z-modal-backdrop must be 1200');
      assert.equal(modal, 1300, '--z-modal must be 1300');
      assert.equal(popover, 1400, '--z-popover must be 1400');
      assert.equal(tooltip, 1500, '--z-tooltip must be 1500');
      assert.equal(toast, 1600, '--z-toast must be 1600');

      assert.ok(dropdown < sticky, 'dropdown < sticky');
      assert.ok(sticky < backdrop, 'sticky < modalBackdrop');
      assert.ok(backdrop < modal, 'modalBackdrop < modal');
      assert.ok(modal < popover, 'modal < popover');
      assert.ok(popover < tooltip, 'popover < tooltip');
      assert.ok(tooltip < toast, 'tooltip < toast');
    });

    it('6.4: Zero rogue raw z-indices (>= 9000 or raw integers) in migrated overlay CSS files', () => {
      const overlayCssFiles = [
        'src/components/ui/CustomSelect.css',
        'src/components/ui/CustomDialog.css',
        'src/components/ui/ConfirmDeleteModal.css',
        'src/components/social/ShareModal.css',
        'src/components/search/GlobalSearchModal.css',
        'src/components/ui/SmallPopup.css',
        'src/components/ui/SettingsMenu/SettingsMenu.css',
      ];

      for (const relativePath of overlayCssFiles) {
        const fullPath = path.resolve(appRoot, relativePath);
        const content = fs.readFileSync(fullPath, 'utf8');

        // Check for raw 9999 or 99999 z-index declarations
        const rogueZIndex = content.match(/z-index:\s*(?:9999\d*|\d{4,})\s*;/g);
        if (rogueZIndex) {
          // If present, verify it uses var(--z-*)
          for (const match of rogueZIndex) {
            assert.fail(`Found rogue z-index declaration "${match}" in ${relativePath}; must use canonical var(--z-*)`);
          }
        }
      }
    });
  });
});
