import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Eye,
  History,
  Layers,
  Library,
  Loader2,
  Lock,
  Redo2,
  Save,
  Settings,
  Undo2,
} from 'lucide-react';
import type {
  BuilderMode,
  BuilderOrigin,
  BuilderSyncStatus,
  BuilderValidationReport,
} from '../types';
import { ValidationSummaryPopover } from './ValidationSummaryPopover';

export interface BuilderHeaderProps {
  title: string;
  mode: BuilderMode;
  origin: BuilderOrigin;
  isChallenge: boolean;
  questionCount: number;
  activeIndex: number;
  canUndo: boolean;
  canRedo: boolean;
  isDirty: boolean;
  isLocked: boolean;
  isSubmitting: boolean;
  syncStatus: BuilderSyncStatus;
  validationReport: BuilderValidationReport;
  showBankPanel: boolean;
  showHistoryPanel: boolean;
  showSettingsPanel: boolean;
  onBack: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleMobileNavigator: () => void;
  onToggleBankPanel: () => void;
  onToggleHistoryPanel: () => void;
  onOpenPreview: () => void;
  onToggleSettings: () => void;
  onPrimarySubmit: (asDraft: boolean, visibilityOverride?: 'public' | 'private') => void;
  onJumpToQuestion: (questionId: string) => void;
  onDuplicateEditableCopy?: () => void;
}

