import { semanticThemes } from '../../../design-system/tokens/semantic';
import React from 'react';
import { Palette, Layout, Eye, Keyboard, Check, Monitor } from 'lucide-react';
import { useSettingsStore, normalizeTheme } from '../../../store/settingsStore.js';
import { SettingsSection, SettingsRow, SettingsToggle, SettingsSelect } from './SettingsSection';
import PersonalThemeSettings from './PersonalThemeSettings';

const THEME_DESCRIPTIONS = [
  {
    id: 'black',
    label: 'Black',
    tagline: 'Default OLED',
    description: 'Pure black canvas, high contrast, minimalist QuizFocus default',
    canvas: '#000000',
    surface: '#111111',
    text: '#FFFFFF',
    accent: '#FF4500',
    border: 'rgba(255, 255, 255, 0.12)',
  },
  {
    id: 'light',
    label: 'Light',
    tagline: 'Clean & Crisp',
    description: 'Light canvas with warm tones and accessible dark orange accents',
    canvas: '#F8F9FA',
    surface: '#FFFFFF',
    text: '#111827',
    accent: '#C73A00',
    border: '#E5E7EB',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    tagline: 'Slate Navy',
    description: 'Deep navy-slate canvas with electric sky-blue accents',
    canvas: '#0B0F19',
    surface: '#161B26',
    text: '#F1F5F9',
    accent: '#38BDF8',
    border: 'rgba(56, 189, 248, 0.20)',
  },
  {
    id: 'high-contrast',
    label: 'High Contrast',
    tagline: 'WCAG AAA 7:1',
    description: 'Pure black canvas, stark white text, vibrant yellow accent, 2px borders',
    canvas: '#000000',
    surface: '#000000',
    text: '#FFFFFF',
    accent: '#FFFF00',
    border: '#FFFFFF',
    isHighContrast: true,
  },
  {
    id: 'system',
    label: 'System',
    tagline: 'Dynamic OS Sync',
    description: 'Automatically follows your operating system dark and light mode',
    canvas: 'linear-gradient(135deg, #000000 50%, #F8F9FA 50%)',
    surface: 'linear-gradient(135deg, #111111 50%, #FFFFFF 50%)',
    text: 'linear-gradient(135deg, #FFFFFF 50%, #111827 50%)',
    accent: 'linear-gradient(135deg, #FF4500 50%, #C73A00 50%)',
    border: 'rgba(255, 255, 255, 0.18)',
    isSystem: true,
  },
];

export const THEME_OPTIONS = THEME_DESCRIPTIONS.map(option => {
  if (option.id === 'system') return option;
  const theme = semanticThemes[option.id];
  return { ...option, canvas: theme.colors.bg, surface: theme.colors.surface, text: theme.colors.text,
    accent: theme.colors.primary, border: theme.colors.border };
});

const THEME_IDS = THEME_OPTIONS.map((t) => t.id);

