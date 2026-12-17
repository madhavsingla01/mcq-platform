/**
 * WCAG AA Contrast Calculation Utility
 * sRGB ratios for supported theme tokens, not a rendered-page accessibility audit.
 */

import type { SemanticTheme } from '../tokens/semantic';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface ContrastCheckResult {
  fgName: string;
  bgName: string;
  fgColor: string;
  bgColor: string;
  ratio: number;
  passesNormal: boolean;
  passesLarge: boolean;
}

export interface ThemeContrastAuditResult {
  theme: string;
  compliant: boolean;
  checks: ContrastCheckResult[];
}

interface RGBA extends RGB { alpha: number }

const clamp = (value: number, max = 1): number => Math.min(max, Math.max(0, value));

/** Closed sRGB grammar matching personal theme colors; unresolved CSS is not black. */
function parseRgba(color: string): RGBA | undefined {
  const value = color.trim().toLowerCase();
  if (value === 'transparent') return { r: 0, g: 0, b: 0, alpha: 0 };
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(value)) {
    const hex = value.length <= 5 ? [...value.slice(1)].map(char => char.repeat(2)).join('') : value.slice(1);
    return {
      r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16),
      alpha: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
    };
  }
  const match = /^(rgba?|hsla?)\(([^()]*)\)$/.exec(value);
  const name = match?.[1], body = match?.[2];
  if (!name || body === undefined) return undefined;
  const commas = body.includes(',');
  if (commas && body.includes('/')) return undefined;
  const parts = commas ? body.split(',').map(part => part.trim()) : body.replace('/', ' / ').trim().split(/\s+/);
  const channels = parts.filter(part => part !== '/');
  if (channels.length !== 3 && channels.length !== 4) return undefined;
  if (!commas && (channels.length === 4 ? parts.length !== 5 || parts[3] !== '/' : parts.includes('/'))) return undefined;
  if (!channels.every(part => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(part) && Number.isFinite(Number(part.replace('%', ''))))) return undefined;
  const [first, second, third, opacity] = channels;
  if (first === undefined || second === undefined || third === undefined) return undefined;
  const number = (part: string): number => Number(part.replace('%', ''));
  const alpha = opacity === undefined ? 1 : clamp(number(opacity) / (opacity.endsWith('%') ? 100 : 1));
  if (name.startsWith('rgb')) {
    if (commas && [first, second, third].some(part => part.endsWith('%') !== first.endsWith('%'))) return undefined;
    const channel = (part: string): number => clamp(number(part) / (part.endsWith('%') ? 100 : 255)) * 255;
    return { r: channel(first), g: channel(second), b: channel(third), alpha };
  }
  if (first.endsWith('%') || !second.endsWith('%') || !third.endsWith('%')) return undefined;
  const hue = ((number(first) % 360) + 360) % 360 / 30;
  const saturation = clamp(number(second) / 100), lightness = clamp(number(third) / 100);
  const amplitude = saturation * Math.min(lightness, 1 - lightness);
  const channel = (offset: number): number => {
    const position = (offset + hue) % 12;
    return 255 * (lightness - amplitude * Math.max(-1, Math.min(position - 3, 9 - position, 1)));
  };
  return { r: channel(0), g: channel(8), b: channel(4), alpha };
}

/** Legacy RGB-only accessor; contrast decisions use the strict alpha-aware parser. */
export function parseColor(color: string): RGB {
  const rgba = parseRgba(color);
  return rgba ? { r: rgba.r, g: rgba.g, b: rgba.b } : { r: 0, g: 0, b: 0 };
}

