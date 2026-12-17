import React from 'react';
import { History, RefreshCw, RotateCcw, Save, X } from 'lucide-react';
import type { BuilderRevisionSummary, RevisionSource } from '../types';

export interface VersionHistoryPanelProps {
  quizId: string | null;
  revisions: BuilderRevisionSummary[];
  loading: boolean;
  restoringId: string | null;
  isLocked: boolean;
  onRefresh: () => void;
  onRestore: (revisionId: string) => void;
  onSaveDraftNow: () => void;
  onClose: () => void;
}

const SOURCE_LABELS: Record<RevisionSource, string> = {
  autosave: 'Autosave',
  manual_draft: 'Draft',
  publish: 'Published',
  edit: 'Edited',
  restore: 'Restored',
};

function formatRevisionTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const VersionHistoryPanel: React.FC<VersionHistoryPanelProps> = ({
  quizId,
  revisions,
  loading,
  restoringId,
  isLocked,
  onRefresh,
  onRestore,
  onSaveDraftNow,
  onClose,
}) => {
  return (
    <aside className="uqb-side-panel" aria-label="Version history">
      <div className="uqb-panel-header">
        <div className="uqb-panel-title-wrap">
          <History size={16} aria-hidden="true" />
          <div>
            <h3>Version History</h3>
            <p>Authoring checkpoints &amp; rollback</p>
          </div>
        </div>
        <div className="uqb-panel-header-actions">
          {quizId && (
            <button
              type="button"
              className="uqb-icon-btn"
              onClick={onRefresh}
              aria-label="Refresh version history"
              title="Refresh"
            >
              <RefreshCw size={15} className={loading ? 'uqb-spin' : ''} />
            </button>
          )}
          <button
            type="button"
            className="uqb-icon-btn"
            onClick={onClose}
            aria-label="Close Version History panel"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {isLocked && (
        <div className="uqb-panel-notice">
          Restoring previous question snapshots is disabled once participant attempts exist.
        </div>
      )}

      <div className="uqb-panel-body">
        {!quizId ? (
          <div className="uqb-panel-empty">
            <p>Version history starts once this draft is synced to the server.</p>
            <button
              type="button"
              className="uqb-insert-btn"
              onClick={onSaveDraftNow}
              style={{ marginTop: 10 }}
            >
              <Save size={14} aria-hidden="true" />
              <span>Save Draft Now</span>
            </button>
          </div>
        ) : loading && revisions.length === 0 ? (
          <div className="uqb-panel-empty">Loading revision history...</div>
        ) : revisions.length === 0 ? (
          <div className="uqb-panel-empty">
            No server snapshots recorded yet. Save draft or publish changes to create version v1.
          </div>
        ) : (
          revisions.map((rev, index) => {
            const isLatest = index === 0;
            const isRestoring = restoringId === rev._id;
            return (
              <div key={rev._id} className="uqb-revision-card">
                <div className="uqb-revision-top">
                  <span className="uqb-revision-version">v{rev.revision}</span>
                  <span className={`uqb-revision-badge is-${rev.source}`}>
                    {SOURCE_LABELS[rev.source]}
                  </span>
                  <span className="uqb-revision-time">{formatRevisionTime(rev.createdAt)}</span>
                </div>
                <p className="uqb-revision-summary">
                  {rev.summary || `${rev.questionCount} questions · ${rev.totalMarks} pts`}
                </p>
                <div className="uqb-revision-footer">
                  <span>
                    {rev.questionCount} Qs · {rev.totalMarks} pts
                  </span>
                  {isLatest ? (
                    <span className="uqb-current-tag">Current</span>
                  ) : (
                    <button
                      type="button"
                      className="uqb-insert-btn"
                      disabled={isLocked || Boolean(restoringId)}
                      onClick={() => onRestore(rev._id)}
                    >
                      <RotateCcw size={13} aria-hidden="true" />
                      <span>{isRestoring ? 'Restoring...' : 'Restore'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};

export default VersionHistoryPanel;