function formatSyncTime(ts: number | null): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const BuilderHeader: React.FC<BuilderHeaderProps> = ({
  title,
  mode,
  origin,
  questionCount,
  activeIndex,
  canUndo,
  canRedo,
  isDirty,
  isLocked,
  isSubmitting,
  syncStatus,
  validationReport,
  showBankPanel,
  showHistoryPanel,
  showSettingsPanel,
  onBack,
  onUndo,
  onRedo,
  onToggleMobileNavigator,
  onToggleBankPanel,
  onToggleHistoryPanel,
  onOpenPreview,
  onToggleSettings,
  onPrimarySubmit,
  onJumpToQuestion,
  onDuplicateEditableCopy,
}) => {
  const [showPublishMenu, setShowPublishMenu] = useState(false);
  const [showValidationPopover, setShowValidationPopover] = useState(false);
  const validationAnchorRef = useRef<HTMLDivElement | null>(null);

  const errorCount = validationReport.errors.length;
  const warningCount = validationReport.warnings.length;

  const primaryLabel = isSubmitting
    ? 'Saving...'
    : origin === 'edit'
      ? 'Save Changes'
      : mode === 'challenge'
        ? 'Launch'
        : 'Publish';

  const syncLabel =
    syncStatus.state === 'saving'
      ? 'Saving...'
      : syncStatus.state === 'conflict'
        ? 'Version conflict'
        : syncStatus.state === 'offline'
          ? 'Offline · saved locally'
          : syncStatus.state === 'error'
            ? 'Sync error'
            : syncStatus.state === 'saved' && !isDirty
              ? `Saved ${formatSyncTime(syncStatus.lastSavedAt)}`
              : isDirty
                ? 'Unsaved edits'
                : 'Ready locally';

  return (
    <header className="uqb-header">
      <div className="uqb-header-left">
        <button
          type="button"
          className="uqb-icon-btn"
          onClick={onBack}
          title="Exit Builder"
          aria-label="Exit Quiz Builder"
        >
          <ChevronLeft size={19} />
        </button>

        <button
          type="button"
          className="uqb-icon-btn uqb-mobile-only"
          onClick={onToggleMobileNavigator}
          title="Questions"
          aria-label="Open question navigator"
        >
          <Layers size={17} />
        </button>

        <div className="uqb-header-identity">
          <div className="uqb-header-title-row">
            <span className="uqb-header-title">{title || 'Untitled Quiz'}</span>
            <span className={`uqb-mode-badge ${mode === 'challenge' ? 'is-challenge' : ''}`}>
              {mode === 'challenge' ? 'Challenge' : origin === 'edit' ? 'Editing' : 'Quiz'}
            </span>
            {isLocked && (
              <span className="uqb-lock-pill" title="Questions locked after participant attempts">
                <Lock size={12} aria-hidden="true" />
                <span>Questions Locked</span>
              </span>
            )}
          </div>
          <span className="uqb-header-sub">
            {questionCount > 0
              ? `Question ${Math.max(1, activeIndex + 1)} of ${questionCount}`
              : '0 questions'}
            {' · '}
            {syncLabel}
          </span>
        </div>
      </div>

      <div className="uqb-header-center">
        <div className="uqb-history-controls" role="group" aria-label="Undo and redo history">
          <button
            type="button"
            className="uqb-icon-btn"
            onClick={onUndo}
            disabled={!canUndo || isLocked}
            title="Undo (Ctrl+Z)"
            aria-label="Undo last change"
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="uqb-icon-btn"
            onClick={onRedo}
            disabled={!canRedo || isLocked}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo change"
          >
            <Redo2 size={16} />
          </button>
        </div>

        <div className="uqb-validation-wrap" ref={validationAnchorRef}>
          <button
            type="button"
            className={[
              'uqb-validation-pill',
              errorCount > 0 ? 'is-error' : warningCount > 0 ? 'is-warning' : 'is-ready',
            ].join(' ')}
            onClick={() => setShowValidationPopover((prev) => !prev)}
            aria-expanded={showValidationPopover}
            aria-label="Toggle validation checklist"
          >
            {errorCount > 0 ? (
              <>
                <AlertCircle size={14} aria-hidden="true" />
                <span>{errorCount} issue{errorCount === 1 ? '' : 's'}</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>Ready · {validationReport.readinessScore}%</span>
              </>
            )}
          </button>

          {showValidationPopover && (
            <ValidationSummaryPopover
              report={validationReport}
              onJumpToQuestion={onJumpToQuestion}
              onOpenConfiguration={onToggleSettings}
              onClose={() => setShowValidationPopover(false)}
            />
          )}
        </div>
      </div>

      <div className="uqb-header-right">
        <button
          type="button"
          className={`uqb-tool-btn ${showBankPanel ? 'is-active' : ''}`}
          onClick={onToggleBankPanel}
          aria-pressed={showBankPanel}
          title="Browse Question Bank"
        >
          <Library size={16} aria-hidden="true" />
          <span className="uqb-hide-sm">Bank</span>
        </button>

        <button
          type="button"
          className={`uqb-tool-btn ${showHistoryPanel ? 'is-active' : ''}`}
          onClick={onToggleHistoryPanel}
          aria-pressed={showHistoryPanel}
          title="Version History"
        >
          <History size={16} aria-hidden="true" />
          <span className="uqb-hide-sm">History</span>
        </button>

        <button
          type="button"
          className="uqb-preview-btn"
          onClick={onOpenPreview}
          disabled={questionCount === 0}
          aria-label="Preview quiz as participant"
          title="Preview end-user participant experience"
        >
          <Eye size={16} aria-hidden="true" />
          <span>Preview</span>
        </button>

        <button
          type="button"
          className={`uqb-icon-btn ${showSettingsPanel ? 'is-active' : ''}`}
          onClick={onToggleSettings}
          aria-label="Quiz configuration and rules"
          aria-pressed={showSettingsPanel}
          title="Quiz Configuration"
        >
          <Settings size={17} />
        </button>

        {isLocked && onDuplicateEditableCopy ? (
          <button
            type="button"
            className="uqb-primary-btn"
            onClick={onDuplicateEditableCopy}
          >
            <span>Duplicate Copy</span>
          </button>
        ) : (
          <div className="uqb-split-publish">
            <button
              type="button"
              className="uqb-primary-btn"
              disabled={isSubmitting}
              onClick={() => onPrimarySubmit(false)}
            >
              {isSubmitting ? <Loader2 size={15} className="uqb-spin" /> : <Save size={15} aria-hidden="true" />}
              <span>{primaryLabel}</span>
            </button>
            {origin !== 'edit' && (
              <button
                type="button"
                className="uqb-split-chevron"
                onClick={() => setShowPublishMenu((v) => !v)}
                aria-label="More save and publish options"
                aria-expanded={showPublishMenu}
              >
                <ChevronDown size={14} />
              </button>
            )}

            {showPublishMenu && origin !== 'edit' && (
              <div className="uqb-publish-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="uqb-publish-menu-item"
                  onClick={() => {
                    setShowPublishMenu(false);
                    onPrimarySubmit(true);
                  }}
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="uqb-publish-menu-item"
                  onClick={() => {
                    setShowPublishMenu(false);
                    onPrimarySubmit(false, 'private');
                  }}
                >
                  Publish Privately (Unlisted)
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="uqb-publish-menu-item"
                  onClick={() => {
                    setShowPublishMenu(false);
                    onPrimarySubmit(false, 'public');
                  }}
                >
                  Publish Publicly
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
};

export default BuilderHeader;
