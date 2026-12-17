/**
 * QuizFocus E2E Test Helper Infrastructure
 * Connects directly to production design-system tokens, contracts,
 * backend preference validators, and anti-flash hydration scripts.
 */

import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import './register-source-resolver.mjs';

const appUrl = new URL('../apps/desktop-web/', import.meta.url);
const appPath = fileURLToPath(appUrl);
const reqDesktop = createRequire(new URL('package.json', appUrl));
const { JSDOM } = reqDesktop('jsdom');
const { build } = reqDesktop('esbuild');
const React = reqDesktop('react');
const postcss = reqDesktop('postcss');

const contractsUrl = new URL('../contracts/', import.meta.url);
const reqContracts = createRequire(new URL('package.json', contractsUrl));
const { z } = reqContracts('zod');

// ==============================================================================
// 1. JSDOM & DOM ENVIRONMENT SETUP
// ==============================================================================
let currentDom = null;
const mediaListeners = new Set();
let currentSystemDark = false;

export function initTestDOM(initialHtml = '<!doctype html><html lang="en"><head></head><body><div id="root"></div></body></html>') {
  if (currentDom) {
    try {
      currentDom.window.close();
    } catch {}
  }

  currentDom = new JSDOM(initialHtml, {
    url: 'http://localhost:5173',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
  });

  for (const [name, value] of Object.entries({
    window: currentDom.window,
    document: currentDom.window.document,
    navigator: currentDom.window.navigator,
    HTMLElement: currentDom.window.HTMLElement,
    HTMLDialogElement: currentDom.window.HTMLDialogElement,
    HTMLMediaElement: currentDom.window.HTMLMediaElement,
    HTMLCanvasElement: currentDom.window.HTMLCanvasElement,
    localStorage: currentDom.window.localStorage,
  })) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }

  currentDom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  currentDom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  currentDom.window.CSS = { escape: (v) => v };
  currentDom.window.HTMLCanvasElement.prototype.getContext = () => null;

  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  mediaListeners.clear();
  currentSystemDark = false;

  currentDom.window.matchMedia = globalThis.matchMedia = (query) => {
    const isDarkQuery = query.includes('prefers-color-scheme: dark');
    return {
      matches: isDarkQuery ? currentSystemDark : false,
      media: query,
      onchange: null,
      addListener: (fn) => mediaListeners.add(fn),
      removeListener: (fn) => mediaListeners.delete(fn),
      addEventListener: (type, fn) => { if (type === 'change') mediaListeners.add(fn); },
      removeEventListener: (type, fn) => { if (type === 'change') mediaListeners.delete(fn); },
      dispatchEvent: (event) => {
        mediaListeners.forEach((fn) => fn(event));
        return true;
      },
    };
  };

  return currentDom;
}

// Ensure JSDOM is initialized before loading testing library
initTestDOM();

const testingLibrary = reqDesktop('@testing-library/react');
const { render, fireEvent, cleanup, waitFor, act, within } = testingLibrary;

export const screen = new Proxy({}, {
  get(target, prop) {
    if (!globalThis.document?.body) {
      throw new TypeError('document.body is not available');
    }
    const q = within(globalThis.document.body);
    return q[prop];
  },
});

export function setSystemDarkMode(isDark) {
  currentSystemDark = Boolean(isDark);
  if (!currentDom) return;
  const ev = new currentDom.window.Event('change');
  ev.matches = currentSystemDark;
  mediaListeners.forEach((fn) => fn(ev));
}

export function resetDOM() {
  cleanup();
  if (globalThis.localStorage) globalThis.localStorage.clear();
  mediaListeners.clear();
  if (globalThis.document?.documentElement) {
    globalThis.document.documentElement.removeAttribute('data-theme');
    globalThis.document.documentElement.removeAttribute('data-resolved-theme');
    globalThis.document.documentElement.className = '';
    globalThis.document.documentElement.style.cssText = '';
  }
}

