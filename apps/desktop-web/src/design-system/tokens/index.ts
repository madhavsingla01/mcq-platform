/**
 * QuizFocus Design Token Registry Export
 */

import type { ThemeName, ResolvedTheme, SemanticColors, SemanticTheme } from './semantic';
import { semanticThemes } from './semantic';
import { foundationTokens } from './foundation';
import { componentTokens } from './components';

export type { ThemeName, ResolvedTheme, SemanticColors, SemanticTheme };
export { foundationTokens } from './foundation';
export { semanticThemes, blackTheme, lightTheme, midnightTheme, highContrastTheme, systemTheme } from './semantic';
export { componentTokens } from './components';

export interface ThemeTokens {
  name: ThemeName;
  resolvedName: ResolvedTheme;
  displayName: string;
  isDark: boolean;
  colors: SemanticColors;
  spacing: typeof foundationTokens.spacing;
  radii: typeof foundationTokens.radii;
  typography: typeof foundationTokens.typography;
  motion: typeof foundationTokens.motion;
  zIndex: typeof foundationTokens.zIndex;
  materials: typeof foundationTokens.materials;
  components: typeof componentTokens;
}

export const DEFAULT_THEME: ThemeName = 'black';
export const THEME_NAMES: readonly ThemeName[] = ['black', 'light', 'midnight', 'high-contrast', 'system'];
export const RESOLVED_THEME_NAMES: readonly ResolvedTheme[] = ['black', 'light', 'midnight', 'high-contrast'];

// Export themes mapping satisfying contract tests and consumer styles
export const themes: Record<ThemeName, SemanticTheme> = semanticThemes;

export function normalizeLegacyTheme(theme: string | null | undefined): ThemeName {
  if (!theme) return 'black';
  const clean = theme.trim().toLowerCase();
  if (clean === 'dark' || clean === 'oled') return 'black';
  if (clean === 'light') return 'light';
  if (clean === 'midnight') return 'midnight';
  if (clean === 'high-contrast' || clean === 'highcontrast') return 'high-contrast';
  if (clean === 'system') return 'system';
  return 'black';
}

export function resolveThemeName(theme: ThemeName, isSystemDark = true): ResolvedTheme {
  if (theme === 'system') {
    return isSystemDark ? 'black' : 'light';
  }
  return theme;
}

export function getThemeTokens(themeName: ThemeName, isSystemDark = true): ThemeTokens {
  const normalized = normalizeLegacyTheme(themeName);
  const resolvedName = resolveThemeName(normalized, isSystemDark);
  const semantic = semanticThemes[resolvedName] ?? semanticThemes.black;

  return {
    name: normalized,
    resolvedName,
    displayName: semantic.displayName,
    isDark: semantic.isDark,
    colors: semantic.colors,
    spacing: foundationTokens.spacing,
    radii: foundationTokens.radii,
    typography: foundationTokens.typography,
    motion: foundationTokens.motion,
    zIndex: foundationTokens.zIndex,
    materials: foundationTokens.materials,
    components: componentTokens,
  };
}
