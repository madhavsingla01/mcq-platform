import React, { useMemo, useState } from 'react';
import { List, type RowComponentProps } from 'react-window';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FolderPlus,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Library,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  CHALLENGE_MAX_QUESTIONS,
  type BuilderMode,
  type BuilderQuestion,
  type BuilderQuestionType,
  type BuilderSection,
  type ValidationIssue,
} from '../types';

export interface QuestionNavigatorProps {
  questions: BuilderQuestion[];
  sections?: BuilderSection[];
  activeQuestionId: string | null;
  selectedQuestionIds: string[];
  bulkMode: boolean;
  mode: BuilderMode;
  isLocked: boolean;
  issuesByQuestionId: Record<string, ValidationIssue[]>;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
  onSelectActive: (questionId: string) => void;
  onToggleSelect: (questionId: string) => void;
  onToggleBulkMode: () => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onAddQuestion: (sectionId?: string | null) => void;
  onDuplicateQuestion?: (index: number) => void;
  onDeleteQuestion?: (index: number) => void;
  onOpenBank: () => void;
  onAddSection?: (title: string) => void;
  onRenameSection?: (sectionId: string, title: string) => void;
  onDeleteSection?: (sectionId: string) => void;
  onAssignQuestionSection?: (questionId: string, sectionId: string | null) => void;
}

const TYPE_SHORT_LABELS: Record<BuilderQuestionType, string> = {
  multiple_choice: 'MCQ',
  checkboxes: 'Multi',
  dropdown: 'Select',
  true_false: 'T/F',
  short_answer: 'Text',
};

type NavigatorFilter = 'all' | 'incomplete' | 'issues' | 'media';

type VirtualEntry =
  | { kind: 'section'; key: string; section: BuilderSection; count: number }
  | { kind: 'ungrouped'; key: string; count: number }
  | { kind: 'question'; key: string; question: BuilderQuestion; index: number };

interface VirtualRowExtraProps {
  entries: VirtualEntry[];
  activeQuestionId: string | null;
  selectedSet: Set<string>;
  bulkMode: boolean;
  isLocked: boolean;
  issuesByQuestionId: Record<string, ValidationIssue[]>;
  questionsLength: number;
  challengeCapReached: boolean;
  onSelectActive: (questionId: string) => void;
  onCloseMobile?: (() => void) | undefined;
  onToggleSelect: (questionId: string) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onDuplicateQuestion?: ((index: number) => void) | undefined;
  onDeleteQuestion?: ((index: number) => void) | undefined;
}

function isQuestionIncomplete(question: BuilderQuestion, qIssues: ValidationIssue[]): boolean {
  if (qIssues.some((issue) => issue.severity === 'error')) return true;
  if (!question.question.trim() && question.accessibilityMedia.length === 0) return true;
  if (question.type === 'short_answer') return !question.correctAnswerText.trim();
  const filled = question.options.filter(
    (opt) => opt.text.trim().length > 0 || (opt.accessibilityMedia?.length ?? 0) > 0
  );
  return filled.length < 2 || !question.options.some((opt) => opt.isCorrect);
}

