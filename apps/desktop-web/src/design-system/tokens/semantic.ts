/**
 * QuizFocus Semantic Tokens (Tier 2)
 * Role-based tokens for backgrounds, surfaces, text, borders, accents,
 * and status across all five supported themes.
 */

import { foundationTokens } from './foundation';

export type ThemeName = 'black' | 'light' | 'midnight' | 'high-contrast' | 'system';
export type ResolvedTheme = 'black' | 'light' | 'midnight' | 'high-contrast';

export interface SemanticColors {
  // Canonical token names
  bg: string;
  surface: string;
  card: string;
  surfaceAlt: string;
  surfaceHover: string;

  border: string;
  borderLight: string;
  borderStrong: string;
  borderFocus: string;

  text: string;
  textSecondary: string;
  textMuted: string;
  textInverse: string;

  primary: string;
  primaryHover: string;
  primaryLight: string;
  primaryForeground: string;
  activeHighlight: string;

  success: string;
  successLight: string;
  warning: string;
  warningLight: string;
  danger: string;
  dangerLight: string;
  info: string;
  infoLight: string;

  // Compatibility aliases
  bgCanvas: string;
  bgSurface: string;
  bgCard: string;
  bgSurfaceAlt: string;
  bgSurfaceHover: string;
  borderDefault: string;
  borderSubtle: string;
  textPrimary: string;
}

export interface SemanticTheme {
  name: ThemeName;
  displayName: string;
  isDark: boolean;
  colors: SemanticColors;
  radii: typeof foundationTokens.radii;
  motion: typeof foundationTokens.motion;
  spacing: typeof foundationTokens.spacing;
  zIndex: typeof foundationTokens.zIndex;
}

function createSemanticColors(spec: {
  bg: string;
  surface: string;
  card: string;
  surfaceAlt: string;
  surfaceHover: string;
  border: string;
  borderLight: string;
  borderStrong: string;
  borderFocus: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  textInverse: string;
  primary: string;
  primaryHover: string;
  primaryLight: string;
  primaryForeground: string;
  activeHighlight: string;
  success: string;
  successLight: string;
  warning: string;
  warningLight: string;
  danger: string;
  dangerLight: string;
  info: string;
  infoLight: string;
}): SemanticColors {
  return {
    ...spec,
    bgCanvas: spec.bg,
    bgSurface: spec.surface,
    bgCard: spec.card,
    bgSurfaceAlt: spec.surfaceAlt,
    bgSurfaceHover: spec.surfaceHover,
    borderDefault: spec.border,
    borderSubtle: spec.borderLight,
    textPrimary: spec.text,
  };
}

export const blackTheme: SemanticTheme = {
  name: 'black',
  displayName: 'Black (Default)',
  isDark: true,
  colors: createSemanticColors({
    bg: '#000000',
    surface: '#111111',
    card: '#111111',
    surfaceAlt: '#181818',
    surfaceHover: 'rgba(255, 255, 255, 0.04)',

    border: 'rgba(255, 255, 255, 0.08)',
    borderLight: 'rgba(255, 255, 255, 0.05)',
    borderStrong: '#27272A',
    borderFocus: '#FF4500',

    text: '#FFFFFF',
    textSecondary: '#A1A1AA',
    textMuted: '#94949E',
    textInverse: '#000000',

    primary: '#FF4500',
    primaryHover: '#FF5714',
    primaryLight: 'rgba(255, 69, 0, 0.12)',
    primaryForeground: '#000000',
    activeHighlight: '#FF4500',

    success: '#22C55E',
    successLight: 'rgba(34, 197, 94, 0.12)',
    warning: '#F59E0B',
    warningLight: 'rgba(245, 158, 11, 0.12)',
    danger: '#EF4444',
    dangerLight: 'rgba(239, 68, 68, 0.12)',
    info: '#FF4500',
    infoLight: 'rgba(255, 69, 0, 0.12)',
  }),
  radii: foundationTokens.radii,
  motion: foundationTokens.motion,
  spacing: foundationTokens.spacing,
  zIndex: foundationTokens.zIndex,
};

