/**
 * QuizFocus Foundation Tokens (Tier 1)
 * Raw physical tokens: color palettes, 8-pt spacing, G2 squircle radii,
 * typography, Emil Kowalski motion standards, and standardized z-index layers.
 */

export const rawColors = {
  black: {
    pure: '#000000',
    elevated1: '#050505',
    elevated2: '#08080A',
    surface1: '#0B0B0E',
    surface2: '#101012',
    surface3: '#111111',
    surface4: '#121214',
    surface5: '#181818',
    surface6: '#18181B',
    hover: 'rgba(255, 255, 255, 0.04)',
    borderSubtle: 'rgba(255, 255, 255, 0.05)',
    borderDefault: 'rgba(255, 255, 255, 0.08)',
    borderStrong: '#27272A',
  },
  slate: {
    50: '#F8F9FA',
    100: '#F1F3F5',
    200: '#E5E7EB',
    300: '#D4D4D8',
    400: '#9CA3AF',
    500: '#71717A',
    600: '#52525B',
    700: '#3F3F46',
    800: '#27272A',
    900: '#18181B',
    950: '#111827',
  },
  orange: {
    primary: '#FF4500',
    hover: '#FF5714',
    light: 'rgba(255, 69, 0, 0.12)',
    border: 'rgba(255, 69, 0, 0.40)',
    accessibleLight: '#E03E00', // WCAG AA 4.54:1 compliant against #F8F9FA
    accessibleDark: '#C73A00',
  },
  midnight: {
    canvas: '#0B0F19',
    surface: '#161B26',
    surfaceElevated: '#1E2638',
    border: '#1E293B',
    borderSubtle: '#0F172A',
    borderStrong: '#334155',
    accent: '#38BDF8',
    accentHover: '#0EA5E9',
    accentLight: 'rgba(56, 189, 248, 0.12)',
    accentForeground: '#0F172A',
    text: '#F1F5F9',
    textSecondary: '#94A3B8',
    textMuted: '#64748B',
  },
  highContrast: {
    canvas: '#000000',
    surface: '#000000',
    surfaceElevated: '#0D0D0D',
    border: '#FFFFFF',
    borderStrong: '#FFFF00',
    accent: '#FFFF00',
    accentHover: '#FFFF33',
    accentLight: 'rgba(255, 255, 0, 0.20)',
    accentForeground: '#000000',
    text: '#FFFFFF',
    textSecondary: '#E2E8F0',
    textMuted: '#CBD5E1',
  },
  status: {
    success: '#22C55E',
    successLight: 'rgba(34, 197, 94, 0.12)',
    successAccessible: '#16A34A',
    warning: '#F59E0B',
    warningLight: 'rgba(245, 158, 11, 0.12)',
    warningAccessible: '#D97706',
    danger: '#EF4444',
    dangerLight: 'rgba(239, 68, 68, 0.12)',
    dangerAccessible: '#DC2626',
    info: '#3B82F6',
    infoLight: 'rgba(59, 130, 246, 0.12)',
    infoAccessible: '#2563EB',
  },
} as const;

export const spacing = {
  1: '4px',
  2: '8px',
  3: '12px',
  4: '16px',
  5: '20px',
  6: '24px',
  8: '32px',
  10: '40px',
  12: '48px',
  16: '64px',
  contentMaxWidth: '1200px',
  pagePaddingDesktop: '32px',
  pagePaddingTablet: '24px',
  pagePaddingMobile: '16px',
  cardPaddingDesktop: '24px',
  cardPaddingTablet: '20px',
  cardPaddingMobile: '16px',
  buttonHeight: '40px',
  buttonHeightPrimary: '44px',
  inputHeight: '44px',
  iconSm: '16px',
  iconMd: '20px',
  iconLg: '24px',
} as const;

export const radii = {
  xs: '4px',
  sm: '6px',
  control: '8px',       // Buttons, Inputs, Selects, Badges, Tabs
  md: '10px',           // Compact Cards, Dropdowns
  container: '14px',    // Standard Cards, Panels, Drawers, Toasts
  lg: '16px',           // Modals, Sheets
  xl: '20px',           // Elevated Panels, Hero Cards
  card: '20px',         // Marketplace & Feature Cards
  '2xl': '24px',        // Major Dialogs
  sheet: '28px',        // Mobile Bottom Sheets
  full: '9999px',       // Avatars, Pills, Round Indicators
} as const;

export const typography = {
  fontFamily: {
    sans: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "SF Pro", "Inter", system-ui, sans-serif',
    mono: '"JetBrains Mono", Menlo, Monaco, Consolas, monospace',
  },
  fontSize: {
    xs: '12px',
    sm: '13px',
    base: '16px',       // Minimum 16px to prevent iOS Safari auto-zoom
    md: '16px',
    lg: '18px',
    xl: '20px',
    '2xl': '24px',
    '3xl': '30px',
    '4xl': '36px',
  },
  fontWeight: {
    regular: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
    heavy: 750,
  },
  lineHeight: {
    tight: 1.1,
    snug: 1.25,
    normal: 1.5,
    relaxed: 1.6,
  },
} as const;

export const motion = {
  easings: {
    easeOut: 'cubic-bezier(0.23, 1, 0.32, 1)',      // Strong, snappy ease-out for UI elements
    easeInOut: 'cubic-bezier(0.77, 0, 0.175, 1)',  // Natural on-screen movement
    easeDrawer: 'cubic-bezier(0.32, 0.72, 0, 1)',   // iOS-like drawer & sheet curve
    easeSpring: 'cubic-bezier(0.175, 0.885, 0.32, 1.15)', // Controlled subtle overshoot
  },
  durations: {
    tap: '120ms',
    fast: '150ms',
    popover: '180ms',
    modal: '240ms',
    sheet: '280ms',
    drawer: '300ms',
  },
} as const;

export const zIndex = {
  dropdown: 1000,
  sticky: 1100,
  modalBackdrop: 1200,
  modal: 1300,
  popover: 1400,
  tooltip: 1500,
  toast: 1600,
} as const;

export const materials = {
  acrylic: 'rgba(8, 8, 10, 0.72)',
  acrylicThick: 'rgba(14, 14, 18, 0.85)',
  acrylicSubtle: 'rgba(255, 255, 255, 0.04)',
  blur: 'blur(20px) saturate(180%)',
  blurHeavy: 'blur(28px) saturate(190%)',
  borderRim: 'rgba(255, 255, 255, 0.12)',
  borderSubtle: 'rgba(255, 255, 255, 0.06)',
  specular: 'inset 0 1px 0 rgba(255, 255, 255, 0.14)',
  cardShadow: '0 4px 24px -1px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
  floatingShadow: '0 20px 48px -4px rgba(0, 0, 0, 0.75), 0 0 0 1px rgba(255, 255, 255, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.15)',
} as const;

export const foundationTokens = {
  rawColors,
  spacing,
  radii,
  typography,
  motion,
  zIndex,
  materials,
};