function renderQuestionRow({
  question,
  index,
  isActive,
  isSelected,
  bulkMode,
  isLocked,
  qIssues,
  questionsLength,
  challengeCapReached,
  dropTarget,
  onSelectActive,
  onCloseMobile,
  onToggleSelect,
  onReorder,
  onDuplicateQuestion,
  onDeleteQuestion,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  question: BuilderQuestion;
  index: number;
  isActive: boolean;
  isSelected: boolean;
  bulkMode: boolean;
  isLocked: boolean;
  qIssues: ValidationIssue[];
  questionsLength: number;
  challengeCapReached: boolean;
  dropTarget: boolean;
  onSelectActive: (questionId: string) => void;
  onCloseMobile?: (() => void) | undefined;
  onToggleSelect: (questionId: string) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onDuplicateQuestion?: ((index: number) => void) | undefined;
  onDeleteQuestion?: ((index: number) => void) | undefined;
  onDragStart?: (index: number) => void;
  onDragOver?: (event: React.DragEvent<HTMLDivElement>, index: number) => void;
  onDrop?: (event: React.DragEvent<HTMLDivElement>, index: number) => void;
  onDragEnd?: () => void;
}) {
  const hasError = qIssues.some((issue) => issue.severity === 'error');
  const hasWarning = !hasError && qIssues.some((issue) => issue.severity === 'warning');
  const incomplete = !hasError && isQuestionIncomplete(question, qIssues);
  const hasMedia =
    question.accessibilityMedia.length > 0 ||
    (question.explanationMedia?.length ?? 0) > 0 ||
    question.options.some((opt) => (opt.accessibilityMedia?.length ?? 0) > 0);
  const snippet =
    question.question.trim() ||
    (question.accessibilityMedia.length > 0 ? 'Attached accessible media' : 'Untitled question');

  return (
    <div
      key={question.id}
      role="listitem"
      draggable={!isLocked && Boolean(onDragStart)}
      onDragStart={onDragStart ? () => onDragStart(index) : undefined}
      onDragOver={onDragOver ? (event) => onDragOver(event, index) : undefined}
      onDrop={onDrop ? (event) => onDrop(event, index) : undefined}
      onDragEnd={onDragEnd}
      className={[
        'uqb-nav-item',
        isActive ? 'is-active' : '',
        isSelected ? 'is-selected' : '',
        dropTarget ? 'is-drop-target' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {(bulkMode || isSelected) && (
        <button
          type="button"
          className={`uqb-nav-check ${isSelected ? 'is-checked' : ''}`}
          onClick={() => onToggleSelect(question.id)}
          aria-label={`Select question ${index + 1}`}
          aria-pressed={isSelected}
        >
          {isSelected && <Check size={12} aria-hidden="true" />}
        </button>
      )}

      {!bulkMode && !isLocked && (
        <span className="uqb-nav-drag" aria-hidden="true" title="Drag to reorder">
          <GripVertical size={14} />
        </span>
      )}

      <button
        type="button"
        className="uqb-nav-jump"
        onClick={() => {
          onSelectActive(question.id);
          onCloseMobile?.();
        }}
        aria-current={isActive ? 'step' : undefined}
      >
        <div className="uqb-nav-item-top">
          <span className="uqb-nav-index">Q{index + 1}</span>
          <span className="uqb-nav-type">{TYPE_SHORT_LABELS[question.type]}</span>
          <span className="uqb-nav-points">{Math.max(1, question.marks || 1)}p</span>
          {hasMedia && <ImageIcon size={12} className="uqb-nav-media-icon" aria-label="Has media" />}
          <span
            className={[
              'uqb-nav-status',
              hasError ? 'is-error' : hasWarning || incomplete ? 'is-warning' : 'is-valid',
            ].join(' ')}
            title={
              hasError
                ? qIssues.find((i) => i.severity === 'error')?.message
                : incomplete
                  ? 'Incomplete prompt or answer'
                  : hasWarning
                    ? qIssues[0]?.message
                    : 'Complete'
            }
          >
            {hasError ? (
              <AlertCircle size={13} aria-label="Has validation error" />
            ) : hasWarning || incomplete ? (
              <AlertTriangle size={13} aria-label="Incomplete or warning" />
            ) : (
              <CheckCircle2 size={13} aria-label="Ready" />
            )}
          </span>
        </div>
        <p className="uqb-nav-snippet">{snippet}</p>
      </button>

      {!isLocked && (
        <div className="uqb-nav-order-btns">
          <button
            type="button"
            className="uqb-icon-tiny"
            disabled={index === 0}
            onClick={() => onReorder(index, index - 1)}
            aria-label={`Move question ${index + 1} up`}
            title="Move up"
          >
            <ChevronUp size={13} />
          </button>
          <button
            type="button"
            className="uqb-icon-tiny"
            disabled={index === questionsLength - 1}
            onClick={() => onReorder(index, index + 1)}
            aria-label={`Move question ${index + 1} down`}
            title="Move down"
          >
            <ChevronDown size={13} />
          </button>
          {onDuplicateQuestion && (
            <button
              type="button"
              className="uqb-icon-tiny"
              disabled={challengeCapReached}
              onClick={() => onDuplicateQuestion(index)}
              aria-label={`Duplicate question ${index + 1}`}
              title="Duplicate"
            >
              <Copy size={12} />
            </button>
          )}
          {onDeleteQuestion && (
            <button
              type="button"
              className="uqb-icon-tiny"
              disabled={questionsLength <= 1}
              onClick={() => onDeleteQuestion(index)}
              aria-label={`Delete question ${index + 1}`}
              title="Delete"
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const VirtualNavigatorRow = ({
  ariaAttributes,
  index,
  style,
  entries,
  activeQuestionId,
  selectedSet,
  bulkMode,
  isLocked,
  issuesByQuestionId,
  questionsLength,
  challengeCapReached,
  onSelectActive,
  onCloseMobile,
  onToggleSelect,
  onReorder,
  onDuplicateQuestion,
  onDeleteQuestion,
}: RowComponentProps<VirtualRowExtraProps>) => {
  const entry = entries[index];
  if (!entry) return null;

  if (entry.kind === 'section') {
    return (
      <div style={style} {...ariaAttributes} className="uqb-nav-section-row">
        <span className="uqb-nav-section-title">{entry.section.title}</span>
        <span className="uqb-tag-pill">{entry.count}</span>
      </div>
    );
  }
  if (entry.kind === 'ungrouped') {
    return (
      <div style={style} {...ariaAttributes} className="uqb-nav-section-row">
        <span className="uqb-nav-section-title">Ungrouped Questions</span>
        <span className="uqb-tag-pill">{entry.count}</span>
      </div>
    );
  }

  return (
    <div style={style} {...ariaAttributes}>
      {renderQuestionRow({
        question: entry.question,
        index: entry.index,
        isActive: entry.question.id === activeQuestionId,
        isSelected: selectedSet.has(entry.question.id),
        bulkMode,
        isLocked,
        qIssues: issuesByQuestionId[entry.question.id] ?? [],
        questionsLength,
        challengeCapReached,
        dropTarget: false,
        onSelectActive,
        onCloseMobile,
        onToggleSelect,
        onReorder,
        onDuplicateQuestion,
        onDeleteQuestion,
      })}
    </div>
  );
};

export const QuestionNavigator: React.FC<QuestionNavigatorProps> = ({
  questions,
  sections = [],
  activeQuestionId,
  selectedQuestionIds,
  bulkMode,
  mode,
  isLocked,
  issuesByQuestionId,
  isOpenMobile = false,
  onCloseMobile,
  onSelectActive,
  onToggleSelect,
  onToggleBulkMode,
  onReorder,
  onAddQuestion,
  onDuplicateQuestion,
  onDeleteQuestion,
  onOpenBank,
  onAddSection,
  onRenameSection,
  onDeleteSection,
}) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<NavigatorFilter>('all');
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [showSectionAdd, setShowSectionAdd] = useState(false);

  const selectedSet = new Set(selectedQuestionIds);
  const totalMarks = questions.reduce((sum, q) => sum + Math.max(1, q.marks || 1), 0);
  const atChallengeCap = mode === 'challenge' && questions.length >= CHALLENGE_MAX_QUESTIONS;

  const indexedQuestions = useMemo(
    () => questions.map((question, index) => ({ question, index })),
    [questions]
  );

  const filteredQuestions = useMemo(() => {
    const queryLower = searchQuery.trim().toLowerCase();
    return indexedQuestions.filter(({ question }) => {
      const qIssues = issuesByQuestionId[question.id] ?? [];
      if (filterMode === 'issues' && qIssues.length === 0) return false;
      if (filterMode === 'incomplete' && !isQuestionIncomplete(question, qIssues)) return false;
      if (filterMode === 'media') {
        const hasMedia =
          question.accessibilityMedia.length > 0 ||
          (question.explanationMedia?.length ?? 0) > 0 ||
          question.options.some((o) => (o.accessibilityMedia?.length ?? 0) > 0);
        if (!hasMedia) return false;
      }
      if (sectionFilter === 'ungrouped' && question.sectionId) return false;
      if (sectionFilter !== 'all' && sectionFilter !== 'ungrouped' && question.sectionId !== sectionFilter) {
        return false;
      }
      if (queryLower) {
        const haystack = [
          question.question,
          question.category,
          question.explanation,
          ...(question.tags ?? []),
          ...question.options.map((o) => o.text),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(queryLower)) return false;
      }
      return true;
    });
  }, [indexedQuestions, issuesByQuestionId, filterMode, sectionFilter, searchQuery]);

  const flatEntries = useMemo<VirtualEntry[]>(() => {
    if (sections.length === 0) {
      return filteredQuestions.map(({ question, index }) => ({
        kind: 'question',
        key: question.id,
        question,
        index,
      }));
    }

    const entries: VirtualEntry[] = [];
    for (const sec of sections) {
      const members = filteredQuestions.filter(({ question }) => question.sectionId === sec.id);
      if (sectionFilter === 'all' || sectionFilter === sec.id) {
        entries.push({ kind: 'section', key: `sec-${sec.id}`, section: sec, count: members.length });
        for (const m of members) {
          entries.push({ kind: 'question', key: m.question.id, question: m.question, index: m.index });
        }
      }
    }

    const ungrouped = filteredQuestions.filter(
      ({ question }) => !question.sectionId || !sections.some((s) => s.id === question.sectionId)
    );
    if (ungrouped.length > 0 && (sectionFilter === 'all' || sectionFilter === 'ungrouped')) {
      entries.push({ kind: 'ungrouped', key: 'sec-ungrouped', count: ungrouped.length });
      for (const m of ungrouped) {
        entries.push({ kind: 'question', key: m.question.id, question: m.question, index: m.index });
      }
    }

    return entries;
  }, [sections, filteredQuestions, sectionFilter]);

  const handleDragStart = (index: number) => {
    if (isLocked) return;
    setDragIndex(index);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>, index: number) => {
    if (isLocked || dragIndex === null) return;
    event.preventDefault();
    if (dropTargetIndex !== index) {
      setDropTargetIndex(index);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>, targetIndex: number) => {
    event.preventDefault();
    if (isLocked || dragIndex === null) {
      setDragIndex(null);
      setDropTargetIndex(null);
      return;
    }
    if (dragIndex !== targetIndex) {
      onReorder(dragIndex, targetIndex);
    }
    setDragIndex(null);
    setDropTargetIndex(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDropTargetIndex(null);
  };

  const handleCreateSection = (event: React.FormEvent) => {
    event.preventDefault();
    const clean = newSectionTitle.trim();
    if (!clean || !onAddSection) return;
    onAddSection(clean);
    setNewSectionTitle('');
    setShowSectionAdd(false);
  };

  const useVirtualized = flatEntries.length > 30;
  const activeSectionTarget =
    sectionFilter !== 'all' && sectionFilter !== 'ungrouped' ? sectionFilter : null;

  return (
    <aside
      className={`uqb-navigator ${isOpenMobile ? 'is-mobile-open' : ''}`}
      aria-label="Question navigator"
    >
      <div className="uqb-nav-header">
        <div className="uqb-nav-title-row">
          <span className="uqb-nav-title">
            <Layers size={15} aria-hidden="true" />
            <span>Navigator</span>
          </span>
          <span className="uqb-nav-meta-pill">
            {mode === 'challenge'
              ? `${questions.length}/${CHALLENGE_MAX_QUESTIONS}`
              : `${questions.length} Qs`}
            {' · '}
            {totalMarks} pts
          </span>
        </div>

        <div className="uqb-nav-header-actions">
          <button
            type="button"
            className={`uqb-chip-btn ${bulkMode || selectedQuestionIds.length > 0 ? 'is-active' : ''}`}
            onClick={onToggleBulkMode}
            disabled={isLocked || questions.length === 0}
            aria-pressed={bulkMode}
          >
            {bulkMode ? 'Done' : 'Bulk select'}
          </button>
          {onAddSection && !isLocked && (
            <button
              type="button"
              className="uqb-chip-btn"
              onClick={() => setShowSectionAdd((v) => !v)}
              aria-expanded={showSectionAdd}
              title="Add quiz section"
            >
              <FolderPlus size={13} aria-hidden="true" />
              <span>+ Section</span>
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              className="uqb-chip-btn uqb-mobile-only"
              onClick={onCloseMobile}
              aria-label="Close question navigator"
            >
              Close
            </button>
          )}
        </div>

        {showSectionAdd && onAddSection && (
          <form className="uqb-nav-section-form" onSubmit={handleCreateSection}>
            <input
              type="text"
              className="uqb-input"
              placeholder="New section title..."
              aria-label="New section title"
              value={newSectionTitle}
              onChange={(e) => setNewSectionTitle(e.target.value)}
            />
            <button type="submit" className="uqb-chip-btn is-active">
              Add
            </button>
          </form>
        )}

        <div className="uqb-nav-search-wrap">
          <div className="uqb-search-field">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              className="uqb-input"
              placeholder="Search questions..."
              aria-label="Search questions in navigator"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="uqb-nav-filter-row" role="group" aria-label="Filter questions">
            {(['all', 'incomplete', 'issues', 'media'] as const).map((modeKey) => (
              <button
                key={modeKey}
                type="button"
                className={`uqb-chip-btn ${filterMode === modeKey ? 'is-active' : ''}`}
                onClick={() => setFilterMode(modeKey)}
              >
                {modeKey === 'all'
                  ? 'All'
                  : modeKey === 'incomplete'
                    ? 'Incomplete'
                    : modeKey === 'issues'
                      ? 'Issues'
                      : 'Media'}
              </button>
            ))}
          </div>
          {sections.length > 0 && (
            <select
              className="uqb-select"
              aria-label="Filter by section"
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
            >
              <option value="all">All sections ({questions.length})</option>
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.title}
                </option>
              ))}
              <option value="ungrouped">Ungrouped</option>
            </select>
          )}
        </div>
      </div>

      <div className="uqb-nav-list" role={useVirtualized ? undefined : 'list'}>
        {questions.length === 0 ? (
          <div className="uqb-nav-empty">
            <p>No questions yet.</p>
            <span>Add a question or import one from your Question Bank.</span>
          </div>
        ) : filteredQuestions.length === 0 ? (
          <div className="uqb-nav-empty">
            <p>No matching questions.</p>
            <span>Clear search or filter chips to view all questions.</span>
          </div>
        ) : useVirtualized ? (
          <List
            defaultHeight={380}
            rowCount={flatEntries.length}
            rowHeight={(idx) => (flatEntries[idx]?.kind === 'question' ? 76 : 36)}
            rowComponent={VirtualNavigatorRow}
            rowProps={{
              entries: flatEntries,
              activeQuestionId,
              selectedSet,
              bulkMode,
              isLocked,
              issuesByQuestionId,
              questionsLength: questions.length,
              challengeCapReached: atChallengeCap,
              onSelectActive,
              onCloseMobile,
              onToggleSelect,
              onReorder,
              onDuplicateQuestion,
              onDeleteQuestion,
            }}
          />
        ) : (
          flatEntries.map((entry) => {
            if (entry.kind === 'section') {
              return (
                <div key={entry.key} className="uqb-nav-section-row">
                  <span className="uqb-nav-section-title">{entry.section.title}</span>
                  <div className="uqb-nav-section-actions">
                    <span className="uqb-tag-pill">{entry.count}</span>
                    {onRenameSection && !isLocked && (
                      <button
                        type="button"
                        className="uqb-icon-tiny"
                        title="Rename section"
                        aria-label={`Rename section ${entry.section.title}`}
                        onClick={() => {
                          const nextName = window.prompt('Section title:', entry.section.title);
                          if (nextName && nextName.trim()) {
                            onRenameSection(entry.section.id, nextName.trim());
                          }
                        }}
                      >
                        Edit
                      </button>
                    )}
                    {onDeleteSection && !isLocked && (
                      <button
                        type="button"
                        className="uqb-icon-tiny"
                        title="Delete section"
                        aria-label={`Delete section ${entry.section.title}`}
                        onClick={() => onDeleteSection(entry.section.id)}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            }
            if (entry.kind === 'ungrouped') {
              return (
                <div key={entry.key} className="uqb-nav-section-row">
                  <span className="uqb-nav-section-title">General</span>
                  <span className="uqb-tag-pill">{entry.count}</span>
                </div>
              );
            }
            return renderQuestionRow({
              question: entry.question,
              index: entry.index,
              isActive: entry.question.id === activeQuestionId,
              isSelected: selectedSet.has(entry.question.id),
              bulkMode,
              isLocked,
              qIssues: issuesByQuestionId[entry.question.id] ?? [],
              questionsLength: questions.length,
              challengeCapReached: atChallengeCap,
              dropTarget: dropTargetIndex === entry.index,
              onSelectActive,
              onCloseMobile,
              onToggleSelect,
              onReorder,
              onDuplicateQuestion,
              onDeleteQuestion,
              onDragStart: handleDragStart,
              onDragOver: handleDragOver,
              onDrop: handleDrop,
              onDragEnd: handleDragEnd,
            });
          })
        )}
      </div>

      <div className="uqb-nav-footer">
        <button
          type="button"
          className="uqb-nav-footer-primary"
          onClick={() => onAddQuestion(activeSectionTarget)}
          disabled={isLocked || atChallengeCap}
        >
          <Plus size={15} aria-hidden="true" />
          <span>{atChallengeCap ? 'Challenge Cap (10)' : 'Add Question'}</span>
        </button>
        <button
          type="button"
          className="uqb-nav-footer-secondary"
          onClick={onOpenBank}
          disabled={isLocked || atChallengeCap}
        >
          <Library size={15} aria-hidden="true" />
          <span>Question Bank</span>
        </button>
      </div>
    </aside>
  );
};

export default QuestionNavigator;
