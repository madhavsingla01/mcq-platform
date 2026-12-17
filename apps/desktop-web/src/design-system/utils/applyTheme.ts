/**
 * DOM Theme Custom Property Applicator
 * Directly writes CSS variables to document.documentElement.style,
 * updates data-theme attribute, toggles theme classes, and synchronizes
 * <meta name="theme-color"> and <meta name="color-scheme">.
 */

import type { ResolvedTheme, SemanticColors } from '../tokens/semantic';
import { semanticThemes } from '../tokens/semantic';
import { foundationTokens } from '../tokens/foundation';
import { componentTokens } from '../tokens/components';

let themeFrame: number | undefined;
let releaseFrame: number | undefined;

export function resolveTheme(
  theme: string | null | undefined,
  isSystemDark = true
): ResolvedTheme {
  if (!theme) return 'black';
  const clean = theme.trim().toLowerCase();
  if (clean === 'system') {
    return isSystemDark ? 'black' : 'light';
  }
  if (clean === 'dark' || clean === 'oled') return 'black';
  if (clean === 'light') return 'light';
  if (clean === 'midnight') return 'midnight';
  if (clean === 'high-contrast' || clean === 'highcontrast') return 'high-contrast';
  return 'black';
}

export function applyTheme(
  resolvedTheme: ResolvedTheme,
  customOverrides?: Partial<SemanticColors> | null,
  followsSystem = false,
): void {
  if (typeof document === 'undefined') return;

  const themeData = semanticThemes[resolvedTheme] ?? semanticThemes.black;
  const colors: SemanticColors = {
    ...themeData.colors,
    ...(customOverrides || {}),
  };
  const isDark = themeData.isDark;
  const root = document.documentElement;
  const paletteChanged = root.dataset.resolvedTheme !== resolvedTheme;
  if (paletteChanged) root.dataset.themeChanging = 'true';

  // 1. Data Attributes
  root.setAttribute('data-theme', resolvedTheme);
  root.setAttribute('data-resolved-theme', resolvedTheme);

  // 2. ClassList synchronization
  root.classList.toggle('dark', isDark);
  root.classList.toggle('light', !isDark);
  root.classList.toggle('oled', resolvedTheme === 'black');
  root.classList.toggle('theme-black', resolvedTheme === 'black');
  root.classList.toggle('theme-light', resolvedTheme === 'light');
  root.classList.toggle('theme-midnight', resolvedTheme === 'midnight');
  root.classList.toggle('theme-high-contrast', resolvedTheme === 'high-contrast');

  // 3. Native Color Scheme
  const colorScheme = followsSystem ? 'light dark' : isDark ? 'dark' : 'light';
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', colorScheme);
  root.style.colorScheme = colorScheme;

  // 4. Inject Canonical Semantic Variables
  const style = root.style;
  // Repeated preference synchronization must not rewrite the whole palette.
  const setVariable = (name: string, value: string): void => {
    if (style.getPropertyValue(name) !== value) style.setProperty(name, value);
  };
  setVariable('--color-bg', colors.bg);
  setVariable('--color-background', colors.bg);
  setVariable('--color-surface', colors.surface);
  setVariable('--color-card', colors.card);
  setVariable('--color-surface-alt', colors.surfaceAlt);
  setVariable('--color-surface-hover', colors.surfaceHover);

  setVariable('--color-border', colors.border);
  setVariable('--color-border-light', colors.borderLight);
  setVariable('--color-border-subtle', colors.borderLight);
  setVariable('--color-border-strong', colors.borderStrong);
  setVariable('--color-border-focus', colors.borderFocus);

  setVariable('--color-text', colors.text);
  setVariable('--color-text-secondary', colors.textSecondary);
  setVariable('--color-text-muted', colors.textMuted);
  setVariable('--color-text-primary', colors.text);
  setVariable('--color-text-inverse', colors.textInverse);

  setVariable('--color-primary', colors.primary);
  setVariable('--color-primary-hover', colors.primaryHover);
  setVariable('--color-primary-light', colors.primaryLight);
  setVariable('--color-primary-foreground', colors.primaryForeground);
  setVariable('--color-navigation-selected', isDark ? colors.primary : colors.primaryHover);
  setVariable('--color-active-highlight', colors.activeHighlight);

  setVariable('--color-success', colors.success);
  setVariable('--color-success-light', colors.successLight);
  setVariable('--color-warning', colors.warning);
  setVariable('--color-warning-light', colors.warningLight);
  setVariable('--color-danger', colors.danger);
  setVariable('--color-danger-light', colors.dangerLight);
  setVariable('--color-info', colors.info);
  setVariable('--color-info-light', colors.infoLight);

  // 5. Desktop Backward Compatibility Aliases
  setVariable('--bg-primary', colors.bg);
  setVariable('--bg-surface', colors.surface);
  setVariable('--bg-card', colors.card);
  setVariable('--bg-elevated', colors.surfaceAlt);
  setVariable('--border-default', colors.border);
  setVariable('--border-subtle', colors.borderLight);
  setVariable('--border-strong', colors.borderStrong);
  setVariable('--text-primary', colors.text);
  setVariable('--text-secondary', colors.textSecondary);
  setVariable('--text-muted', colors.textMuted);
  setVariable('--text-inverse', colors.textInverse);
  setVariable('--accent-primary', colors.primary);
  setVariable('--accent-hover', colors.primaryHover);
  setVariable('--accent-light', colors.primaryLight);
  setVariable('--success', colors.success);
  setVariable('--warning', colors.warning);
  setVariable('--error', colors.danger);
  setVariable('--info', colors.info);

  // 6. Mobile Backward Compatibility Aliases
  setVariable('--bg-base', colors.bg);
  setVariable('--color-accent', colors.primary);
  setVariable('--color-accent-hover', colors.primaryHover);
  setVariable('--color-accent-subtle', colors.primaryLight);
  setVariable('--color-text-dim', colors.textMuted);

  // 7. Z-Index Standard Hierarchy
  setVariable('--z-dropdown', String(foundationTokens.zIndex.dropdown));
  setVariable('--z-sticky', String(foundationTokens.zIndex.sticky));
  setVariable('--z-modal-backdrop', String(foundationTokens.zIndex.modalBackdrop));
  setVariable('--z-modal', String(foundationTokens.zIndex.modal));
  setVariable('--z-popover', String(foundationTokens.zIndex.popover));
  setVariable('--z-tooltip', String(foundationTokens.zIndex.tooltip));
  setVariable('--z-toast', String(foundationTokens.zIndex.toast));

  setVariable('--color-text-inverse', colors.textInverse);
  setVariable('--switch-active-thumb', colors.primaryForeground);
  setVariable('--color-modal-backdrop', 'rgba(0, 0, 0, 0.72)');
  const kebab = (name: string) => name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
  for (const [name, value] of Object.entries(foundationTokens.radii)) setVariable(`--radius-${name}`, value);
  for (const [name, value] of Object.entries(foundationTokens.spacing)) {
    if (/^\d+$/.test(name)) setVariable(`--space-${name}`, value);
  }
  for (const [name, value] of Object.entries(foundationTokens.typography.fontSize)) setVariable(`--font-size-${name}`, value);
  for (const [name, value] of Object.entries(foundationTokens.motion.durations)) setVariable(`--duration-${name}`, value);
  for (const [name, value] of Object.entries(foundationTokens.motion.easings)) setVariable(`--${kebab(name)}`, value);
  for (const [component, values] of Object.entries(componentTokens)) {
    for (const [name, value] of Object.entries(values)) setVariable(`--${component}-${kebab(name)}`, String(value));
  }
  setVariable('--content-max-width', foundationTokens.spacing.contentMaxWidth);
  setVariable('--button-height', foundationTokens.spacing.buttonHeight);
  setVariable('--button-height-primary', foundationTokens.spacing.buttonHeightPrimary);
  setVariable('--input-height', foundationTokens.spacing.inputHeight);
  setVariable('--icon-sm', foundationTokens.spacing.iconSm);
  setVariable('--icon-md', foundationTokens.spacing.iconMd);
  setVariable('--icon-lg', foundationTokens.spacing.iconLg);
  setVariable('--border-width', resolvedTheme === 'high-contrast' ? '2px' : '1px');
  setVariable('--material-acrylic', `color-mix(in srgb, ${colors.surface} 92%, transparent)`);
  setVariable('--material-acrylic-thick', colors.surfaceAlt);
  setVariable('--material-acrylic-subtle', colors.surfaceHover);
  setVariable('--material-border-rim', colors.borderStrong);
  setVariable('--material-border-subtle', colors.borderLight);
  setVariable('--material-card-shadow', isDark ? foundationTokens.materials.cardShadow : '0 2px 12px rgb(0 0 0 / .06)');
  setVariable('--material-floating-shadow', isDark ? foundationTokens.materials.floatingShadow : '0 12px 32px rgb(0 0 0 / .12)');

  // 8. Sync Meta Theme Color in <head>
  const metaThemeColor = document.querySelector('meta[name="theme-color"]:not([media])') || document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.setAttribute('content', colors.bg);
  }
  // Legacy color transitions otherwise retain white text briefly on a new light surface.
  // Change the whole palette together, then restore normal interaction transitions.
  if (paletteChanged) {
    if (typeof window.requestAnimationFrame === 'function') {
      if (themeFrame !== undefined) window.cancelAnimationFrame(themeFrame);
      if (releaseFrame !== undefined) window.cancelAnimationFrame(releaseFrame);
      themeFrame = window.requestAnimationFrame(() => {
        releaseFrame = window.requestAnimationFrame(() => {
          delete root.dataset.themeChanging;
          themeFrame = undefined;
          releaseFrame = undefined;
        });
      });
    } else delete root.dataset.themeChanging;
  }
}