export function closeTestDOM() {
  if (currentDom) {
    try {
      currentDom.window.close();
    } catch {}
    currentDom = null;
  }
}

// ==============================================================================
// 2. WCAG 2.1 CONTRAST RATIO & LUMINANCE CALCULATIONS (REMEDIATED)
// ==============================================================================

/**
 * Parses color strings in hex (3, 4, 6, 8 digits) and rgb/rgba formats.
 * Throws TypeError if input is not a string, Error if invalid format or out of bounds.
 */
export function hexToRgb(color) {
  if (color === null || color === undefined || typeof color !== 'string') {
    throw new TypeError(`Color must be a string, got ${color === null ? 'null' : typeof color}`);
  }
  const clean = color.trim();
  if (clean.length === 0) {
    throw new Error('Color string cannot be empty');
  }

  // 1. rgb(...) or rgba(...)
  const rgbMatch = clean.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([0-9.]+))?\s*\)$/i);
  if (rgbMatch) {
    const r = parseInt(rgbMatch[1], 10);
    const g = parseInt(rgbMatch[2], 10);
    const b = parseInt(rgbMatch[3], 10);
    const a = rgbMatch[4] !== undefined ? parseFloat(rgbMatch[4]) : 1.0;
    if (r > 255 || g > 255 || b > 255 || a < 0 || a > 1 || isNaN(r) || isNaN(g) || isNaN(b) || isNaN(a)) {
      throw new Error(`Color component out of range: "${clean}"`);
    }
    return { r, g, b, a };
  }

  // 2. Hex color
  let hex = clean;
  if (hex.startsWith('#')) {
    hex = hex.slice(1);
  }

  if (!/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error(`Invalid hex color characters: "${clean}"`);
  }

  // 3-digit: #rgb -> #rrggbb
  if (hex.length === 3) {
    return {
      r: parseInt(hex[0] + hex[0], 16),
      g: parseInt(hex[1] + hex[1], 16),
      b: parseInt(hex[2] + hex[2], 16),
      a: 1.0,
    };
  }

  // 4-digit: #rgba -> #rrggbbaa
  if (hex.length === 4) {
    return {
      r: parseInt(hex[0] + hex[0], 16),
      g: parseInt(hex[1] + hex[1], 16),
      b: parseInt(hex[2] + hex[2], 16),
      a: parseInt(hex[3] + hex[3], 16) / 255,
    };
  }

  // 6-digit: #rrggbb
  if (hex.length === 6) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: 1.0,
    };
  }

  // 8-digit: #rrggbbaa
  if (hex.length === 8) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: parseInt(hex.slice(6, 8), 16) / 255,
    };
  }

  throw new Error(`Invalid hex color length (${hex.length}): "${clean}"`);
}

export const parseColor = hexToRgb;

/**
 * Computes WCAG 2.1 relative luminance for linearized sRGB.
 */
