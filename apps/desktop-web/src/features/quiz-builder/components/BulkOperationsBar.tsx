import React, { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  BookmarkPlus,
  CheckSquare,
  Copy,
  Trash2,
  X,
} from 'lucide-react';
import { type BulkFieldPatch } from '../editorState';
import {
  CHALLENGE_MAX_QUESTIONS,
  type BuilderDifficulty,
  type BuilderMode,
} from '../types';

export interface BulkOperationsBarProps {
  selectedCount: number;
  totalCount: number;
  mode: BuilderMode;
  isLocked: boolean;
  savingToBank?: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onMoveSelected: (direction: 'top' | 'bottom' | 'up' | 'down') => void;
  onApplyBatchFields: (patch: BulkFieldPatch) => void;
  onSaveSelectedToBank: () => void;
}

const parseDifficultyOption = (val: string): BuilderDifficulty | '' => {
  if (val === 'Beginner' || val === 'Intermediate' || val === 'Advanced') return val;
  return '';
};

export const BulkOperationsBar: React.FC<BulkOperationsBarProps> = ({
  selectedCount,
  totalCount,
  mode,
  isLocked,
  savingToBank = false,
  onSelectAll,
  onClearSelection,
  onDuplicateSelected,
  onDeleteSelected,
  onMoveSelected,
  onApplyBatchFields,
  onSaveSelectedToBank,
}) => {
  const [batchMarks, setBatchMarks] = useState<string>('');
  const [batchDifficulty, setBatchDifficulty] = useState<BuilderDifficulty | ''>('');

  if (selectedCount === 0) return null;

  const canDuplicateMore =
    mode !== 'challenge' || totalCount < CHALLENGE_MAX_QUESTIONS;

  const handleApplyBatch = () => {
    const patch: BulkFieldPatch = {};
    const parsedMarks = Number(batchMarks);
    if (batchMarks.trim() && Number.isFinite(parsedMarks) && parsedMarks >= 1) {
      patch.marks = Math.round(parsedMarks);
    }
    if (batchDifficulty) {
      patch.difficulty = batchDifficulty;
    }
    if (patch.marks !== undefined || patch.difficulty !== undefined) {
      onApplyBatchFields(patch);
      setBatchMarks('');
      setBatchDifficulty('');
    }
  };

  return (
    <div className="uqb-bulk-bar" role="region" aria-label="Bulk question operations">
      <div className="uqb-bulk-summary">
        <span className="uqb-bulk-count">{selectedCount} selected</span>
        <button
          type="button"
          className="uqb-chip-btn"
          onClick={onSelectAll}
          disabled={selectedCount === totalCount}
        >
          <CheckSquare size={13} aria-hidden="true" />
          <span>All ({totalCount})</span>
        </button>
        <button
          type="button"
          className="uqb-chip-btn"
          onClick={onClearSelection}
          aria-label="Clear question selection"
        >
          <X size={13} aria-hidden="true" />
          <span>Clear</span>
        </button>
      </div>

      <div className="uqb-bulk-actions">
        <button
          type="button"
          className="uqb-bulk-btn"
          onClick={() => onMoveSelected('top')}
          disabled={isLocked}
          title="Move selected questions to top"
        >
          <ArrowUpToLine size={14} aria-hidden="true" />
          <span>Top</span>
        </button>
        <button
          type="button"
          className="uqb-bulk-btn"
          onClick={() => onMoveSelected('bottom')}
          disabled={isLocked}
          title="Move selected questions to bottom"
        >
          <ArrowDownToLine size={14} aria-hidden="true" />
          <span>Bottom</span>
        </button>
        <button
          type="button"
          className="uqb-bulk-btn"
          onClick={onDuplicateSelected}
          disabled={isLocked || !canDuplicateMore}
          title="Duplicate selected questions"
        >
          <Copy size={14} aria-hidden="true" />
          <span>Duplicate</span>
        </button>
        <button
          type="button"
          className="uqb-bulk-btn"
          onClick={onSaveSelectedToBank}
          disabled={savingToBank}
          title="Save selected valid questions to Question Bank"
        >
          <BookmarkPlus size={14} aria-hidden="true" />
          <span>{savingToBank ? 'Saving...' : 'Save to Bank'}</span>
        </button>

        <div className="uqb-bulk-batch-group">
          <input
            type="number"
            min={1}
            max={100}
            className="uqb-bulk-mini-input"
            placeholder="Pts"
            value={batchMarks}
            onChange={(e) => setBatchMarks(e.target.value)}
            aria-label="Set points for selected questions"
            disabled={isLocked}
          />
          <select
            className="uqb-bulk-mini-select"
            value={batchDifficulty}
            onChange={(e) => setBatchDifficulty(parseDifficultyOption(e.target.value))}
            aria-label="Set difficulty for selected questions"
            disabled={isLocked}
          >
            <option value="">Difficulty...</option>
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
          <button
            type="button"
            className="uqb-chip-btn is-active"
            onClick={handleApplyBatch}
            disabled={isLocked || (!batchMarks.trim() && !batchDifficulty)}
          >
            Apply
          </button>
        </div>

        <button
          type="button"
          className="uqb-bulk-btn is-danger"
          onClick={onDeleteSelected}
          disabled={isLocked}
          title="Delete selected questions"
        >
          <Trash2 size={14} aria-hidden="true" />
          <span>Delete</span>
        </button>
      </div>
    </div>
  );
};

export default BulkOperationsBar;
