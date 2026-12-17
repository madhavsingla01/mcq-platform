import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Edit3,
  Library,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  type BankQuestionFields,
  type BankQuestionRecord,
} from '../../../../../../contracts/v1/question-bank.js';
import api from '../../../api/axios';
import {
  BankClientError,
  QuestionBankClient,
  type BankPage,
} from '../../../services/question-bank.client';
import { CHALLENGE_MAX_QUESTIONS, type BuilderMode } from '../types';

export interface BankItemOptionSummary {
  optionId?: string | undefined;
  label?: string | undefined;
  text?: string | undefined;
  isCorrect?: boolean | undefined;
  accessibilityMedia?: unknown[] | undefined;
}

export interface BankItemSummary {
  _id: string;
  userId?: string;
  version?: number;
  questionText: string;
  questionType: string;
  options?: BankItemOptionSummary[] | undefined;
  correctAnswer?: unknown;
  explanation?: string | undefined;
  category?: string | undefined;
  difficulty?: string | undefined;
  tags?: string[] | undefined;
  accessibilityMedia?: unknown[] | undefined;
}

export interface BankClientAdapter {
  list(
    filters: {
      page?: number;
      limit?: number;
      search?: string;
      difficulty?: BankQuestionFields['difficulty'];
    },
    signal: AbortSignal
  ): Promise<{ items: BankItemSummary[]; total: number }>;
  create?: (
    fields: BankQuestionFields,
    signal: AbortSignal
  ) => Promise<{ item: BankItemSummary; duplicate?: boolean }>;
  update?: (
    item: BankItemSummary,
    fields: BankQuestionFields,
    signal: AbortSignal
  ) => Promise<BankItemSummary>;
  remove?: (item: BankItemSummary, signal: AbortSignal) => Promise<unknown>;
}

export interface BuilderQuestionBankPanelProps {
  ownerId: string | null | undefined;
  mode: BuilderMode;
  currentQuestionCount: number;
  isLocked: boolean;
  clientOverride?: BankClientAdapter;
  onInsertQuestion: (item: BankItemSummary) => void;
  onClose: () => void;
}

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const parseBankDifficultyFilter = (
  value: string
): BankQuestionFields['difficulty'] | undefined => {
  if (
    value === 'Beginner' ||
    value === 'Intermediate' ||
    value === 'Advanced' ||
    value === 'All Levels'
  ) {
    return value;
  }
  return undefined;
};

function toBankClips(raw: unknown[] | undefined): BankQuestionFields['accessibilityMedia'] {
  if (!Array.isArray(raw)) return [];
  const result: BankQuestionFields['accessibilityMedia'] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const rec = item;
    if ('kind' in rec && 'assetId' in rec) {
      const k = rec.kind === 'audio' ? 'audio' : rec.kind === 'video' ? 'video' : 'image';
      if (typeof rec.assetId === 'string' && rec.assetId) {
        result.push({
          kind: k,
          assetId: rec.assetId,
          label: 'label' in rec && typeof rec.label === 'string' && rec.label ? rec.label : k,
        });
      }
    }
  }
  return result;
}

function toEditableBankRecord(
  item: BankItemSummary,
  ownerId: string
): BankQuestionRecord {
  const diff: BankQuestionFields['difficulty'] =
    parseBankDifficultyFilter(item.difficulty || '') ?? 'Intermediate';
  const rawType = item.questionType;
  const qType: BankQuestionFields['questionType'] =
    rawType === 'checkboxes' ||
    rawType === 'dropdown' ||
    rawType === 'short_answer'
      ? rawType
      : 'multiple_choice';

  return {
    _id: item._id,
    userId: item.userId || ownerId,
    questionText: item.questionText,
    questionType: qType,
    options: (item.options ?? []).map((o, idx) => ({
      optionId: o.optionId || `opt_bank_${idx}`,
      label: o.label || String.fromCharCode(65 + idx),
      text: o.text || '',
      isCorrect: o.isCorrect === true,
      accessibilityMedia: toBankClips(o.accessibilityMedia),
    })),
    correctAnswer:
      typeof item.correctAnswer === 'string'
        ? item.correctAnswer
        : Array.isArray(item.correctAnswer)
          ? item.correctAnswer.filter((v): v is string => typeof v === 'string')
          : null,
    explanation: item.explanation || '',
    category: item.category || 'General',
    difficulty: diff,
    tags: Array.isArray(item.tags) ? item.tags : [],
    accessibilityMedia: toBankClips(item.accessibilityMedia),
    version: typeof item.version === 'number' ? item.version : 1,
    sourceQuizId: null,
    createdAt: '',
    updatedAt: '',
  };
}