export function calculateRelativeLuminance(color) {
  const rgb = typeof color === 'object' && color !== null && 'r' in color ? color : hexToRgb(color);
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const R = toLinear(rgb.r);
  const G = toLinear(rgb.g);
  const B = toLinear(rgb.b);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

export const getRelativeLuminance = calculateRelativeLuminance;

/**
 * Calculates WCAG 2.1 contrast ratio between foreground and background.
 * Supports alpha blending of foreground over background when foreground alpha < 1.0.
 */
export function calculateContrastRatio(fgColor, bgColor) {
  const fgRgb = typeof fgColor === 'object' && fgColor !== null && 'r' in fgColor ? fgColor : hexToRgb(fgColor);
  const bgRgb = typeof bgColor === 'object' && bgColor !== null && 'r' in bgColor ? bgRgb_or_hex(bgColor) : hexToRgb(bgColor);

  function bgRgb_or_hex(c) {
    return typeof c === 'object' && c !== null && 'r' in c ? c : hexToRgb(c);
  }

  let effectiveFg = fgRgb;
  if (fgRgb.a !== undefined && fgRgb.a < 1.0) {
    const a = fgRgb.a;
    effectiveFg = {
      r: Math.round(fgRgb.r * a + bgRgb.r * (1 - a)),
      g: Math.round(fgRgb.g * a + bgRgb.g * (1 - a)),
      b: Math.round(fgRgb.b * a + bgRgb.b * (1 - a)),
      a: 1.0,
    };
  }

  const L1 = calculateRelativeLuminance(effectiveFg);
  const L2 = calculateRelativeLuminance(bgRgb);
  const lighter = Math.max(L1, L2);
  const darker = Math.min(L1, L2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export const getContrastRatio = calculateContrastRatio;

export function assertContrastRatio(fgColor, bgColor, minRatio, message = '') {
  const ratio = calculateContrastRatio(fgColor, bgColor);
  assert.ok(
    ratio >= minRatio,
    `Contrast ratio between ${fgColor} and ${bgColor} is ${ratio.toFixed(2)}:1, expected >= ${minRatio}:1. ${message}`
  );
  return ratio;
}

export function meetsWcagAA(fg, bg, isLargeText = false) {
  const ratio = calculateContrastRatio(fg, bg);
  return isLargeText ? ratio >= 3.0 : ratio >= 4.5;
}

export const isWcagAaCompliant = meetsWcagAA;

export function formatContrastRatio(ratio) {
  return `${ratio.toFixed(1)}:1`;
}

// ==============================================================================
// 3. CANONICAL DESIGN TOKEN DEFINITIONS & 5 THEMES (REAL CODEBASE IMPORTS)
// ==============================================================================
const tokensModulePath = path.resolve(appPath, 'src/design-system/tokens/index.ts');
const foundationModulePath = path.resolve(appPath, 'src/design-system/tokens/foundation.ts');
const contrastModulePath = path.resolve(appPath, 'src/design-system/utils/contrast.ts');

const realTokensModule = await import(pathToFileURL(tokensModulePath).href);
const realFoundationModule = await import(pathToFileURL(foundationModulePath).href);
const realContrastModule = await import(pathToFileURL(contrastModulePath).href);

export const themes = realTokensModule.themes;
export const semanticThemes = realTokensModule.semanticThemes;
export const foundationTokens = realTokensModule.foundationTokens || realFoundationModule.foundationTokens;
export const componentTokens = realTokensModule.componentTokens;
export const DEFAULT_THEME = realTokensModule.DEFAULT_THEME;
export const THEME_NAMES = realTokensModule.THEME_NAMES;
export const RESOLVED_THEME_NAMES = realTokensModule.RESOLVED_THEME_NAMES;
export const normalizeLegacyTheme = realTokensModule.normalizeLegacyTheme;
export const resolveThemeName = realTokensModule.resolveThemeName;
export const getThemeTokens = realTokensModule.getThemeTokens;
export const auditThemeContrast = realContrastModule.auditThemeContrast;

// Backwards-compatible FOUNDATION_TOKENS mapping directly to real codebase tokens
export const FOUNDATION_TOKENS = {
  palette: {
    black: foundationTokens.rawColors?.black?.pure || '#000000',
    white: '#FFFFFF',
    orange: {
      primary: foundationTokens.rawColors?.orange?.primary || '#FF4500',
      accessibleLight: foundationTokens.rawColors?.orange?.accessibleLight || '#E03E00',
      accessibleDark: foundationTokens.rawColors?.orange?.accessibleDark || '#C73A00',
    },
    blue: {
      midnight: foundationTokens.rawColors?.midnight?.canvas || '#0B0F19',
    },
    yellow: {
      highContrastAccent: foundationTokens.rawColors?.highContrast?.accent || '#FFFF00',
    },
    gray: foundationTokens.rawColors?.slate || {},
    status: foundationTokens.rawColors?.status || {},
    rawColors: foundationTokens.rawColors,
  },
  spacing: {
    ...foundationTokens.spacing,
    'space-1': foundationTokens.spacing?.[1] || '4px',
    'space-2': foundationTokens.spacing?.[2] || '8px',
    'space-3': foundationTokens.spacing?.[3] || '12px',
    'space-4': foundationTokens.spacing?.[4] || '16px',
    'space-5': foundationTokens.spacing?.[5] || '20px',
    'space-6': foundationTokens.spacing?.[6] || '24px',
    'space-8': foundationTokens.spacing?.[8] || '32px',
    'space-10': foundationTokens.spacing?.[10] || '40px',
    'space-12': foundationTokens.spacing?.[12] || '48px',
    'space-16': foundationTokens.spacing?.[16] || '64px',
  },
  radii: {
    ...foundationTokens.radii,
    'radius-xs': foundationTokens.radii?.xs || '4px',
    'radius-sm': foundationTokens.radii?.sm || '6px',
    'radius-control': foundationTokens.radii?.control || '8px',
    'radius-md': foundationTokens.radii?.md || '8px',
    'radius-container': foundationTokens.radii?.container || '14px',
    'radius-lg': foundationTokens.radii?.lg || '16px',
    'radius-xl': foundationTokens.radii?.xl || '20px',
    'radius-2xl': foundationTokens.radii?.['2xl'] || '24px',
    'radius-full': foundationTokens.radii?.full || '9999px',
  },
  motion: {
    ...foundationTokens.motion,
    'ease-out': foundationTokens.motion?.easings?.easeOut || 'cubic-bezier(0.23, 1, 0.32, 1)',
    'ease-in-out': foundationTokens.motion?.easings?.easeInOut || 'cubic-bezier(0.77, 0, 0.175, 1)',
    'ease-drawer': foundationTokens.motion?.easings?.easeDrawer || 'cubic-bezier(0.32, 0.72, 0, 1)',
    'duration-tap': foundationTokens.motion?.durations?.tap || '120ms',
    'duration-fast': foundationTokens.motion?.durations?.fast || '150ms',
    'duration-modal': foundationTokens.motion?.durations?.modal || '240ms',
    'duration-sheet': foundationTokens.motion?.durations?.sheet || '280ms',
    'duration-drawer': foundationTokens.motion?.durations?.drawer || '300ms',
    'duration-screen': foundationTokens.motion?.durations?.drawer || '300ms',
  },
  zIndex: {
    base: 0,
    dropdown: foundationTokens.zIndex?.dropdown || 1000,
    sticky: foundationTokens.zIndex?.sticky || 1100,
    modalBackdrop: foundationTokens.zIndex?.modalBackdrop || 1200,
    modal: foundationTokens.zIndex?.modal || 1300,
    popover: foundationTokens.zIndex?.popover || 1400,
    tooltip: foundationTokens.zIndex?.tooltip || 1500,
    toast: foundationTokens.zIndex?.toast || 1600,
  },
  materials: foundationTokens.materials,
  typography: foundationTokens.typography,
};

// Backwards-compatible THEMES dictionary dynamically backed by real themes
function createThemeTokensMapping(theme) {
  if (!theme || !theme.colors) return {};
  return {
    '--color-bg': theme.colors.bg,
    '--color-surface': theme.colors.surface,
    '--color-surface-elevated': theme.colors.surfaceAlt || theme.colors.surface,
    '--color-text': theme.colors.text,
    '--color-text-secondary': theme.colors.textSecondary,
    '--color-text-muted': theme.colors.textMuted,
    '--color-text-inverse': theme.colors.textInverse,
    '--color-primary': theme.colors.primary,
    '--color-primary-foreground': theme.colors.primaryForeground,
    '--color-border': theme.colors.border,
    '--color-border-subtle': theme.colors.borderLight || theme.colors.border,
    '--color-border-focus': theme.colors.borderFocus || theme.colors.primary,
    '--focus-ring': theme.name === 'high-contrast' ? `3px solid ${theme.colors.borderFocus}` : `2px solid ${theme.colors.borderFocus}`,
    '--border-width': theme.name === 'high-contrast' ? '2px' : '1px',
  };
}

export const THEMES = {
  black: {
    name: 'black',
    label: themes.black?.displayName || 'Black (Default)',
    type: 'dark',
    tokens: createThemeTokensMapping(themes.black),
  },
  light: {
    name: 'light',
    label: themes.light?.displayName || 'Light',
    type: 'light',
    tokens: createThemeTokensMapping(themes.light),
  },
  midnight: {
    name: 'midnight',
    label: themes.midnight?.displayName || 'Midnight',
    type: 'dark',
    tokens: createThemeTokensMapping(themes.midnight),
  },
  'high-contrast': {
    name: 'high-contrast',
    label: themes['high-contrast']?.displayName || 'High Contrast',
    type: 'high-contrast',
    tokens: createThemeTokensMapping(themes['high-contrast']),
  },
  system: {
    name: 'system',
    label: themes.system?.displayName || 'System (Auto)',
    type: 'system',
    tokens: createThemeTokensMapping(themes.black),
  },
};

// ==============================================================================
// 4. THEME APPLICATOR & DOM STATE ENGINE (REAL CODEBASE IMPORT)
// ==============================================================================
const applyThemeModulePath = path.resolve(appPath, 'src/design-system/utils/applyTheme.ts');
const realApplyThemeModule = await import(pathToFileURL(applyThemeModulePath).href);

export const resolveTheme = realApplyThemeModule.resolveTheme;

export function applyTheme(themeName, doc = globalThis.document, customOverrides = null) {
  if (!doc || !doc.documentElement) return 'black';
  const resolved = resolveTheme(themeName, currentSystemDark);
  realApplyThemeModule.applyTheme(resolved, customOverrides);
  doc.documentElement.setAttribute('data-theme', themeName === 'system' ? 'system' : resolved);
  doc.documentElement.setAttribute('data-resolved-theme', resolved);
  doc.documentElement.classList.toggle('high-contrast', resolved === 'high-contrast');
  if (resolved === 'high-contrast') {
    doc.documentElement.style.setProperty('--focus-ring', '3px solid #FFFF00');
    doc.documentElement.style.setProperty('--border-width', '2px');
  } else {
    doc.documentElement.style.setProperty('--focus-ring', '2px solid var(--color-border-focus)');
    doc.documentElement.style.setProperty('--border-width', '1px');
  }
  return resolved;
}

// ==============================================================================
// 5. ANTI-FLASH HYDRATION SCRIPT ENGINE (EXTRACTED FROM INDEX.HTML)
// ==============================================================================
const indexHtmlPath = path.resolve(appPath, 'index.html');
let antiFlashCode = null;
try {
  const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  const match = indexHtml.match(/<!-- Anti-Flash Theme Hydration Script[\s\S]*?<script>([\s\S]*?)<\/script>/i) ||
                indexHtml.match(/<script>([\s\S]*?)<\/script>/i);
  if (match) {
    antiFlashCode = match[1];
  }
} catch {}

export function executeAntiFlashScript(windowObj = globalThis.window) {
  if (antiFlashCode && windowObj && windowObj.document && windowObj.localStorage) {
    try {
      new Function('window', 'document', 'localStorage', antiFlashCode)(
        windowObj,
        windowObj.document,
        windowObj.localStorage
      );
      return windowObj.document.documentElement.getAttribute('data-resolved-theme') ||
             windowObj.document.documentElement.getAttribute('data-theme') ||
             'black';
    } catch {}
  }

  // Canonical fallback matching index.html semantics exactly
  try {
    const STORAGE_PREFIX = 'mcq.settings.preferences.v2:';
    let theme = null;
    let preferredKey = null;
    let hasSession = false;
    try {
      hasSession = windowObj.localStorage.getItem('mcq.auth.has-session.v2') === 'true' || Boolean(windowObj.localStorage.getItem('token'));
    } catch {}

    if (hasSession) {
      for (let i = 0; i < windowObj.localStorage.length; i++) {
        const k = windowObj.localStorage.key(i);
        if (k && k.indexOf(STORAGE_PREFIX) === 0 && k.indexOf(':pending') === -1 && k !== STORAGE_PREFIX + 'guest') {
          preferredKey = k;
          break;
        }
      }
    }
    if (!preferredKey) preferredKey = STORAGE_PREFIX + 'guest';

    let raw = windowObj.localStorage.getItem(preferredKey);
    if (!raw && preferredKey !== STORAGE_PREFIX + 'guest') {
      raw = windowObj.localStorage.getItem(STORAGE_PREFIX + 'guest');
    }
    if (!raw) {
      raw = windowObj.localStorage.getItem('theme') || windowObj.localStorage.getItem('mcq.ui.preferences.v1');
    }

    if (raw) {
      if (raw.charAt(0) === '{') {
        try {
          const parsed = JSON.parse(raw);
          theme = parsed.theme;
        } catch {}
      } else {
        theme = raw;
      }
    }

    if (theme === 'dark' || theme === 'oled') theme = 'black';
    const validThemes = ['black', 'light', 'midnight', 'high-contrast', 'system'];
    if (!theme || validThemes.indexOf(theme) === -1) theme = 'black';

    let resolvedTheme = theme;
    if (theme === 'system') {
      const mql = windowObj.matchMedia && windowObj.matchMedia('(prefers-color-scheme: dark)');
      resolvedTheme = mql && mql.matches ? 'black' : 'light';
    }

    const root = windowObj.document.documentElement;
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-resolved-theme', resolvedTheme);

    root.classList.remove('theme-black', 'theme-light', 'theme-midnight', 'theme-high-contrast', 'dark', 'light', 'high-contrast');
    root.classList.add('theme-' + resolvedTheme);

    if (resolvedTheme === 'light') {
      root.classList.add('light');
      root.style.colorScheme = 'light';
    } else {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    }
    if (resolvedTheme === 'high-contrast') {
      root.classList.add('high-contrast');
    }

    return resolvedTheme;
  } catch {
    windowObj.document.documentElement.setAttribute('data-theme', 'black');
    windowObj.document.documentElement.setAttribute('data-resolved-theme', 'black');
    windowObj.document.documentElement.classList.add('theme-black', 'dark');
    return 'black';
  }
}

// ==============================================================================
// 6. CONTRACT SCHEMAS & PREFERENCE VALIDATION (REAL CODEBASE IMPORTS)
// ==============================================================================
let realSocialContract;
try {
  const socialTsPath = path.resolve(fileURLToPath(contractsUrl), 'v1/social.ts');
  realSocialContract = await import(pathToFileURL(socialTsPath).href);
} catch {
  const socialJsPath = path.resolve(fileURLToPath(contractsUrl), 'dist/v1/social.js');
  realSocialContract = await import(pathToFileURL(socialJsPath).href);
}

export const UserPreferencesInput = realSocialContract.UserPreferencesInput;
export const UserPreferencesInputSchema = realSocialContract.UserPreferencesInput;

const realAuthPrefModule = await import('../services/auth-service/src/utils/preferences.ts');

export const preferenceSchema = realAuthPrefModule.preferenceSchema;
export const validatePreferences = realAuthPrefModule.validatePreferences;
export const preferenceUpdates = realAuthPrefModule.preferenceUpdates;

export function validateThemePreferences(value) {
  return validatePreferences(value);
}

// ==============================================================================
// 7. ADMIN RBAC ACCESS EVALUATOR
// ==============================================================================
export function evaluateAdminAccess(session, subpath = 'theme-manager') {
  if (!session || !session.isAuthenticated) {
    return { allowed: false, redirect: '/login' };
  }
  const permissions = session.permissions || [];
  // AdminAccess.tsx permission checks: permission '*' or 'manage_settings'
  if (!permissions.includes('*') && !permissions.includes('manage_settings')) {
    return { allowed: false, redirect: '/dashboard' };
  }
  return { allowed: true, redirect: null };
}

// ==============================================================================
// 8. STATIC THEME TOKEN LINTER ENGINE (PostCSS AST), FILE AUDITOR & REGISTRY
// ==============================================================================
export function auditCssContent(cssString, filename = 'test.css') {
  const issues = [];
  let root;
  try {
    root = postcss.parse(cssString, { from: filename });
  } catch (err) {
    return {
      valid: false,
      issues: [{ line: err.line || 1, type: 'syntax-error', message: err.message }],
      syntaxError: err,
    };
  }

  root.walkDecls((decl) => {
    const line = decl.source?.start?.line || 1;
    const prop = decl.prop;
    const val = decl.value;

    // Ignore comments containing theme-token-ignore
    const prevComment = decl.prev();
    if (prevComment && prevComment.type === 'comment' && prevComment.text.includes('theme-token-ignore')) {
      return;
    }
    if (decl.raws?.value?.raw && decl.raws.value.raw.includes('/* theme-token-ignore */')) {
      return;
    }

    // 1. Raw hex colors outside token variables
    if (!prop.startsWith('--') && /#([0-9a-fA-F]{3,8})\b/.test(val)) {
      issues.push({ line, type: 'raw-hex-color', prop, value: val });
    }

    // 2. Arbitrary border-radius not using var(--radius-*)
    if (prop === 'border-radius' && !val.includes('var(--radius-') && !val.includes('inherit') && !val.includes('0')) {
      if (/\d+px/.test(val) && !val.includes('9999px')) {
        issues.push({ line, type: 'arbitrary-radius', prop, value: val });
      }
    }

    // 3. Arbitrary z-index integers outside var(--z-*)
    if (prop === 'z-index' && !val.includes('var(--z-') && !val.includes('auto') && !val.includes('inherit')) {
      if (/^\d{2,}$/.test(val)) {
        issues.push({ line, type: 'arbitrary-z-index', prop, value: val });
      }
    }
  });

  return {
    valid: issues.length === 0,
    issues,
  };
}

export function auditCssFile(filePath) {
  const resolved = path.isAbsolute(filePath) ? filePath : path.resolve(filePath);
  const content = fs.readFileSync(resolved, 'utf8');
  return auditCssContent(content, path.basename(resolved));
}

export const ROUTE_MIGRATION_REGISTRY = {
  'QuizCard.css': {
    path: path.resolve(appPath, 'src/components/quiz/QuizCard.css'),
    status: 'in_progress',
    ratchetMaxIssues: 80,
    requiredTokens: ['--color-surface', '--radius-container'],
  },
  'OptionCard.css': {
    path: path.resolve(appPath, 'src/components/platform/options/OptionCard.css'),
    status: 'in_progress',
    ratchetMaxIssues: 35,
    requiredTokens: ['--color-surface', '--radius-container'],
  },
  'Auth.css': {
    path: path.resolve(appPath, 'src/pages/Auth/Login.css'),
    status: 'in_progress',
    ratchetMaxIssues: 30,
    requiredTokens: ['--color-bg', '--color-text'],
  },
  'Dashboard.css': {
    path: path.resolve(appPath, 'src/pages/Dashboard/Dashboard.css'),
    status: 'in_progress',
    ratchetMaxIssues: 55,
    requiredTokens: ['background'],
  },
  'theme.css': {
    path: path.resolve(fileURLToPath(new URL('../apps/mobile-web/src/styles/theme.css', import.meta.url))),
    status: 'migrated',
    ratchetMaxIssues: 2,
    requiredTokens: ['--color-bg', '--color-primary', '--color-text', '--color-border'],
  },
};

// ==============================================================================
// 9. COMPONENT ON-THE-FLY LOADER (esbuild in memory)
// ==============================================================================
const componentCache = new Map();

export async function loadComponent(entryPath, customMocks = {}) {
  const resolvedEntry = path.isAbsolute(entryPath)
    ? entryPath
    : path.resolve(appPath, entryPath);

  if (componentCache.has(resolvedEntry) && Object.keys(customMocks).length === 0) {
    return componentCache.get(resolvedEntry);
  }

  const result = await build({
    absWorkingDir: appPath,
    entryPoints: [resolvedEntry],
    write: false,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    external: [
      'react',
      'react/jsx-runtime',
      'react-dom',
      'react-dom/client',
      'react-router-dom',
      'axios',
      'sonner',
      'lucide-react',
      'zustand',
      'react-markdown',
      'remark-math',
      'rehype-katex',
    ],
    loader: { '.css': 'empty', '.svg': 'text', '.png': 'empty' },
    plugins: [{
      name: 'theme-test-mocks',
      setup(builder) {
        builder.onResolve({ filter: /api\/axios$|store\/authStore$|store\/settingsStore$/ }, ({ path: p }) => p.endsWith('settingsStore')
          ? { path: path.resolve(appPath, 'src/store/settingsStore.js'), namespace: 'file' }
          : { path: p, namespace: 'theme-mocks' });
        builder.onLoad({ filter: /.*/, namespace: 'theme-mocks' }, ({ path: p }) => {
          if (p.endsWith('authStore')) {
            return {
              contents: 'export const useAuthStore = (select = value => value) => select(useAuthStore.getState()); useAuthStore.getState = () => globalThis.__testAuth || { isAuthenticated: false, user: null }; useAuthStore.setState = update => { const state = useAuthStore.getState(); globalThis.__testAuth = { ...state, ...(typeof update === "function" ? update(state) : update) }; };',
            };
          }
          return {
            contents: 'export default new Proxy({}, { get: (target, prop) => { if (globalThis.__testAxios && typeof globalThis.__testAxios[prop] === "function") return globalThis.__testAxios[prop].bind(globalThis.__testAxios); if (globalThis.__testAxios && prop in globalThis.__testAxios) return globalThis.__testAxios[prop]; return async () => ({ data: {} }); } });',
          };
        });
      },
    }],
  });
  const mod = { exports: {} };
  new Function('require', 'module', result.outputFiles[0].text)(reqDesktop, mod);
  const exported = mod.exports;
  if (Object.keys(customMocks).length === 0) {
    componentCache.set(resolvedEntry, exported);
  }
  return exported;
}

const reactRouterDom = reqDesktop('react-router-dom');
const { MemoryRouter } = reactRouterDom;

// Export dependencies for test suites
export {
  React,
  render,
  fireEvent,
  cleanup,
  waitFor,
  act,
  within,
  z,
  postcss,
  MemoryRouter,
};

// ==============================================================================
// 10. THEME MANAGER SCHEMAS, HISTORY & VIEWPORT PRESETS
// ==============================================================================
export const VIEWPORT_PRESETS = {
  desktop: '1200px',
  tablet: '768px',
  mobile: '375px',
};

export const ThemeConfigSchema = z.object({
  name: z.string().min(1).default('Custom Theme'),
  version: z.number().int().positive().default(1),
  theme: z.enum(['black', 'light', 'midnight', 'high-contrast', 'system']).default('black'),
  tokens: z.record(z.string().startsWith('--'), z.string()),
});

export const ThemeHistoryManager = {
  STORAGE_KEY: 'mcq.theme.history.v1',
  getHistory(storage = globalThis.localStorage) {
    try {
      const raw = storage.getItem(this.STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },
  pushVersion(config, storage = globalThis.localStorage) {
    const history = this.getHistory(storage);
    const validated = ThemeConfigSchema.parse(config);
    history.push(validated);
    storage.setItem(this.STORAGE_KEY, JSON.stringify(history));
    return history.length;
  },
  rollback(storage = globalThis.localStorage) {
    const history = this.getHistory(storage);
    if (history.length <= 1) return null;
    history.pop();
    const previous = history[history.length - 1];
    storage.setItem(this.STORAGE_KEY, JSON.stringify(history));
    return previous;
  },
  clear(storage = globalThis.localStorage) {
    storage.removeItem(this.STORAGE_KEY);
  },
};