export const lightTheme: SemanticTheme = {
  name: 'light',
  displayName: 'Light',
  isDark: false,
  colors: createSemanticColors({
    bg: '#F8F9FA',
    surface: '#FFFFFF',
    card: '#FFFFFF',
    surfaceAlt: '#F1F3F5',
    surfaceHover: '#EBEBF0',

    border: '#E5E7EB',
    borderLight: '#F3F4F6',
    borderStrong: '#9CA3AF',
    borderFocus: '#C73A00',

    text: '#111827',
    textSecondary: '#4B5563',
    textMuted: '#596273',
    textInverse: '#FFFFFF',

    primary: '#C73A00', // WCAG AA 5.21:1 on #FFFFFF, 4.94:1 on #F8F9FA
    primaryHover: '#A83100',
    primaryLight: 'rgba(199, 58, 0, 0.10)',
    primaryForeground: '#FFFFFF',
    activeHighlight: '#C73A00',

    success: '#15803D',
    successLight: 'rgba(22, 163, 74, 0.10)',
    warning: '#925D00',
    warningLight: 'rgba(217, 119, 6, 0.10)',
    danger: '#DC2626',
    dangerLight: 'rgba(220, 38, 38, 0.10)',
    info: '#2563EB',
    infoLight: 'rgba(37, 99, 235, 0.10)',
  }),
  radii: foundationTokens.radii,
  motion: foundationTokens.motion,
  spacing: foundationTokens.spacing,
  zIndex: foundationTokens.zIndex,
};

export const midnightTheme: SemanticTheme = {
  name: 'midnight',
  displayName: 'Midnight',
  isDark: true,
  colors: createSemanticColors({
    bg: '#0B0F19',
    surface: '#161B26',
    card: '#161B26',
    surfaceAlt: '#1E2638',
    surfaceHover: 'rgba(255, 255, 255, 0.05)',

    border: '#1E293B',
    borderLight: '#0F172A',
    borderStrong: '#334155',
    borderFocus: '#38BDF8',

    text: '#F1F5F9',
    textSecondary: '#94A3B8',
    textMuted: '#94A3B8',
    textInverse: '#0F172A',

    primary: '#38BDF8',
    primaryHover: '#0EA5E9',
    primaryLight: 'rgba(56, 189, 248, 0.12)',
    primaryForeground: '#0F172A',
    activeHighlight: '#38BDF8',

    success: '#34D399',
    successLight: 'rgba(52, 211, 153, 0.12)',
    warning: '#FBBF24',
    warningLight: 'rgba(251, 191, 36, 0.12)',
    danger: '#F87171',
    dangerLight: 'rgba(248, 113, 113, 0.12)',
    info: '#38BDF8',
    infoLight: 'rgba(56, 189, 248, 0.12)',
  }),
  radii: foundationTokens.radii,
  motion: foundationTokens.motion,
  spacing: foundationTokens.spacing,
  zIndex: foundationTokens.zIndex,
};

export const highContrastTheme: SemanticTheme = {
  name: 'high-contrast',
  displayName: 'High Contrast',
  isDark: true,
  colors: createSemanticColors({
    bg: '#000000',
    surface: '#000000',
    card: '#000000',
    surfaceAlt: '#0D0D0D',
    surfaceHover: '#1A1A1A',

    border: '#FFFFFF',
    borderLight: '#FFFFFF',
    borderStrong: '#FFFF00',
    borderFocus: '#FFFF00',

    text: '#FFFFFF',
    textSecondary: '#E2E8F0',
    textMuted: '#CBD5E1',
    textInverse: '#000000',

    primary: '#FFFF00',
    primaryHover: '#FFFF33',
    primaryLight: 'rgba(255, 255, 0, 0.20)',
    primaryForeground: '#000000',
    activeHighlight: '#FFFF00',

    success: '#00FF66',
    successLight: 'rgba(0, 255, 102, 0.20)',
    warning: '#FFCC00',
    warningLight: 'rgba(255, 204, 0, 0.20)',
    danger: '#FF3333',
    dangerLight: 'rgba(255, 51, 51, 0.20)',
    info: '#33CCFF',
    infoLight: 'rgba(51, 204, 255, 0.20)',
  }),
  radii: foundationTokens.radii,
  motion: foundationTokens.motion,
  spacing: foundationTokens.spacing,
  zIndex: foundationTokens.zIndex,
};

export const systemTheme: SemanticTheme = {
  name: 'system',
  displayName: 'System (Dynamic)',
  isDark: true,
  colors: blackTheme.colors,
  radii: foundationTokens.radii,
  motion: foundationTokens.motion,
  spacing: foundationTokens.spacing,
  zIndex: foundationTokens.zIndex,
};

export const semanticThemes: Record<ThemeName, SemanticTheme> = {
  black: blackTheme,
  light: lightTheme,
  midnight: midnightTheme,
  'high-contrast': highContrastTheme,
  system: systemTheme,
};