export const BuilderQuestionBankPanel: React.FC<BuilderQuestionBankPanelProps> = ({
  ownerId,
  mode,
  currentQuestionCount,
  isLocked,
  clientOverride,
  onInsertQuestion,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [difficulty, setDifficulty] = useState<string>('');
  const [items, setItems] = useState<BankItemSummary[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newPrompt, setNewPrompt] = useState('');
  const [newOptA, setNewOptA] = useState('');
  const [newOptB, setNewOptB] = useState('');
  const [newCorrectIdx, setNewCorrectIdx] = useState(0);
  const [newCategory, setNewCategory] = useState('General');
  const [newDifficulty, setNewDifficulty] = useState<'Beginner' | 'Intermediate' | 'Advanced'>('Intermediate');
  const [submitting, setSubmitting] = useState(false);

  // Edit / Delete state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPrompt, setEditPrompt] = useState('');
  const [editExplanation, setEditExplanation] = useState('');
  const [editDifficulty, setEditDifficulty] = useState<'Beginner' | 'Intermediate' | 'Advanced'>('Intermediate');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const atChallengeCap = mode === 'challenge' && currentQuestionCount >= CHALLENGE_MAX_QUESTIONS;

  const getClient = useCallback((): BankClientAdapter | null => {
    if (clientOverride) return clientOverride;
    if (!ownerId || !OBJECT_ID_PATTERN.test(ownerId)) return null;
    const bankClient = new QuestionBankClient(ownerId, async (request) => {
      const response = await api.request<unknown>({ ...request, timeout: 15000 });
      return response.data;
    });
    return {
      list: async (filters, signal): Promise<{ items: BankItemSummary[]; total: number }> => {
        const page: BankPage = await bankClient.list(filters, signal);
        return {
          items: page.items,
          total: page.total,
        };
      },
      create: async (fields, signal) => bankClient.create(fields, signal),
      update: async (item, fields, signal) =>
        bankClient.update(toEditableBankRecord(item, ownerId), fields, signal),
      remove: async (item, signal) => bankClient.remove(toEditableBankRecord(item, ownerId), signal),
    };
  }, [clientOverride, ownerId]);

  useEffect(() => {
    const adapter = getClient();
    if (!adapter) {
      setItems([]);
      setTotal(0);
      setError('Sign in with a valid account to browse your Question Bank.');
      return undefined;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const diffFilter = parseBankDifficultyFilter(difficulty);
        const pageData = await adapter.list(
          {
            page: 1,
            limit: 20,
            ...(search.trim() ? { search: search.trim() } : {}),
            ...(diffFilter ? { difficulty: diffFilter } : {}),
          },
          controller.signal
        );
        if (!controller.signal.aborted) {
          setItems(pageData.items);
          setTotal(pageData.total);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg =
          err instanceof BankClientError || err instanceof Error
            ? err.message
            : 'Unable to load Question Bank items.';
        setError(msg);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 150);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [getClient, search, difficulty, refreshTick]);

  const adapter = getClient();
  const canCreate = Boolean(adapter?.create);
  const canEdit = Boolean(adapter?.update);
  const canDelete = Boolean(adapter?.remove);

  const handleCreateItem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!adapter?.create || !newPrompt.trim() || !newOptA.trim() || !newOptB.trim()) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const controller = new AbortController();
      const created = await adapter.create(
        {
          questionText: newPrompt.trim(),
          questionType: 'multiple_choice',
          options: [
            { optionId: 'opt_bank_a', label: 'A', text: newOptA.trim(), isCorrect: newCorrectIdx === 0, accessibilityMedia: [] },
            { optionId: 'opt_bank_b', label: 'B', text: newOptB.trim(), isCorrect: newCorrectIdx === 1, accessibilityMedia: [] },
          ],
          correctAnswer: newCorrectIdx === 0 ? 'A' : 'B',
          explanation: '',
          category: newCategory.trim() || 'General',
          difficulty: newDifficulty,
          tags: [],
          accessibilityMedia: [],
        },
        controller.signal
      );
      setNewPrompt('');
      setNewOptA('');
      setNewOptB('');
      setShowCreateForm(false);
      setItems((prev) => [created.item, ...prev.filter((p) => p._id !== created.item._id)]);
      setTotal((t) => t + (created.duplicate ? 0 : 1));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create Question Bank item.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (item: BankItemSummary) => {
    if (!adapter?.update || !editPrompt.trim()) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const controller = new AbortController();
      const base = toEditableBankRecord(item, ownerId || '507f1f77bcf86cd799439011');
      const updated = await adapter.update(
        item,
        {
          questionText: editPrompt.trim(),
          questionType: base.questionType,
          options: base.options,
          correctAnswer: base.correctAnswer,
          explanation: editExplanation.trim(),
          category: base.category,
          difficulty: editDifficulty,
          tags: base.tags,
          accessibilityMedia: base.accessibilityMedia,
        },
        controller.signal
      );
      setItems((prev) => prev.map((it) => (it._id === item._id ? updated : it)));
      setEditingId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update Question Bank item.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteItem = async (item: BankItemSummary) => {
    if (!adapter?.remove) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const controller = new AbortController();
      await adapter.remove(item, controller.signal);
      setItems((prev) => prev.filter((it) => it._id !== item._id));
      setTotal((t) => Math.max(0, t - 1));
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete Question Bank item.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside className="uqb-side-panel" aria-label="Question Bank">
      <div className="uqb-panel-header">
        <div className="uqb-panel-title-wrap">
          <Library size={16} aria-hidden="true" />
          <div>
            <h3>Question Bank</h3>
            <p>{total} reusable question{total === 1 ? '' : 's'} (copy-on-insert)</p>
          </div>
        </div>
        <div className="uqb-panel-header-actions">
          {canCreate && (
            <button
              type="button"
              className="uqb-chip-btn is-active"
              onClick={() => setShowCreateForm((v) => !v)}
              aria-expanded={showCreateForm}
            >
              <Plus size={13} aria-hidden="true" />
              <span>New</span>
            </button>
          )}
          <button
            type="button"
            className="uqb-icon-btn"
            onClick={() => setRefreshTick((v) => v + 1)}
            aria-label="Refresh question bank"
            title="Refresh"
          >
            <RefreshCw size={15} className={loading ? 'uqb-spin' : ''} />
          </button>
          <button
            type="button"
            className="uqb-icon-btn"
            onClick={onClose}
            aria-label="Close Question Bank panel"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {showCreateForm && canCreate && (
        <form className="uqb-bank-create-form" onSubmit={handleCreateItem}>
          <input
            type="text"
            className="uqb-input"
            placeholder="Bank question prompt..."
            aria-label="New bank question prompt"
            value={newPrompt}
            onChange={(e) => setNewPrompt(e.target.value)}
            required
          />
          <div className="uqb-two-col">
            <input
              type="text"
              className="uqb-input"
              placeholder="Option A"
              aria-label="New bank option A"
              value={newOptA}
              onChange={(e) => setNewOptA(e.target.value)}
              required
            />
            <input
              type="text"
              className="uqb-input"
              placeholder="Option B"
              aria-label="New bank option B"
              value={newOptB}
              onChange={(e) => setNewOptB(e.target.value)}
              required
            />
          </div>
          <div className="uqb-two-col">
            <select
              className="uqb-select"
              aria-label="Correct bank option"
              value={newCorrectIdx}
              onChange={(e) => setNewCorrectIdx(Number(e.target.value))}
            >
              <option value={0}>Correct: Option A</option>
              <option value={1}>Correct: Option B</option>
            </select>
            <select
              className="uqb-select"
              aria-label="New bank question difficulty"
              value={newDifficulty}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'Beginner' || v === 'Intermediate' || v === 'Advanced') {
                  setNewDifficulty(v);
                }
              }}
            >
              <option value="Beginner">Beginner</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Advanced">Advanced</option>
            </select>
          </div>
          <input
            type="text"
            className="uqb-input"
            placeholder="Category (e.g. General)"
            aria-label="New bank question category"
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
          />
          <div className="uqb-bank-card-actions">
            <button type="submit" className="uqb-insert-btn" disabled={submitting}>
              <Check size={13} aria-hidden="true" />
              <span>Save to Bank</span>
            </button>
            <button type="button" className="uqb-chip-btn" onClick={() => setShowCreateForm(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="uqb-panel-filters">
        <div className="uqb-search-field">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search saved questions..."
            aria-label="Search Question Bank"
            className="uqb-input"
          />
        </div>
        <select
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value)}
          aria-label="Filter by difficulty"
          className="uqb-select"
        >
          <option value="">All difficulties</option>
          <option value="Beginner">Beginner (Easy)</option>
          <option value="Intermediate">Intermediate (Medium)</option>
          <option value="Advanced">Advanced (Hard)</option>
          <option value="All Levels">All Levels</option>
        </select>
      </div>

      {actionError && (
        <div className="uqb-panel-notice is-error" role="alert">
          {actionError}
        </div>
      )}

      {atChallengeCap && (
        <div className="uqb-panel-notice">
          Challenge limit ({CHALLENGE_MAX_QUESTIONS} questions) reached. Remove one before inserting.
        </div>
      )}

      {isLocked && (
        <div className="uqb-panel-notice">
          Questions are read-only once attempts exist. Duplicate as a copy to modify questions.
        </div>
      )}

      <div className="uqb-panel-body">
        {loading && items.length === 0 ? (
          <div className="uqb-panel-empty">Loading reusable questions...</div>
        ) : error ? (
          <div className="uqb-panel-empty is-error">{error}</div>
        ) : items.length === 0 ? (
          <div className="uqb-panel-empty">
            No bank questions matched. Save questions from any builder card to reuse them across quizzes.
          </div>
        ) : (
          items.map((item) => {
            const isEditing = editingId === item._id;
            const isDeleting = confirmDeleteId === item._id;
            return (
              <div key={item._id} className="uqb-bank-card">
                <div className="uqb-bank-card-meta">
                  <span className="uqb-tag-pill">{item.difficulty || 'Intermediate'}</span>
                  <span className="uqb-tag-pill">{item.category || 'General'}</span>
                  <span className="uqb-tag-pill">{item.questionType || 'multiple_choice'}</span>
                </div>

                {isEditing ? (
                  <div className="uqb-bank-edit-form">
                    <textarea
                      rows={2}
                      className="uqb-textarea"
                      aria-label="Edit bank question prompt"
                      value={editPrompt}
                      onChange={(e) => setEditPrompt(e.target.value)}
                    />
                    <input
                      type="text"
                      className="uqb-input"
                      aria-label="Edit bank question explanation"
                      placeholder="Explanation..."
                      value={editExplanation}
                      onChange={(e) => setEditExplanation(e.target.value)}
                    />
                    <select
                      className="uqb-select"
                      aria-label="Edit bank question difficulty"
                      value={editDifficulty}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === 'Beginner' || v === 'Intermediate' || v === 'Advanced') {
                          setEditDifficulty(v);
                        }
                      }}
                    >
                      <option value="Beginner">Beginner</option>
                      <option value="Intermediate">Intermediate</option>
                      <option value="Advanced">Advanced</option>
                    </select>
                    <div className="uqb-bank-card-actions">
                      <button
                        type="button"
                        className="uqb-insert-btn"
                        disabled={submitting}
                        onClick={() => {
                          void handleSaveEdit(item);
                        }}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="uqb-chip-btn"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="uqb-bank-card-text">{item.questionText}</p>
                    <div className="uqb-bank-card-footer">
                      <span>
                        {Array.isArray(item.options) && item.options.length > 0
                          ? `${item.options.length} options`
                          : 'Short answer'}
                      </span>
                      <div className="uqb-bank-card-actions">
                        {canEdit && (
                          <button
                            type="button"
                            className="uqb-icon-tiny"
                            aria-label={`Edit bank question ${item.questionText}`}
                            title="Edit bank item"
                            onClick={() => {
                              setEditingId(item._id);
                              setEditPrompt(item.questionText);
                              setEditExplanation(item.explanation || '');
                              setEditDifficulty(
                                item.difficulty === 'Beginner' || item.difficulty === 'Advanced'
                                  ? item.difficulty
                                  : 'Intermediate'
                              );
                            }}
                          >
                            <Edit3 size={13} />
                          </button>
                        )}
                        {canDelete && !isDeleting && (
                          <button
                            type="button"
                            className="uqb-icon-tiny"
                            aria-label={`Delete bank question ${item.questionText}`}
                            title="Delete bank item"
                            onClick={() => setConfirmDeleteId(item._id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="uqb-insert-btn"
                          disabled={isLocked || atChallengeCap}
                          onClick={() => onInsertQuestion(item)}
                        >
                          <Plus size={14} aria-hidden="true" />
                          <span>Insert Copy</span>
                        </button>
                      </div>
                    </div>
                    {isDeleting && (
                      <div className="uqb-bank-confirm-delete">
                        <span>Delete from Question Bank?</span>
                        <button
                          type="button"
                          className="uqb-chip-btn is-danger"
                          disabled={submitting}
                          onClick={() => {
                            void handleDeleteItem(item);
                          }}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="uqb-chip-btn"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};

export default BuilderQuestionBankPanel;
