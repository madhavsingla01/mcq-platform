import { z } from 'zod';

export const PERSONAL_THEME_MAX_BYTES = 32768;
export const personalThemeTokens = {
  '--color-bg': 'bg', '--color-surface': 'surface', '--color-card': 'card', '--color-surface-alt': 'surfaceAlt',
  '--color-surface-hover': 'surfaceHover', '--color-border': 'border', '--color-border-light': 'borderLight',
  '--color-border-strong': 'borderStrong', '--color-border-focus': 'borderFocus', '--color-text': 'text',
  '--color-text-primary': 'text', '--color-text-secondary': 'textSecondary', '--color-text-muted': 'textMuted',
  '--color-text-inverse': 'textInverse', '--color-primary': 'primary', '--color-primary-hover': 'primaryHover',
  '--color-primary-light': 'primaryLight', '--color-primary-foreground': 'primaryForeground', '--color-active-highlight': 'activeHighlight',
  '--color-success': 'success', '--color-success-light': 'successLight', '--color-warning': 'warning',
  '--color-warning-light': 'warningLight', '--color-danger': 'danger', '--color-danger-light': 'dangerLight',
  '--color-info': 'info', '--color-info-light': 'infoLight',
} as const;
export type PersonalThemeColor = typeof personalThemeTokens[keyof typeof personalThemeTokens];

function validColor(value: string) {
  if (/^(?:#[\da-f]{3}|#[\da-f]{4}|#[\da-f]{6}|#[\da-f]{8}|transparent)$/i.test(value)) return true;
  const match = /^(rgb|rgba|hsl|hsla)\(([^()]*)\)$/i.exec(value);
  if (!match) return false;
  const body = match[2] ?? '', commas = body.includes(',');
  if (commas && body.includes('/')) return false;
  const parts = commas ? body.split(',').map(part => part.trim()) : body.replace('/', ' / ').trim().split(/\s+/);
  const channels = commas ? parts : parts.filter(part => part !== '/');
  if (channels.length !== 3 && channels.length !== 4) return false;
  if (!commas && (channels.length === 4 ? parts.length !== 5 || parts[3] !== '/' : parts.includes('/'))) return false;
  if (!channels.every(part => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(part) && Number.isFinite(Number(part.replace('%', ''))))) return false;
  if (match[1]?.toLowerCase().startsWith('hsl') && (!channels[1]?.endsWith('%') || !channels[2]?.endsWith('%'))) return false;
  return true;
}

/** Deliberately a theme-token grammar, never an arbitrary stylesheet or network-capable CSS. */
export function parsePersonalThemeCss(css: string): Partial<Record<PersonalThemeColor, string>> {
  if (new TextEncoder().encode(css).byteLength > PERSONAL_THEME_MAX_BYTES) throw new Error('Theme CSS must be 32 KB or smaller.');
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!source) return {};
  const match = /^:root\s*\{([^{}]*)\}$/.exec(source);
  if (!match) throw new Error('Use one :root block containing supported color tokens. Selectors, imports and layout rules are not supported.');
  const colors: Partial<Record<PersonalThemeColor, string>> = {};
  for (const declaration of (match[1] ?? '').split(';').map(value => value.trim()).filter(Boolean)) {
    const entry = /^(--[a-z-]+)\s*:\s*(.+)$/.exec(declaration);
    const key = entry?.[1], value = entry?.[2]?.trim();
    if (!key || !value || !Object.hasOwn(personalThemeTokens, key)) throw new Error('Use supported --color-* theme tokens only.');
    // A closed grammar excludes URLs, escaped identifiers, var(), attr(), !important and resource loading.
    if (!validColor(value)) {
      throw new Error('Colors must use hexadecimal, rgb(), rgba(), hsl(), hsla() or transparent values.');
    }
    for (const [token, color] of Object.entries(personalThemeTokens)) if (token === key) colors[color] = value;
  }
  return colors;
}

export const PersonalThemeCss = z.string().max(PERSONAL_THEME_MAX_BYTES).superRefine((css, context) => {
  try { parsePersonalThemeCss(css); }
  catch (error: unknown) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : 'Invalid theme CSS.' }); }
});
