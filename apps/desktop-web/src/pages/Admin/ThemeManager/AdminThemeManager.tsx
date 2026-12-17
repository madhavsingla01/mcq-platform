import { AdminThemeConfigSchema, AdminThemePreset, type AdminThemeConfig } from '../../../../../../contracts/v1/admin.js';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Palette,
  Monitor,
  Tablet,
  Smartphone,
  Download,
  Upload,
  RotateCcw,
  History,
  Save,
  CheckCircle2,
  AlertTriangle,
  Sliders,
  Sparkles,
  Layers,
  Type,
  Maximize2,
  Eye,
  Copy,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAdminPermissions, AccessContext } from '../AdminAccess';
import { useTheme, ThemeProvider } from '../../../design-system/context/ThemeContext';
import { getThemeTokens } from '../../../design-system/tokens';
import { calculateContrastRatio, meetsWcagAA, formatContrastRatio } from '../../../design-system/utils/contrast';
import type { ThemeName, SemanticColors } from '../../../design-system/tokens';
import { Button, Card, Badge, ProgressBar, Input } from '../../../components/ui';
import OptionCard from '../../../components/platform/options/OptionCard';
import './AdminThemeManager.css';

export { ThemeProvider, useTheme, AccessContext };

// Shared components expose their real props at the source boundary.
const TypedButton = Button;
const TypedBadge = Badge;
const TypedInput = Input;
const TypedProgressBar = ProgressBar;

const THEME_NAMES: readonly ThemeName[] = AdminThemePreset.options;
function ownKey<T extends object>(object: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(object, key);
}
function availableStorage(): Storage | undefined {
  try { return typeof window === 'undefined' ? undefined : window.localStorage; }
  catch { return undefined; }
}

/* ==============================================================================
   1. CONSTANTS, VIEWPORT PRESETS & SCHEMAS
   ============================================================================== */

export const VIEWPORT_PRESETS = {
  desktop: '1200px',
  tablet: '768px',
  mobile: '375px',
} as const;

export type ViewportMode = keyof typeof VIEWPORT_PRESETS;

export type ThemeConfig = AdminThemeConfig;
export const ThemeConfigSchema = AdminThemeConfigSchema;

