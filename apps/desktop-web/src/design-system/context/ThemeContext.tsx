/**
 * Global ThemeContext & ThemeProvider
 * Manages active theme state, system OS tracking, custom overrides,
 * DOM application, and bidirectional synchronization with settingsStore.
 */

import React, { createContext, useContext, useEffect, useLayoutEffect, useState, useMemo, useCallback } from 'react';
import type { ThemeName, ResolvedTheme, ThemeTokens, SemanticColors } from '../tokens';
import { getThemeTokens, normalizeLegacyTheme, resolveThemeName } from '../tokens';
import { applyTheme } from '../utils/applyTheme';
import { getSystemTheme, subscribeToSystemTheme } from './systemThemeListener';
import { useSettingsStore } from '../../store/settingsStore';
import { useUIStore } from '../../store/uiStore';
import { PersonalThemeCss, parsePersonalThemeCss } from '../../../../../contracts/v1/personal-theme';

export interface ThemeContextValue {
  theme: ThemeName;
  resolvedTheme: ResolvedTheme;
  isDark: boolean;
  setTheme: (theme: ThemeName) => void;
  tokens: ThemeTokens;
  customOverrides: Partial<SemanticColors> | null;
  setCustomOverrides: (overrides: Partial<SemanticColors> | null) => void;
  resetOverrides: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: React.ReactNode;
  defaultTheme?: ThemeName;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({
  children,
  defaultTheme = 'black',
}) => {
  // Read initial theme from settingsStore or fallback
  const storeTheme = useSettingsStore((s: { theme?: string }) => s.theme);
  const personalCss = useSettingsStore((s: { personalThemeCss?: string }) => s.personalThemeCss || '');
  const [theme, setThemeState] = useState<ThemeName>(() => {
    return normalizeLegacyTheme(storeTheme || defaultTheme);
  });

  const [isSystemDark, setIsSystemDark] = useState<boolean>(() => {
    return getSystemTheme() === 'dark';
  });

  const [customOverrides, setCustomOverridesState] = useState<Partial<SemanticColors> | null>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const stored = window.localStorage.getItem('mcq.theme.custom_overrides.v1');
        return stored ? JSON.parse(stored) : null;
      }
    } catch {
      // Ignore JSON parse or storage access errors
    }
    return null;
  });

  const appliedOverrides = useMemo(() => {
    const result = PersonalThemeCss.safeParse(personalCss);
    return { ...(result.success ? parsePersonalThemeCss(result.data) : {}), ...(customOverrides || {}) };
  }, [personalCss, customOverrides]);

  // Subscribe to OS preference changes
  useEffect(() => {
    const unsubscribe = subscribeToSystemTheme((dark) => {
      setIsSystemDark(dark);
    });
    return unsubscribe;
  }, []);

  // Sync state if settingsStore changes externally (e.g. server profile hydration)
  useEffect(() => {
    if (storeTheme) {
      const normalized = normalizeLegacyTheme(storeTheme);
      setThemeState((prev) => (prev !== normalized ? normalized : prev));
    }
  }, [storeTheme]);

  // Compute resolved theme and full tokens
  const resolvedTheme = useMemo(() => {
    return resolveThemeName(theme, isSystemDark);
  }, [theme, isSystemDark]);

  const tokens = useMemo(() => {
    const baseTokens = getThemeTokens(theme, isSystemDark);
    if (Object.keys(appliedOverrides).length) {
      return {
        ...baseTokens,
        colors: {
          ...baseTokens.colors,
          ...appliedOverrides,
        },
      };
    }
    return baseTokens;
  }, [theme, isSystemDark, appliedOverrides]);

  // Apply theme to DOM on every change
  useLayoutEffect(() => {
    document.documentElement.dataset.themeManaged = 'true';
    document.documentElement.dataset.themePreference = theme;
    applyTheme(resolvedTheme, appliedOverrides, theme === 'system');
    return () => { delete document.documentElement.dataset.themeManaged; };
  }, [theme, resolvedTheme, appliedOverrides]);

  // Theme switcher with persistence
  const setTheme = useCallback((nextTheme: ThemeName) => {
    const normalized = normalizeLegacyTheme(nextTheme);
    setThemeState(normalized);

    // Sync with settingsStore (triggers localStorage write & server sync)
    const settingsState: { updatePreference?: (k: string, v: unknown) => void } = useSettingsStore.getState();
    if (typeof settingsState.updatePreference === 'function') {
      settingsState.updatePreference('theme', normalized);
    }

    // Keep legacy uiStore synchronized
    const ui: { setTheme?: (t: string) => void } = useUIStore.getState();
    if (typeof ui.setTheme === 'function') {
      ui.setTheme(normalized);
    }
  }, []);

  const setCustomOverrides = useCallback((overrides: Partial<SemanticColors> | null) => {
    setCustomOverridesState(overrides);
  }, []);

  const resetOverrides = useCallback(() => {
    setCustomOverridesState(null);
  }, []);

  const value = useMemo<ThemeContextValue>(() => ({
    theme,
    resolvedTheme,
    isDark: tokens.isDark,
    setTheme,
    tokens,
    customOverrides,
    setCustomOverrides,
    resetOverrides,
  }), [theme, resolvedTheme, tokens, customOverrides, setTheme, setCustomOverrides, resetOverrides]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
