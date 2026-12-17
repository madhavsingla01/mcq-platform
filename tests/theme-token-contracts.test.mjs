import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import './register-source-resolver.mjs';

// Resolve project root paths
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = join(__dirname, '..');

// Import design-system tokens and utilities
const tokensPath = join(projectRoot, 'apps/desktop-web/src/design-system/tokens/index.ts');
const contrastPath = join(projectRoot, 'apps/desktop-web/src/design-system/utils/contrast.ts');
const applyThemePath = join(projectRoot, 'apps/desktop-web/src/design-system/utils/applyTheme.ts');

const { themes, DEFAULT_THEME, foundationTokens } = await import(pathToFileURL(tokensPath).href);
const { calculateContrastRatio, meetsWcagAA } = await import(pathToFileURL(contrastPath).href);
const { resolveTheme } = await import(pathToFileURL(applyThemePath).href);

test('T1. Complete and Non-Null Semantic Tokens for All 5 Themes', () => {
  const expectedThemes = ['black', 'light', 'midnight', 'high-contrast', 'system'];
  for (const name of expectedThemes) {
    assert.ok(themes[name], `Theme "${name}" must be defined in registry`);
  }

  const concreteThemes = ['black', 'light', 'midnight', 'high-contrast'];
  const requiredColorTokens = [
    'bg', 'surface', 'surfaceAlt', 'surfaceHover', 'card',
    'border', 'borderLight', 'borderStrong',
    'primary', 'primaryHover', 'primaryLight',
    'text', 'textSecondary', 'textMuted',
    'success', 'danger', 'warning', 'info'
  ];

  for (const name of concreteThemes) {
    const theme = themes[name];
    assert.ok(theme.colors, `Theme "${name}" must define colors object`);
    for (const token of requiredColorTokens) {
      assert.ok(
        typeof theme.colors[token] === 'string' && theme.colors[token].trim().length > 0,
        `Theme "${name}" color token "${token}" must be a non-empty string, got: ${theme.colors[token]}`
      );
    }

    assert.ok(theme.radii, `Theme "${name}" must define radii object`);
    assert.ok(theme.motion, `Theme "${name}" must define motion object`);
    assert.ok(theme.spacing, `Theme "${name}" must define spacing object`);
    assert.ok(theme.zIndex, `Theme "${name}" must define zIndex scale`);
  }
});

test('T2. QuizFocus Default Theme is Black with Exact Brand Specifications', () => {
  assert.equal(DEFAULT_THEME, 'black', 'Default theme must be "black"');
  const black = themes.black;
  assert.equal(black.colors.bg.toLowerCase(), '#000000', 'Black theme canvas background must be #000000');
  assert.equal(black.colors.surface.toLowerCase(), '#111111', 'Black theme surface must be #111111');
  assert.equal(black.colors.text.toUpperCase(), '#FFFFFF', 'Black theme primary text must be #FFFFFF');
  assert.equal(black.colors.primary.toUpperCase(), '#FF4500', 'Black theme accent must be #FF4500');
  assert.ok(
    black.colors.border.includes('255, 255, 255') || black.colors.border === 'rgba(255, 255, 255, 0.08)',
    'Black theme border must be subtle translucent white'
  );
});

test('T3. WCAG AA Contrast Compliance Across All Themes', () => {
  // Pure black on white benchmark
  assert.equal(calculateContrastRatio('#000000', '#ffffff'), 21);
  assert.equal(calculateContrastRatio('#000000', '#000000'), 1);

  const concreteThemes = ['black', 'light', 'midnight', 'high-contrast'];
  for (const name of concreteThemes) {
    const t = themes[name];
    const canvasContrast = calculateContrastRatio(t.colors.text, t.colors.bg);
    assert.ok(
      canvasContrast >= 4.5,
      `Theme "${name}": text (${t.colors.text}) on canvas (${t.colors.bg}) contrast ${canvasContrast} must meet WCAG AA (>= 4.5:1)`
    );

    const surfaceContrast = calculateContrastRatio(t.colors.text, t.colors.surface);
    assert.ok(
      surfaceContrast >= 4.5,
      `Theme "${name}": text (${t.colors.text}) on surface (${t.colors.surface}) contrast ${surfaceContrast} must meet WCAG AA (>= 4.5:1)`
    );

    const secondaryContrast = calculateContrastRatio(t.colors.textSecondary, t.colors.bg);
    assert.ok(
      secondaryContrast >= 3.0,
      `Theme "${name}": textSecondary (${t.colors.textSecondary}) on canvas (${t.colors.bg}) contrast ${secondaryContrast} must be >= 3.0:1`
    );
  }

  // High contrast theme specific strict checks (>= 7:1 for normal text)
  const hc = themes['high-contrast'];
  const hcContrast = calculateContrastRatio(hc.colors.text, hc.colors.bg);
  assert.ok(hcContrast >= 7.0, `High Contrast text contrast (${hcContrast}) must meet AAA standard >= 7:1`);

  const hcAccentContrast = calculateContrastRatio(hc.colors.primary, hc.colors.bg);
  assert.ok(hcAccentContrast >= 7.0, `High Contrast accent (${hc.colors.primary}) on bg must be >= 7:1`);
});