export function getRelativeLuminance(color: string | RGB): number {
  const rgb = typeof color === 'string' ? parseRgba(color) : color;
  if (!rgb || ('alpha' in rgb && rgb.alpha !== 1)) return Number.NaN;
  const transform = (val: number): number => {
    const s = val / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * transform(rgb.r) + 0.7152 * transform(rgb.g) + 0.0722 * transform(rgb.b);
}

function composite(foreground: RGBA, background: RGB): RGB {
  const channel = (front: number, back: number): number => front * foreground.alpha + back * (1 - foreground.alpha);
  return { r: channel(foreground.r, background.r), g: channel(foreground.g, background.g), b: channel(foreground.b, background.b) };
}

/** Unrounded ratio; NaN means an unsupported color or an unknown underlying canvas. */
export function calculateContrastRatio(fg: string, bg: string, backdrop?: string): number {
  const foreground = parseRgba(fg), background = parseRgba(bg);
  if (!foreground || !background) return Number.NaN;
  let paintedBackground: RGB = background;
  if (background.alpha !== 1) {
    const canvas = backdrop === undefined ? undefined : parseRgba(backdrop);
    if (!canvas || canvas.alpha !== 1) return Number.NaN;
    paintedBackground = composite(background, canvas);
  }
  const l1 = getRelativeLuminance(composite(foreground, paintedBackground));
  const l2 = getRelativeLuminance(paintedBackground);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export const getContrastRatio = calculateContrastRatio;

export function meetsWcagAA(fg: string, bg: string, isLargeText = false, backdrop?: string): boolean {
  const ratio = calculateContrastRatio(fg, bg, backdrop);
  return Number.isFinite(ratio) && ratio >= (isLargeText ? 3 : 4.5);
}

export const isWcagAaCompliant = meetsWcagAA;

export function formatContrastRatio(ratio: number): string {
  return Number.isFinite(ratio) ? `${ratio.toFixed(1)}:1` : 'Not measurable';
}

export function auditThemeContrast(theme: SemanticTheme): ThemeContrastAuditResult {
  const checks: ContrastCheckResult[] = [
    {
      fgName: 'textPrimary',
      bgName: 'bgCanvas',
      fgColor: theme.colors.textPrimary,
      bgColor: theme.colors.bgCanvas,
      ratio: calculateContrastRatio(theme.colors.textPrimary, theme.colors.bgCanvas),
      passesNormal: meetsWcagAA(theme.colors.textPrimary, theme.colors.bgCanvas, false),
      passesLarge: meetsWcagAA(theme.colors.textPrimary, theme.colors.bgCanvas, true),
    },
    {
      fgName: 'textPrimary',
      bgName: 'bgSurface',
      fgColor: theme.colors.textPrimary,
      bgColor: theme.colors.bgSurface,
      ratio: calculateContrastRatio(theme.colors.textPrimary, theme.colors.bgSurface, theme.colors.bgCanvas),
      passesNormal: meetsWcagAA(theme.colors.textPrimary, theme.colors.bgSurface, false, theme.colors.bgCanvas),
      passesLarge: meetsWcagAA(theme.colors.textPrimary, theme.colors.bgSurface, true, theme.colors.bgCanvas),
    },
    {
      fgName: 'textSecondary',
      bgName: 'bgCanvas',
      fgColor: theme.colors.textSecondary,
      bgColor: theme.colors.bgCanvas,
      ratio: calculateContrastRatio(theme.colors.textSecondary, theme.colors.bgCanvas),
      passesNormal: meetsWcagAA(theme.colors.textSecondary, theme.colors.bgCanvas, false),
      passesLarge: meetsWcagAA(theme.colors.textSecondary, theme.colors.bgCanvas, true),
    },
    {
      fgName: 'primaryForeground',
      bgName: 'primary',
      fgColor: theme.colors.primaryForeground,
      bgColor: theme.colors.primary,
      ratio: calculateContrastRatio(theme.colors.primaryForeground, theme.colors.primary, theme.colors.bgCanvas),
      passesNormal: meetsWcagAA(theme.colors.primaryForeground, theme.colors.primary, false, theme.colors.bgCanvas),
      passesLarge: meetsWcagAA(theme.colors.primaryForeground, theme.colors.primary, true, theme.colors.bgCanvas),
    },
  ];

  const compliant = checks.every((c) => c.passesNormal);

  return {
    theme: theme.name,
    compliant,
    checks,
  };
}