export const ThemeHistoryManager = {
  STORAGE_KEY: 'mcq.theme.history.v1',
  getHistory(storage: Storage | undefined = availableStorage()): ThemeConfig[] {
    try {
      const raw = storage?.getItem(this.STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      const history: ThemeConfig[] = [];
      for (const entry of parsed) {
        const validated = ThemeConfigSchema.safeParse(entry);
        if (validated.success) history.push(validated.data);
      }
      return history;
    } catch {
      return [];
    }
  },
  pushVersion(config: ThemeConfig, storage: Storage | undefined = availableStorage()): number {
    if (!storage) throw new Error('Theme history storage is unavailable');
    const history = this.getHistory(storage);
    const validated = ThemeConfigSchema.parse(config);
    history.push(validated);
    storage?.setItem(this.STORAGE_KEY, JSON.stringify(history));
    return history.length;
  },
  rollback(storage: Storage | undefined = availableStorage()): ThemeConfig | null {
    const history = this.getHistory(storage);
    if (history.length <= 1) return null;
    history.pop();
    const previous = history[history.length - 1];
    storage?.setItem(this.STORAGE_KEY, JSON.stringify(history));
    return previous ?? null;
  },
  clear(storage: Storage | undefined = availableStorage()): void {
    storage?.removeItem(this.STORAGE_KEY);
  },
};

export interface PaletteTokens {
  '--color-bg': string;
  '--color-surface': string;
  '--color-card': string;
  '--color-text': string;
  '--color-text-secondary': string;
  '--color-primary': string;
  '--color-primary-foreground': string;
  '--color-border': string;
}

export interface RadiiTokens {
  '--radius-sm': string;
  '--radius-control': string;
  '--radius-md': string;
  '--radius-container': string;
  '--radius-lg': string;
}

export interface TypographyTokens {
  '--font-size-base': string;
  '--font-weight-bold': string;
  '--line-height-normal': string;
}

/* Default tokens for reset & initial fallback */
const DEFAULT_PALETTE: PaletteTokens = {
  '--color-bg': '#000000',
  '--color-surface': '#111111',
  '--color-card': '#161616',
  '--color-text': '#FFFFFF',
  '--color-text-secondary': '#A1A1AA',
  '--color-primary': '#FF4500',
  '--color-primary-foreground': '#000000',
  '--color-border': 'rgba(255, 255, 255, 0.12)',
};

const DEFAULT_RADII: RadiiTokens = {
  '--radius-sm': '6px',
  '--radius-control': '8px',
  '--radius-md': '10px',
  '--radius-container': '14px',
  '--radius-lg': '16px',
};

const DEFAULT_TYPOGRAPHY: TypographyTokens = {
  '--font-size-base': '16px',
  '--font-weight-bold': '700',
  '--line-height-normal': '1.5',
};

const FALLBACK_THEME_TOKENS = getThemeTokens('black', true);

/* ==============================================================================
   2. MAIN COMPONENT: AdminThemeManager
   ============================================================================== */

export default function AdminThemeManager() {
  const permissions = useAdminPermissions();
  const isAuthorized = permissions.includes('*') || permissions.includes('manage_settings');

  let themeContext: ReturnType<typeof useTheme>;
  try {
    themeContext = useTheme();
  } catch {
    themeContext = {
      theme: 'black',
      resolvedTheme: 'black',
      isDark: true,
      setTheme: () => {},
      tokens: FALLBACK_THEME_TOKENS,
      customOverrides: null,
      setCustomOverrides: () => {},
      resetOverrides: () => {},
    };
  }

  const {
    theme: activeTheme,
    setTheme,
    tokens: globalTokens,
    setCustomOverrides,
    resetOverrides,
  } = themeContext;

  /* Local draft state for live interactive tuning */
  const [viewport, setViewport] = useState<ViewportMode>('desktop');

  const [draftColors, setDraftColors] = useState<PaletteTokens>(() => ({
    '--color-bg': globalTokens.colors.bg || DEFAULT_PALETTE['--color-bg'],
    '--color-surface': globalTokens.colors.surface || DEFAULT_PALETTE['--color-surface'],
    '--color-card': globalTokens.colors.card || DEFAULT_PALETTE['--color-card'],
    '--color-text': globalTokens.colors.text || DEFAULT_PALETTE['--color-text'],
    '--color-text-secondary': globalTokens.colors.textSecondary || DEFAULT_PALETTE['--color-text-secondary'],
    '--color-primary': globalTokens.colors.primary || DEFAULT_PALETTE['--color-primary'],
    '--color-primary-foreground': globalTokens.colors.primaryForeground || DEFAULT_PALETTE['--color-primary-foreground'],
    '--color-border': globalTokens.colors.border || DEFAULT_PALETTE['--color-border'],
  }));

  const [draftRadii, setDraftRadii] = useState<RadiiTokens>(() => ({
    '--radius-sm': globalTokens.radii?.sm || DEFAULT_RADII['--radius-sm'],
    '--radius-control': globalTokens.radii?.control || DEFAULT_RADII['--radius-control'],
    '--radius-md': globalTokens.radii?.md || DEFAULT_RADII['--radius-md'],
    '--radius-container': globalTokens.radii?.container || DEFAULT_RADII['--radius-container'],
    '--radius-lg': globalTokens.radii?.lg || DEFAULT_RADII['--radius-lg'],
  }));

  const [draftTypography, setDraftTypography] = useState<TypographyTokens>(() => ({
    '--font-size-base': '16px',
    '--font-weight-bold': '700',
    '--line-height-normal': '1.5',
  }));

  const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable');
  const [backdropBlur, setBackdropBlur] = useState<string>('16px');
  const [previewModalOpen, setPreviewModalOpen] = useState<boolean>(false);

  /* Import / Export Dialog states */
  const [jsonModalMode, setJsonModalMode] = useState<'import' | 'export' | null>(null);
  const [jsonText, setJsonText] = useState<string>('');

  /* Interactive Quiz Preview state */
  const [selectedOption, setSelectedOption] = useState<string>('opt-1');
  const [revealFeedback, setRevealFeedback] = useState<boolean>(false);
  const [testInputText, setTestInputText] = useState<string>('student@quizfocus.com');

  /* Synchronize draft state if active theme changes externally */
  useEffect(() => {
    setDraftColors({
      '--color-bg': globalTokens.colors.bg || DEFAULT_PALETTE['--color-bg'],
      '--color-surface': globalTokens.colors.surface || DEFAULT_PALETTE['--color-surface'],
      '--color-card': globalTokens.colors.card || DEFAULT_PALETTE['--color-card'],
      '--color-text': globalTokens.colors.text || DEFAULT_PALETTE['--color-text'],
      '--color-text-secondary': globalTokens.colors.textSecondary || DEFAULT_PALETTE['--color-text-secondary'],
      '--color-primary': globalTokens.colors.primary || DEFAULT_PALETTE['--color-primary'],
      '--color-primary-foreground': globalTokens.colors.primaryForeground || DEFAULT_PALETTE['--color-primary-foreground'],
      '--color-border': globalTokens.colors.border || DEFAULT_PALETTE['--color-border'],
    });
  }, [globalTokens]);

  /* Contrast Calculations */
  const contrastChecks = useMemo(() => {
    const textSurfaceRatio = calculateContrastRatio(draftColors['--color-text'], draftColors['--color-surface'], draftColors['--color-bg']);
    const textBgRatio = calculateContrastRatio(draftColors['--color-text'], draftColors['--color-bg']);
    const primaryRatio = calculateContrastRatio(draftColors['--color-primary-foreground'], draftColors['--color-primary'], draftColors['--color-bg']);

    return {
      textSurface: {
        ratio: textSurfaceRatio,
        formatted: formatContrastRatio(textSurfaceRatio),
        passesAA: meetsWcagAA(draftColors['--color-text'], draftColors['--color-surface'], false, draftColors['--color-bg']),
        passesLarge: meetsWcagAA(draftColors['--color-text'], draftColors['--color-surface'], true, draftColors['--color-bg']),
      },
      textBg: {
        ratio: textBgRatio,
        formatted: formatContrastRatio(textBgRatio),
        passesAA: meetsWcagAA(draftColors['--color-text'], draftColors['--color-bg']),
        passesLarge: meetsWcagAA(draftColors['--color-text'], draftColors['--color-bg'], true),
      },
      primary: {
        ratio: primaryRatio,
        formatted: formatContrastRatio(primaryRatio),
        passesAA: meetsWcagAA(draftColors['--color-primary-foreground'], draftColors['--color-primary'], false, draftColors['--color-bg']),
        passesLarge: meetsWcagAA(draftColors['--color-primary-foreground'], draftColors['--color-primary'], true, draftColors['--color-bg']),
      },
    };
  }, [draftColors]);

  /* Combined CSS Variables for Live Preview Scope */
  const previewStyles = useMemo<React.CSSProperties & Record<`--${string}`, string>>(() => {
    const densitySpace = density === 'compact' ? '12px' : '16px';
    const densityPadding = density === 'compact' ? '16px' : '24px';
    const densityBtnHeight = density === 'compact' ? '36px' : '40px';

    return {
      ...draftColors,
      ...draftRadii,
      ...draftTypography,
      '--space-4': densitySpace,
      '--card-padding': densityPadding,
      '--button-height': densityBtnHeight,
      '--modal-blur': backdropBlur,
    };
  }, [draftColors, draftRadii, draftTypography, density, backdropBlur]);

  /* Color change handler */
  const handleColorChange = useCallback((key: keyof PaletteTokens, value: string) => {
    setDraftColors((prev) => ({ ...prev, [key]: value }));
  }, []);

  /* Radius change handler */
  const handleRadiusChange = useCallback((key: keyof RadiiTokens, pxValue: number) => {
    setDraftRadii((prev) => ({ ...prev, [key]: `${pxValue}px` }));
  }, []);

  /* Extract SemanticColors object from draft tokens */
  const getSemanticOverrides = useCallback((): Partial<SemanticColors> => {
    return {
      bg: draftColors['--color-bg'],
      surface: draftColors['--color-surface'],
      card: draftColors['--color-card'],
      text: draftColors['--color-text'],
      textSecondary: draftColors['--color-text-secondary'],
      primary: draftColors['--color-primary'],
      primaryForeground: draftColors['--color-primary-foreground'],
      border: draftColors['--color-border'],
    };
  }, [draftColors]);

  /* ============================================================================
     ACTION HANDLERS: Publish, Reset, Rollback, Export, Import
     ============================================================================ */

  /* Publish changes to localStorage & ThemeContext */
  const handlePublish = useCallback(() => {
    const semanticOverrides = getSemanticOverrides();
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('mcq.theme.custom_overrides.v1', JSON.stringify(semanticOverrides));
      }
    } catch (err) {
      console.error('Failed to write to localStorage', err);
    }

    /* Push version to ThemeHistoryManager */
    const history = ThemeHistoryManager.getHistory();
    const lastVersion = history.length > 0 ? history[history.length - 1]?.version : 0;
    const nextVersion = (lastVersion ?? 0) + 1;
    const config: ThemeConfig = {
      name: `Custom Theme v${nextVersion}`,
      version: nextVersion,
      theme: activeTheme,
      tokens: {
        ...draftColors,
        ...draftRadii,
        ...draftTypography,
      },
    };
    try { ThemeHistoryManager.pushVersion(config); }
    catch { toast.error('Theme history could not be saved. Check browser storage and retry.'); return; }

    /* Apply custom overrides to context and DOM */
    setCustomOverrides(semanticOverrides);

    /* Write directly to root style for immediate application */
    if (typeof document !== 'undefined') {
      for (const [key, value] of Object.entries(draftColors)) {
        document.documentElement.style.setProperty(key, value);
      }
      for (const [key, value] of Object.entries(draftRadii)) {
        document.documentElement.style.setProperty(key, value);
      }
    }

    toast.success(`Theme v${nextVersion} published successfully`);
  }, [activeTheme, draftColors, draftRadii, draftTypography, getSemanticOverrides, setCustomOverrides]);

  /* Factory Reset: Restore defaults */
  const handleFactoryReset = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem('mcq.theme.custom_overrides.v1');
      }
    } catch {}

    resetOverrides();
    setDraftColors(DEFAULT_PALETTE);
    setDraftRadii(DEFAULT_RADII);
    setDraftTypography(DEFAULT_TYPOGRAPHY);
    setDensity('comfortable');

    /* Clean root styles */
    if (typeof document !== 'undefined') {
      for (const key of Object.keys(DEFAULT_PALETTE)) {
        document.documentElement.style.removeProperty(key);
      }
      for (const key of Object.keys(DEFAULT_RADII)) {
        document.documentElement.style.removeProperty(key);
      }
    }

    toast.success('Reset to factory defaults');
  }, [resetOverrides]);

  /* Version Rollback */
  const handleRollback = useCallback(() => {
    let previous: ThemeConfig | null;
    try { previous = ThemeHistoryManager.rollback(); }
    catch { toast.error('Theme history could not be restored. Check browser storage and retry.'); return; }
    if (!previous) {
      toast.info('No previous version available in history to rollback');
      return;
    }

    /* Restore tokens */
    if (previous.tokens) {
      const restoredColors: Partial<PaletteTokens> = {};
      const restoredRadii: Partial<RadiiTokens> = {};
      for (const [k, v] of Object.entries(previous.tokens)) {
        if (ownKey(DEFAULT_PALETTE, k)) restoredColors[k] = v;
        if (ownKey(DEFAULT_RADII, k)) restoredRadii[k] = v;
      }
      setDraftColors((prev) => ({ ...prev, ...restoredColors }));
      setDraftRadii((prev) => ({ ...prev, ...restoredRadii }));

      const semanticOverrides: Partial<SemanticColors> = {
        bg: restoredColors['--color-bg'] ?? draftColors['--color-bg'],
        surface: restoredColors['--color-surface'] ?? draftColors['--color-surface'],
        card: restoredColors['--color-card'] ?? draftColors['--color-card'],
        text: restoredColors['--color-text'] ?? draftColors['--color-text'],
        textSecondary: restoredColors['--color-text-secondary'] ?? draftColors['--color-text-secondary'],
        primary: restoredColors['--color-primary'] ?? draftColors['--color-primary'],
        primaryForeground: restoredColors['--color-primary-foreground'] ?? draftColors['--color-primary-foreground'],
        border: restoredColors['--color-border'] ?? draftColors['--color-border'],
      };

      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem('mcq.theme.custom_overrides.v1', JSON.stringify(semanticOverrides));
        }
      } catch {}

      setCustomOverrides(semanticOverrides);

      if (typeof document !== 'undefined') {
        for (const [key, value] of Object.entries(previous.tokens)) {
          document.documentElement.style.setProperty(key, value);
        }
      }
    }

    if (previous.theme) {
      setTheme(previous.theme);
    }

    toast.success(`Rolled back to version ${previous.version} (${previous.name})`);
  }, [draftColors, setCustomOverrides, setTheme]);

  /* Export theme configuration as validated JSON */
  const handleOpenExport = useCallback(() => {
    const history = ThemeHistoryManager.getHistory();
    const lastItem = history.length > 0 ? history[history.length - 1] : undefined;
    const currentVersion = lastItem?.version ?? 1;
    const config: ThemeConfig = {
      name: `Custom Theme v${currentVersion}`,
      version: currentVersion,
      theme: activeTheme,
      tokens: {
        ...draftColors,
        ...draftRadii,
        ...draftTypography,
      },
    };

    const formatted = JSON.stringify(config, null, 2);
    setJsonText(formatted);
    setJsonModalMode('export');
  }, [activeTheme, draftColors, draftRadii, draftTypography]);

  /* Open Import Dialog */
  const handleOpenImport = useCallback(() => {
    setJsonText('');
    setJsonModalMode('import');
  }, []);

  /* Submit Import */
  const handleApplyImport = useCallback(() => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      toast.error(`Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to read JSON'}`);
      return;
    }

    const result = ThemeConfigSchema.safeParse(parsed);
    if (!result.success) {
      toast.error(`Validation error: ${result.error.message}`);
      return;
    }

    const { theme, tokens, name, version } = result.data;
    try { ThemeHistoryManager.pushVersion(result.data); }
    catch { toast.error('Theme history could not be saved. Check browser storage and retry.'); return; }

    /* Update draft colors and radii */
    const importedColors: Partial<PaletteTokens> = {};
    const importedRadii: Partial<RadiiTokens> = {};
    for (const [k, v] of Object.entries(tokens)) {
      if (ownKey(DEFAULT_PALETTE, k)) importedColors[k] = v;
      if (ownKey(DEFAULT_RADII, k)) importedRadii[k] = v;
    }
    setDraftColors((prev) => ({ ...prev, ...importedColors }));
    setDraftRadii((prev) => ({ ...prev, ...importedRadii }));

    const semanticOverrides: Partial<SemanticColors> = {
      bg: importedColors['--color-bg'] ?? draftColors['--color-bg'],
      surface: importedColors['--color-surface'] ?? draftColors['--color-surface'],
      card: importedColors['--color-card'] ?? draftColors['--color-card'],
      text: importedColors['--color-text'] ?? draftColors['--color-text'],
      textSecondary: importedColors['--color-text-secondary'] ?? draftColors['--color-text-secondary'],
      primary: importedColors['--color-primary'] ?? draftColors['--color-primary'],
      primaryForeground: importedColors['--color-primary-foreground'] ?? draftColors['--color-primary-foreground'],
      border: importedColors['--color-border'] ?? draftColors['--color-border'],
    };

    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('mcq.theme.custom_overrides.v1', JSON.stringify(semanticOverrides));
      }
    } catch {}

    setCustomOverrides(semanticOverrides);

    if (theme) {
      setTheme(theme);
    }

    if (typeof document !== 'undefined') {
      for (const [key, value] of Object.entries(tokens)) {
        document.documentElement.style.setProperty(key, value);
      }
    }

    toast.success(`Theme "${name}" (v${version}) imported successfully`);
    setJsonModalMode(null);
  }, [draftColors, jsonText, setCustomOverrides, setTheme]);

  /* RBAC Permission Guard */
  if (!isAuthorized) {
    return (
      <section className="admin-access-state" style={{ padding: '48px 24px', textAlign: 'center' }}>
        <h1 style={{ fontSize: '24px', color: '#ff4500' }}>Access restricted</h1>
        <p style={{ color: '#8e8e93', marginTop: '8px' }}>
          Your administrative role does not include manage_settings permission.
        </p>
        <Link
          to="/admin"
          style={{
            display: 'inline-block',
            marginTop: '16px',
            color: '#ff4500',
            textDecoration: 'none',
            fontWeight: 600,
          }}
        >
          Return to Control Center overview
        </Link>
      </section>
    );
  }

  /* ============================================================================
     RENDER
     ============================================================================ */

  return (
    <div className="admin-theme-container">
      {/* Top Header & Global Actions */}
      <header className="admin-theme-header">
        <div className="admin-theme-header-left">
          <div className="admin-theme-title-row">
            <h1 className="admin-theme-title">Visual Theme Manager</h1>
            <span className="admin-theme-badge">
              Active: {activeTheme.toUpperCase()}
            </span>
          </div>
          <p className="admin-theme-subtitle">
            Enterprise design token customizer, WCAG AA compliance auditor, and multi-device preview.
          </p>
        </div>

        <div className="admin-theme-header-actions">
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={handleOpenImport}
            title="Import configuration JSON"
          >
            <Upload size={15} />
            <span>Import</span>
          </button>

          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={handleOpenExport}
            title="Export configuration JSON"
          >
            <Download size={15} />
            <span>Export</span>
          </button>

          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={handleRollback}
            title="Rollback to previous published version"
          >
            <History size={15} />
            <span>Rollback</span>
          </button>

          <button
            type="button"
            className="admin-btn admin-btn-danger"
            onClick={handleFactoryReset}
            title="Reset to factory defaults"
          >
            <RotateCcw size={15} />
            <span>Reset Defaults</span>
          </button>

          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={handlePublish}
            title="Publish changes across platform"
          >
            <Save size={15} />
            <span>Publish Changes</span>
          </button>
        </div>
      </header>

      {/* Main 2-Column Workspace */}
      <div className="admin-theme-workspace">
        {/* Left Column: Interactive Controls */}
        <aside className="admin-theme-controls-panel">
          {/* 1. Base Theme Preset */}
          <div className="admin-theme-card">
            <div className="admin-card-header">
              <h3 className="admin-card-title">
                <Palette size={16} color="var(--admin-accent)" />
                <span>Base Theme Foundation</span>
              </h3>
            </div>
            <div className="admin-theme-selector-grid">
              {THEME_NAMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`admin-theme-radio-btn ${activeTheme === t ? 'active' : ''}`}
                  onClick={() => setTheme(t)}
                >
                  <span style={{ textTransform: 'capitalize' }}>{t}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 2. Color Palette Editor & WCAG AA Contrast */}
          <div className="admin-theme-card">
            <div className="admin-card-header">
              <div>
                <h3 className="admin-card-title">
                  <Sparkles size={16} color="var(--admin-accent)" />
                  <span>Semantic Color Palette</span>
                </h3>
                <p className="admin-card-subtitle">Tune colors with real-time WCAG AA validation</p>
              </div>
            </div>

            <div className="admin-color-rows">
              {[
                { key: '--color-bg' as const, label: 'Canvas Background' },
                { key: '--color-surface' as const, label: 'Surface Background' },
                { key: '--color-card' as const, label: 'Card Background' },
                { key: '--color-text' as const, label: 'Primary Text' },
                { key: '--color-text-secondary' as const, label: 'Secondary Text' },
                { key: '--color-primary' as const, label: 'Accent / Primary' },
                { key: '--color-primary-foreground' as const, label: 'Primary Foreground' },
                { key: '--color-border' as const, label: 'Hairline Border' },
              ].map(({ key, label }) => {
                const hexVal = draftColors[key];
                return (
                  <div key={key} className="admin-color-item">
                    <div className="admin-color-info">
                      <span className="admin-color-label">{label}</span>
                      <span className="admin-color-token">{key}</span>
                    </div>
                    <div className="admin-color-input-group">
                      <input
                        type="color"
                        aria-label={`${label} picker`}
                        className="admin-color-picker-swatch"
                        value={hexVal.startsWith('#') && hexVal.length === 7 ? hexVal : '#000000'}
                        onChange={(e) => handleColorChange(key, e.target.value)}
                      />
                      <input
                        type="text"
                        aria-label={`${label} hex value`}
                        className="admin-color-text-input"
                        value={hexVal}
                        onChange={(e) => handleColorChange(key, e.target.value)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Real-time WCAG AA Contrast Audits */}
            <div className="admin-contrast-audits">
              <div className="admin-contrast-row">
                <span className="admin-contrast-label">Text vs Surface</span>
                <span
                  className={`admin-contrast-badge ${
                    contrastChecks.textSurface.ratio >= 7.0
                      ? 'pass-aaa'
                      : contrastChecks.textSurface.passesAA
                      ? 'pass-aa'
                      : contrastChecks.textSurface.passesLarge
                      ? 'warning-large'
                      : 'fail'
                  }`}
                >
                  {contrastChecks.textSurface.passesAA ? (
                    <CheckCircle2 size={12} />
                  ) : (
                    <AlertTriangle size={12} />
                  )}
                  {contrastChecks.textSurface.formatted}{' '}
                  {contrastChecks.textSurface.ratio >= 7.0
                    ? '(WCAG AAA)'
                    : contrastChecks.textSurface.passesAA
                    ? '(WCAG AA)'
                    : '(Fails Normal)'}
                </span>
              </div>

              <div className="admin-contrast-row">
                <span className="admin-contrast-label">Text vs Canvas</span>
                <span
                  className={`admin-contrast-badge ${
                    contrastChecks.textBg.passesAA ? 'pass-aa' : 'fail'
                  }`}
                >
                  {contrastChecks.textBg.passesAA ? (
                    <CheckCircle2 size={12} />
                  ) : (
                    <AlertTriangle size={12} />
                  )}
                  {contrastChecks.textBg.formatted}
                </span>
              </div>

              <div className="admin-contrast-row">
                <span className="admin-contrast-label">Primary Foreground vs Primary</span>
                <span
                  className={`admin-contrast-badge ${
                    contrastChecks.primary.passesAA ? 'pass-aa' : contrastChecks.primary.passesLarge ? 'warning-large' : 'fail'
                  }`}
                >
                  {contrastChecks.primary.passesAA ? (
                    <CheckCircle2 size={12} />
                  ) : (
                    <AlertTriangle size={12} />
                  )}
                  {contrastChecks.primary.formatted}
                </span>
              </div>
            </div>
          </div>

          {/* 3. Corner Radius Sliders (Squircle Geometry) */}
          <div className="admin-theme-card">
            <div className="admin-card-header">
              <h3 className="admin-card-title">
                <Sliders size={16} color="var(--admin-accent)" />
                <span>Corner Radii (Squircle)</span>
              </h3>
            </div>
            <div className="admin-color-rows">
              {[
                { key: '--radius-sm' as const, label: 'Small Radius (Badges/Tags)', min: 2, max: 12 },
                { key: '--radius-control' as const, label: 'Control Radius (Buttons/Inputs)', min: 4, max: 16 },
                { key: '--radius-md' as const, label: 'Medium Radius', min: 6, max: 20 },
                { key: '--radius-container' as const, label: 'Container Radius (Cards)', min: 8, max: 28 },
                { key: '--radius-lg' as const, label: 'Large Radius (Modals/Overlays)', min: 12, max: 36 },
              ].map(({ key, label, min, max }) => {
                const numVal = parseInt(draftRadii[key], 10);
                return (
                  <div key={key} className="admin-slider-item">
                    <div className="admin-slider-header">
                      <span className="admin-slider-name">{label}</span>
                      <span className="admin-slider-value">{draftRadii[key]}</span>
                    </div>
                    <input
                      type="range"
                      aria-label={label}
                      min={min}
                      max={max}
                      value={numVal}
                      className="admin-range-slider"
                      onChange={(e) => handleRadiusChange(key, parseInt(e.target.value, 10))}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Density & Spacing Controls */}
          <div className="admin-theme-card">
            <div className="admin-card-header">
              <h3 className="admin-card-title">
                <Layers size={16} color="var(--admin-accent)" />
                <span>Spacing & Density</span>
              </h3>
            </div>
            <div className="admin-segmented-group">
              <button
                type="button"
                className={`admin-segmented-btn ${density === 'comfortable' ? 'active' : ''}`}
                onClick={() => setDensity('comfortable')}
              >
                Comfortable (Standard)
              </button>
              <button
                type="button"
                className={`admin-segmented-btn ${density === 'compact' ? 'active' : ''}`}
                onClick={() => setDensity('compact')}
              >
                Compact (High-Density)
              </button>
            </div>
          </div>

          {/* 5. Typography Scale */}
          <div className="admin-theme-card">
            <div className="admin-card-header">
              <h3 className="admin-card-title">
                <Type size={16} color="var(--admin-accent)" />
                <span>Typography Controls</span>
              </h3>
            </div>
            <div className="admin-slider-item">
              <div className="admin-slider-header">
                <span className="admin-slider-name">Base Font Size (min 16px for iOS zoom prevention)</span>
                <span className="admin-slider-value">{draftTypography['--font-size-base']}</span>
              </div>
              <input
                type="range"
                aria-label="Base Font Size"
                min={16}
                max={22}
                value={parseInt(draftTypography['--font-size-base'], 10)}
                className="admin-range-slider"
                onChange={(e) =>
                  setDraftTypography((prev) => ({
                    ...prev,
                    '--font-size-base': `${e.target.value}px`,
                  }))
                }
              />
            </div>
          </div>

          {/* 6. Overlays & Modals */}
          <div className="admin-theme-card">
            <div className="admin-card-header">
              <h3 className="admin-card-title">
                <Maximize2 size={16} color="var(--admin-accent)" />
                <span>Modal & Overlay Blur</span>
              </h3>
            </div>
            <div className="admin-segmented-group">
              {['8px', '16px', '24px'].map((blur) => (
                <button
                  key={blur}
                  type="button"
                  className={`admin-segmented-btn ${backdropBlur === blur ? 'active' : ''}`}
                  onClick={() => setBackdropBlur(blur)}
                >
                  {blur}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Right Column: Responsive Live Preview Frame */}
        <main className="admin-theme-preview-panel">
          {/* Viewport Switcher Toolbar */}
          <div className="admin-viewport-toolbar">
            <div className="admin-viewport-label">
              <Eye size={16} />
              <span>Live Component Preview</span>
            </div>

            <div className="admin-segmented-group">
              <button
                type="button"
                className={`admin-segmented-btn ${viewport === 'desktop' ? 'active' : ''}`}
                onClick={() => setViewport('desktop')}
                title="Desktop View (1200px)"
              >
                <Monitor size={14} />
                <span>Desktop (1200px)</span>
              </button>

              <button
                type="button"
                className={`admin-segmented-btn ${viewport === 'tablet' ? 'active' : ''}`}
                onClick={() => setViewport('tablet')}
                title="Tablet View (768px)"
              >
                <Tablet size={14} />
                <span>Tablet (768px)</span>
              </button>

              <button
                type="button"
                className={`admin-segmented-btn ${viewport === 'mobile' ? 'active' : ''}`}
                onClick={() => setViewport('mobile')}
                title="Mobile View (375px)"
              >
                <Smartphone size={14} />
                <span>Mobile (375px)</span>
              </button>
            </div>
          </div>

          {/* The Responsive Preview Container */}
          <div
            className="admin-theme-preview-frame"
            style={{
              width: VIEWPORT_PRESETS[viewport],
              maxWidth: '100%',
              ...previewStyles,
            }}
          >
            {/* Mock Browser Header */}
            <div className="preview-window-chrome">
              <div className="preview-window-dots">
                <div className="preview-dot" />
                <div className="preview-dot" />
                <div className="preview-dot" />
              </div>
              <div className="preview-address-bar">
                https://quizfocus.app/quiz/sample-preview
              </div>
              <TypedBadge variant="accent">
                {viewport.toUpperCase()} • {VIEWPORT_PRESETS[viewport]}
              </TypedBadge>
            </div>

            {/* Mock Page Content Rendering Shared UI Components */}
            <div className="preview-canvas-content">
              {/* Header Showcase */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <h2 style={{ fontSize: '20px', fontWeight: 700, margin: 0, color: 'var(--color-text)' }}>
                    Sample Interactive Quiz
                  </h2>
                  <p style={{ fontSize: '13px', margin: '4px 0 0', color: 'var(--color-text-secondary)' }}>
                    Previewing button variants, input states, option cards, and progress bar
                  </p>
                </div>
                <TypedButton
                  variant="outline"
                  size="sm"
                  onClick={() => setPreviewModalOpen(true)}
                >
                  Modal Preview
                </TypedButton>
              </div>

              {/* Progress Bar Component */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', fontSize: '12px' }}>
                  <span style={{ color: 'var(--color-text-secondary)' }}>Progress</span>
                  <span style={{ fontWeight: 700, color: 'var(--color-primary)' }}>68%</span>
                </div>
                <TypedProgressBar value={68} max={100} />
              </div>

              {/* Shared Button Variants Showcase */}
              <div>
                <p className="preview-section-title">Button Variants</p>
                <div className="preview-btn-row" style={{ marginTop: '8px' }}>
                  <TypedButton variant="primary">Primary Action</TypedButton>
                  <TypedButton variant="secondary">Secondary Action</TypedButton>
                  <TypedButton variant="outline">Outline Action</TypedButton>
                  <TypedButton variant="danger">Danger Action</TypedButton>
                </div>
              </div>

              {/* Shared Badges Showcase */}
              <div>
                <p className="preview-section-title">Status Badges</p>
                <div className="preview-badges-row" style={{ marginTop: '8px' }}>
                  <TypedBadge variant="default">Default</TypedBadge>
                  <TypedBadge variant="accent">Accent</TypedBadge>
                  <TypedBadge variant="success">Success</TypedBadge>
                  <TypedBadge variant="warning">Warning</TypedBadge>
                  <TypedBadge variant="danger">Danger</TypedBadge>
                </div>
              </div>

              {/* Form Input Component with minimum 16px font-size */}
              <div>
                <p className="preview-section-title">Interactive Inputs</p>
                <div style={{ display: 'grid', gridTemplateColumns: viewport === 'mobile' ? '1fr' : '1fr 1fr', gap: '12px', marginTop: '8px' }}>
                  <TypedInput
                    label="Student Email"
                    placeholder="student@example.com"
                    value={testInputText}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTestInputText(e.target.value)}
                    inputStyle={{ fontSize: '16px' }}
                  />
                  <TypedInput
                    label="Focus Verification"
                    placeholder="Enter code"
                    error="Invalid or expired session token"
                    onChange={() => {}}
                    inputStyle={{ fontSize: '16px' }}
                  />
                </div>
              </div>

              {/* Real OptionCard / Quiz Preview */}
              <div className="preview-quiz-card">
                <div className="preview-quiz-header">
                  <TypedBadge variant="accent">Question 4 of 20</TypedBadge>
                  <button
                    type="button"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--color-primary)',
                      fontSize: '12px',
                      cursor: 'pointer',
                      fontWeight: 600,
                    }}
                    onClick={() => setRevealFeedback((prev) => !prev)}
                  >
                    {revealFeedback ? 'Hide Answers' : 'Reveal Feedback'}
                  </button>
                </div>

                <p className="preview-quiz-prompt">
                  What is the primary function of chlorophyll in photosynthesis?
                </p>

                <div className="preview-options-list">
                  <OptionCard
                    option={{
                      optionId: 'opt-1',
                      label: 'Absorbs light energy and drives electron transfer reactions',
                    }}
                    isSelected={selectedOption === 'opt-1'}
                    isCorrect={true}
                    shouldRevealFeedback={revealFeedback}
                    questionId="sample-q-1"
                    onSelect={(id) => setSelectedOption(id)}
                  />

                  <OptionCard
                    option={{
                      optionId: 'opt-2',
                      label: 'Directly synthesizes structural cellular cellulose',
                    }}
                    isSelected={selectedOption === 'opt-2'}
                    isCorrect={false}
                    shouldRevealFeedback={revealFeedback}
                    questionId="sample-q-1"
                    onSelect={(id) => setSelectedOption(id)}
                  />

                  <OptionCard
                    option={{
                      optionId: 'opt-3',
                      label: 'Catalyzes complete anaerobic glycolysis during respiration',
                    }}
                    isSelected={selectedOption === 'opt-3'}
                    isCorrect={false}
                    shouldRevealFeedback={revealFeedback}
                    questionId="sample-q-1"
                    onSelect={(id) => setSelectedOption(id)}
                  />
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* Interactive Modal Preview Overlay */}
      {previewModalOpen && (
        <div
          className="admin-theme-dialog-overlay"
          style={{ backdropFilter: `blur(${backdropBlur})` }}
          onClick={() => setPreviewModalOpen(false)}
        >
          <div
            className="admin-theme-dialog"
            style={{
              borderRadius: draftRadii['--radius-lg'],
              background: draftColors['--color-surface'],
              borderColor: draftColors['--color-border'],
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="admin-theme-dialog-title" style={{ color: draftColors['--color-text'] }}>
                Portalled Modal Preview
              </h3>
              <button
                type="button"
                onClick={() => setPreviewModalOpen(false)}
                style={{ background: 'none', border: 'none', color: draftColors['--color-text-secondary'], cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ color: draftColors['--color-text-secondary'], fontSize: '14px', margin: 0 }}>
              This dialog demonstrates portalled modal backdrop blur ({backdropBlur}), custom border radius ({draftRadii['--radius-lg']}), and surface elevation.
            </p>
            <div className="admin-theme-dialog-actions">
              <TypedButton variant="secondary" onClick={() => setPreviewModalOpen(false)}>
                Cancel
              </TypedButton>
              <TypedButton variant="primary" onClick={() => setPreviewModalOpen(false)}>
                Confirm Action
              </TypedButton>
            </div>
          </div>
        </div>
      )}

      {/* JSON Import / Export Modal */}
      {jsonModalMode && (
        <div className="admin-theme-dialog-overlay" onClick={() => setJsonModalMode(null)}>
          <div className="admin-theme-dialog" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="admin-theme-dialog-title">
                {jsonModalMode === 'export' ? 'Export Theme Configuration' : 'Import Theme Configuration'}
              </h3>
              <button
                type="button"
                onClick={() => setJsonModalMode(null)}
                style={{ background: 'none', border: 'none', color: '#8e8e93', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ color: '#8e8e93', fontSize: '13px', margin: 0 }}>
              {jsonModalMode === 'export'
                ? 'Copy or download the validated JSON configuration schema below.'
                : 'Paste valid ThemeConfig JSON to import and apply customized tokens.'}
            </p>

            <textarea
              className="admin-theme-json-area"
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder="Paste ThemeConfigSchema JSON here..."
              readOnly={jsonModalMode === 'export'}
            />

            <div className="admin-theme-dialog-actions">
              {jsonModalMode === 'export' ? (
                <>
                  <button
                    type="button"
                    className="admin-btn admin-btn-secondary"
                    onClick={() => {
                      navigator.clipboard?.writeText(jsonText);
                      toast.success('JSON copied to clipboard');
                    }}
                  >
                    <Copy size={15} />
                    <span>Copy JSON</span>
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-primary"
                    onClick={() => {
                      const blob = new Blob([jsonText], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `quizfocus-theme-export-${Date.now()}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                      toast.success('Downloaded theme configuration');
                    }}
                  >
                    <Download size={15} />
                    <span>Download File</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="admin-btn admin-btn-secondary"
                    onClick={() => setJsonModalMode(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-primary"
                    onClick={handleApplyImport}
                  >
                    <Upload size={15} />
                    <span>Validate & Apply</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