test('T4. Global Media Preservation Rules in CSS Files', () => {
  const desktopCss = readFileSync(join(projectRoot, 'apps/desktop-web/src/index.css'), 'utf8');
  const mobileCss = readFileSync(join(projectRoot, 'apps/mobile-web/src/styles/theme.css'), 'utf8');

  for (const [name, css] of [['desktop-web index.css', desktopCss], ['mobile-web theme.css', mobileCss]]) {
    assert.ok(
      css.includes('filter: none !important') && css.includes('mix-blend-mode: normal !important'),
      `${name} must include filter: none !important and mix-blend-mode: normal !important`
    );
    assert.ok(
      css.includes('forced-color-adjust: none !important'),
      `${name} must include forced-color-adjust: none !important for OS High Contrast protection`
    );
    assert.ok(
      css.includes('img') && css.includes('video') && css.includes('canvas') && css.includes('picture'),
      `${name} media preservation selector must target img, video, canvas, picture`
    );
    assert.ok(
      css.includes('.qf-media-image') || css.includes('.avatar-img'),
      `${name} must include .qf-media-image or .avatar-img preservation`
    );
  }
});

test('T5. Zero-Dependency Anti-Flash Hydration Script in HTML Files', () => {
  const desktopHtml = readFileSync(join(projectRoot, 'apps/desktop-web/index.html'), 'utf8');
  const mobileHtml = readFileSync(join(projectRoot, 'apps/mobile-web/index.html'), 'utf8');

  for (const [name, html] of [['desktop-web index.html', desktopHtml], ['mobile-web index.html', mobileHtml]]) {
    const headMatch = html.match(/<head[\s\S]*?<\/head>/i);
    assert.ok(headMatch, `${name} must contain <head> section`);
    const headContent = headMatch[0];

    assert.ok(
      headContent.includes('mcq.settings.preferences.v2:'),
      `${name} inline script must reference "mcq.settings.preferences.v2:" prefix`
    );
    assert.ok(
      headContent.includes('prefers-color-scheme: dark'),
      `${name} inline script must evaluate matchMedia('(prefers-color-scheme: dark)')`
    );
    assert.ok(
      headContent.includes('data-theme') && headContent.includes('data-resolved-theme'),
      `${name} inline script must set data-theme and data-resolved-theme attributes`
    );
    assert.ok(
      headContent.includes('colorScheme') || headContent.includes('color-scheme'),
      `${name} inline script must configure colorScheme`
    );
  }
});

test('T6. Mobile Theme Token Aliasing Completeness', () => {
  const mobileCss = readFileSync(join(projectRoot, 'apps/mobile-web/src/styles/theme.css'), 'utf8');
  assert.ok(mobileCss.includes('--bg-base: var(--color-bg'), 'Mobile CSS must alias --bg-base to --color-bg');
  assert.ok(mobileCss.includes('--color-accent: var(--color-primary'), 'Mobile CSS must alias --color-accent to --color-primary');
  assert.ok(mobileCss.includes('--color-text: var(--color-text'), 'Mobile CSS must alias --color-text to --color-text');
  assert.ok(mobileCss.includes('--color-border: var(--color-border'), 'Mobile CSS must alias --color-border to --color-border');
});

test('T7. System Theme Dynamic Resolution and Legacy Normalization', () => {
  assert.equal(resolveTheme('system', true), 'black', 'System theme with dark mode active resolves to "black"');
  assert.equal(resolveTheme('system', false), 'light', 'System theme with light mode active resolves to "light"');
  assert.equal(resolveTheme('dark', true), 'black', 'Legacy "dark" normalizes to "black"');
  assert.equal(resolveTheme('oled', true), 'black', 'Legacy "oled" normalizes to "black"');
  assert.equal(resolveTheme('unknown', false), 'black', 'Unrecognized theme safely defaults to "black"');
});

test('T8. Emil Kowalski Motion Token Duration Standards (<= 300ms)', () => {
  const durations = foundationTokens.motion.durations;
  for (const [key, value] of Object.entries(durations)) {
    const ms = parseInt(value, 10);
    assert.ok(
      !isNaN(ms) && ms <= 300,
      `Motion duration "${key}" (${value}) must be <= 300ms per craft guidelines`
    );
  }
});

test('T9. Standard Z-Index Layer Ordering', () => {
  const z = foundationTokens.zIndex;
  assert.ok(z.dropdown < z.sticky, 'dropdown < sticky');
  assert.ok(z.sticky < z.modalBackdrop, 'sticky < modalBackdrop');
  assert.ok(z.modalBackdrop < z.modal, 'modalBackdrop < modal');
  assert.ok(z.modal < z.popover, 'modal < popover');
  assert.ok(z.popover < z.tooltip, 'popover < tooltip');
  assert.ok(z.tooltip < z.toast, 'tooltip < toast');
});