export function AppearanceSettings() {
  const settings = useSettingsStore();
  const update = settings.updatePreference;

  const activeTheme = normalizeTheme(settings.theme || 'black');

  const handleThemeChange = (nextTheme) => {
    const normalized = normalizeTheme(nextTheme);
    if (normalized === activeTheme) return; // Prevent duplicate dispatch

    if (typeof settings.setTheme === 'function') {
      settings.setTheme(normalized);
    } else if (typeof update === 'function') {
      update('theme', normalized);
    }
  };

  const handleKeyDown = (e, currentId) => {
    const currentIndex = THEME_IDS.indexOf(currentId);
    if (currentIndex === -1) return;

    let nextIndex = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      nextIndex = (currentIndex + 1) % THEME_IDS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      nextIndex = (currentIndex - 1 + THEME_IDS.length) % THEME_IDS.length;
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleThemeChange(currentId);
      return;
    }

    if (nextIndex !== -1) {
      const nextId = THEME_IDS[nextIndex];
      handleThemeChange(nextId);
      if (typeof document !== 'undefined') {
        const nextButton = document.querySelector(`[data-theme-option="${nextId}"]`);
        nextButton?.focus();
      }
    }
  };

  return (
    <div className="settings-tab-panel">
      <style>{`
        .theme-preview-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
          gap: 12px;
          width: 100%;
          box-sizing: border-box;
        }
        .theme-preview-card {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          background: var(--color-surface, #111111);
          border: 1px solid var(--color-border, rgba(255, 255, 255, 0.1));
          border-radius: var(--radius-lg, 12px);
          padding: 10px;
          cursor: pointer;
          text-align: left;
          outline: none;
          position: relative;
          transition: transform 120ms cubic-bezier(0.23, 1, 0.32, 1),
                      border-color 160ms cubic-bezier(0.23, 1, 0.32, 1),
                      box-shadow 160ms cubic-bezier(0.23, 1, 0.32, 1);
          -webkit-tap-highlight-color: transparent;
          touch-action: manipulation;
          user-select: none;
        }
        .theme-preview-card:hover {
          border-color: var(--color-primary, #FF4500);
        }
        .theme-preview-card:active {
          transform: scale(0.97);
        }
        .theme-preview-card:focus-visible {
          outline: none;
          box-shadow: 0 0 0 2px var(--color-bg, #000000), 0 0 0 4px var(--color-border-focus, #FF4500);
        }
        .theme-preview-card.active,
        .theme-preview-card.selected {
          border-color: var(--color-primary, #FF4500);
          box-shadow: 0 0 0 1px var(--color-primary, #FF4500), 0 4px 16px rgba(0, 0, 0, 0.25);
        }
        .theme-card-preview-window {
          width: 100%;
          height: 56px;
          border-radius: var(--radius-md, 8px);
          border: 1px solid rgba(255, 255, 255, 0.1);
          overflow: hidden;
          display: flex;
          flex-direction: column;
          box-sizing: border-box;
          margin-bottom: 8px;
        }
        .theme-preview-mini-header {
          height: 14px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 6px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        }
        .theme-preview-mini-dots {
          display: flex;
          gap: 3px;
        }
        .theme-preview-mini-dots span {
          width: 4px;
          height: 4px;
          border-radius: 50%;
        }
        .theme-preview-mini-body {
          flex: 1;
          padding: 4px 6px;
          display: flex;
          align-items: center;
        }
        .theme-preview-mini-surface {
          width: 100%;
          height: 100%;
          border-radius: 4px;
          border: 1px solid rgba(255, 255, 255, 0.08);
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 6px;
        }
        .theme-preview-mini-text {
          width: 40%;
          height: 4px;
          border-radius: 2px;
          opacity: 0.8;
        }
        .theme-preview-mini-accent {
          width: 16px;
          height: 8px;
          border-radius: 2px;
        }
        .theme-card-swatches {
          display: flex;
          align-items: center;
          gap: 5px;
          margin-bottom: 8px;
        }
        .theme-swatch {
          width: 14px;
          height: 14px;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.15);
          display: inline-block;
          box-sizing: border-box;
          flex-shrink: 0;
        }
        .theme-card-info {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .theme-card-header-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .theme-card-label {
          font-size: 13px;
          font-weight: 600;
          color: var(--color-text, #ffffff);
        }
        .theme-card-tagline {
          font-size: 11px;
          color: var(--color-text-secondary, #a1a1aa);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .theme-card-check-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: var(--color-primary, #FF4500);
          color: var(--color-primary-foreground, #FFFFFF);
        }
        [data-theme="high-contrast"] .theme-preview-card:focus-visible {
          outline: 3px solid #FFFF00 !important;
          outline-offset: 2px !important;
          box-shadow: none !important;
        }
        [data-theme="high-contrast"] .theme-preview-card.active {
          border: 2px solid #FFFF00 !important;
        }
      `}</style>

      <div className="settings-panel-hero">
        <h2 className="settings-panel-title">Appearance &amp; Accessibility</h2>
      </div>

      <PersonalThemeSettings />
      <SettingsSection
        title="Theme"
        icon={Palette}
        description="Choose QuizFocus appearance mode across all workspaces and components."
      >
        <div className="theme-preview-grid" role="radiogroup" aria-label="Theme selection">
          {THEME_OPTIONS.map((t) => {
            const isSelected = activeTheme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                data-theme-option={t.id}
                aria-label={t.label}
                aria-checked={isSelected}
                tabIndex={isSelected ? 0 : -1}
                className={`theme-preview-card ${isSelected ? 'active selected' : ''}`}
                onClick={() => handleThemeChange(t.id)}
                onKeyDown={(e) => handleKeyDown(e, t.id)}
              >
                {/* Miniature Preview Mockup */}
                <div
                  className="theme-card-preview-window"
                  style={{ background: t.canvas, borderColor: t.border }}
                >
                  <div className="theme-preview-mini-header" style={{ borderColor: t.border }}>
                    <div className="theme-preview-mini-dots">
                      <span style={{ background: t.accent }} />
                      <span style={{ background: 'rgba(128,128,128,0.4)' }} />
                    </div>
                    {t.isSystem && (
                      <Monitor size={10} style={{ color: '#a1a1aa' }} aria-hidden="true" />
                    )}
                  </div>
                  <div className="theme-preview-mini-body">
                    <div
                      className="theme-preview-mini-surface"
                      style={{ background: t.surface, borderColor: t.border }}
                    >
                      <div className="theme-preview-mini-text" style={{ background: t.text }} />
                      <div className="theme-preview-mini-accent" style={{ background: t.accent }} />
                    </div>
                  </div>
                </div>

                {/* Swatches Row */}
                <div className="theme-card-swatches" aria-label={`${t.label} palette swatches`}>
                  <span
                    className="theme-swatch theme-swatch-canvas"
                    title="Canvas"
                    style={{ background: t.canvas }}
                  />
                  <span
                    className="theme-swatch theme-swatch-surface"
                    title="Surface"
                    style={{ background: t.surface }}
                  />
                  <span
                    className="theme-swatch theme-swatch-accent"
                    title="Accent"
                    style={{ background: t.accent }}
                  />
                  <span
                    className="theme-swatch theme-swatch-text"
                    title="Text"
                    style={{ background: t.text }}
                  />
                </div>

                {/* Label & Details */}
                <div className="theme-card-info">
                  <div className="theme-card-header-row">
                    <span className="theme-card-label">{t.label}</span>
                    {isSelected && (
                      <span className="theme-card-check-badge" aria-hidden="true">
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                  </div>
                  <span className="theme-card-tagline">{t.tagline}</span>
                </div>
              </button>
            );
          })}
        </div>
      </SettingsSection>

      <SettingsSection title="Reading & layout" icon={Layout}>
        <SettingsRow title="Information density">
          <SettingsSelect
            value={settings.density}
            onChange={(value) => update('density', value)}
            options={[
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'compact', label: 'Compact' },
            ]}
          />
        </SettingsRow>
        <SettingsRow title="Text size">
          <SettingsSelect
            value={settings.fontSize}
            onChange={(value) => update('fontSize', value)}
            options={[
              { value: 'sm', label: 'Small' },
              { value: 'md', label: 'Default' },
              { value: 'lg', label: 'Large' },
            ]}
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Accessibility" icon={Eye}>
        <SettingsRow title="Reduce motion">
          <SettingsToggle checked={settings.reducedMotion} onChange={(value) => update('reducedMotion', value)} />
        </SettingsRow>
        <SettingsRow title="Stronger keyboard focus outlines">
          <SettingsToggle checked={settings.focusMode} onChange={(value) => update('focusMode', value)} />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection title="Keyboard" icon={Keyboard}>
        <SettingsRow title="Enable keyboard shortcuts">
          <SettingsToggle
            checked={settings.keyboardShortcutsEnabled}
            onChange={(value) => update('keyboardShortcutsEnabled', value)}
          />
        </SettingsRow>
      </SettingsSection>
    </div>
  );
}

export default AppearanceSettings;
