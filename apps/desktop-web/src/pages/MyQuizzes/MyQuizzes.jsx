import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Copy,
  Edit3,
  ExternalLink,
  FileQuestion,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { usePageSearch } from '../../components/search/PageSearchContext';
import QuizCardOverflowMenu from '../../components/quiz/QuizCardOverflowMenu';
import { ConfirmDeleteModal, EmptyState, Spinner } from '../../components/ui';
import QuizService from '../../services/quiz.service';
import './MyQuizzes.css';

const PAGE_SIZE = 20;
const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'title', label: 'Title A–Z' },
  { value: 'questions', label: 'Most questions' },
];

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

function itemId(item) {
  return String(item?._id || item?.id || '');
}

function errorMessage(error, fallback) {
  return error?.response?.data?.message || error?.message || fallback;
}

function quizPath(quiz) {
  return quiz.isChallenge ? `/challenges/${itemId(quiz)}` : `/quiz/${itemId(quiz)}`;
}

function builderPath(quiz) {
  const route = quiz.isChallenge ? '/create/challenge' : '/create/manual';
  return `${route}?draftId=${encodeURIComponent(itemId(quiz))}`;
}

export default function MyQuizzes() {
  const navigate = useNavigate();
  const { query, setQuery } = usePageSearch();
  const [debouncedQuery, setDebouncedQuery] = useState(query.trim());
  const [activeList, setActiveList] = useState('quizzes');
  const [visibility, setVisibility] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [pendingAction, setPendingAction] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setPage(1);
  }, [activeList, visibility, sortBy, debouncedQuery]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadItems() {
      setLoading(true);
      setLoadError('');
      const params = { page, limit: PAGE_SIZE, sortBy };
      if (debouncedQuery) params.search = debouncedQuery;

      try {
        const result = activeList === 'drafts'
          ? await QuizService.getDrafts(params, { signal: controller.signal })
          : await QuizService.getMyQuizzes({
            ...params,
            ...(visibility !== 'all' ? { visibility } : {}),
          }, { signal: controller.signal });
        if (!active) return;
        const nextItems = activeList === 'drafts' ? result.drafts : result.quizzes;
        setItems(Array.isArray(nextItems) ? nextItems : []);
        setPagination(result.pagination || { total: 0, page: 1, pages: 1 });
      } catch (error) {
        if (!active || controller.signal.aborted) return;
        setLoadError(errorMessage(error, 'Could not load your quizzes. Please try again.'));
        setItems([]);
        setPagination({ total: 0, page: 1, pages: 1 });
      } finally {
        if (active) setLoading(false);
      }
    }

    loadItems();
    return () => {
      active = false;
      controller.abort();
    };
  }, [activeList, debouncedQuery, page, refreshKey, sortBy, visibility]);

  const pageCount = Math.max(1, Number(pagination.pages) || 1);
  const isDraftList = activeList === 'drafts';
  const emptyTitle = useMemo(() => {
    if (debouncedQuery || (!isDraftList && visibility !== 'all')) return 'No quizzes match these filters';
    return isDraftList ? 'No drafts yet' : 'Your quiz library is empty';
  }, [debouncedQuery, isDraftList, visibility]);

  useEffect(() => {
    if (!loading && page > pageCount) setPage(pageCount);
  }, [loading, page, pageCount]);

  const refresh = () => setRefreshKey((current) => current + 1);

  async function duplicateQuiz(quiz) {
    const id = itemId(quiz);
    setPendingAction(id);
    try {
      const result = await QuizService.duplicateDraft(id);
      const draft = result?.draft;
      if (!itemId(draft)) throw new Error('The copied draft was not returned by the service.');
      toast.success('A private draft copy is ready to edit.');
      refresh();
      navigate(builderPath(draft));
    } catch (error) {
      toast.error(errorMessage(error, 'Could not duplicate this quiz.'));
    } finally {
      setPendingAction('');
    }
  }

  async function publishDraft(draft) {
    const id = itemId(draft);
    if (draft.isChallenge) {
      navigate(builderPath(draft));
      return;
    }
    setPendingAction(id);
    try {
      await QuizService.publishDraft(id, { visibility: 'public' });
      toast.success('Quiz published.');
      refresh();
    } catch (error) {
      toast.error(errorMessage(error, 'Could not publish this draft. Check that it has a title and valid questions.'));
    } finally {
      setPendingAction('');
    }
  }

  async function changeVisibility(quiz) {
    const nextVisibility = quiz.visibility === 'public' ? 'private' : 'public';
    setPendingAction(itemId(quiz));
    try {
      await QuizService.updateQuiz(itemId(quiz), { visibility: nextVisibility });
      toast.success(nextVisibility === 'public' ? 'Quiz is now public.' : 'Quiz is now private.');
      refresh();
    } catch (error) {
      toast.error(errorMessage(error, 'Could not update quiz visibility.'));
    } finally {
      setPendingAction('');
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.kind === 'draft') {
        await QuizService.deleteDraft(itemId(deleteTarget.item));
      } else {
        await QuizService.deleteQuiz(itemId(deleteTarget.item));
      }
      toast.success(deleteTarget.kind === 'draft' ? 'Draft deleted.' : 'Quiz deleted.');
      setDeleteTarget(null);
      refresh();
    } catch (error) {
      toast.error(errorMessage(error, 'Could not delete this item.'));
    } finally {
      setDeleting(false);
    }
  }

  function actionsFor(item, isDraft) {
    const id = itemId(item);
    const busy = pendingAction === id;
    if (isDraft) {
      const canPublish = Boolean(item.title) && (item.questionCount || 0) > 0;
      return [
        {
          label: item.isChallenge ? 'Continue editing challenge' : 'Continue editing',
          icon: <Edit3 size={16} aria-hidden="true" />,
          primary: true,
          onClick: () => navigate(builderPath(item)),
        },
        ...(!item.isChallenge ? [{
          label: 'Publish quiz',
          icon: <Send size={16} aria-hidden="true" />,
          disabled: busy || !canPublish,
          title: canPublish ? undefined : 'Add a title and at least one question before publishing.',
          onClick: () => publishDraft(item),
        }] : []),
        {
          label: 'Duplicate draft',
          icon: <Copy size={16} aria-hidden="true" />,
          disabled: busy,
          onClick: () => duplicateQuiz(item),
        },
        {
          label: 'Delete draft',
          icon: <Trash2 size={16} aria-hidden="true" />,
          danger: true,
          disabled: busy,
          onClick: () => setDeleteTarget({ kind: 'draft', item }),
        },
      ];
    }

    return [
      {
        label: 'Preview quiz',
        icon: <ExternalLink size={16} aria-hidden="true" />,
        primary: true,
        onClick: () => navigate(quizPath(item)),
      },
      ...(!attempts ? [{
        label: 'Edit in Builder',
        icon: <Edit3 size={16} aria-hidden="true" />,
        onClick: () => navigate(`/quiz/${id}/edit`),
      }] : []),
      {
        label: 'Edit settings',
        icon: <Edit3 size={16} aria-hidden="true" />,
        onClick: () => navigate(`/quiz/${id}/settings`),
      },
      {
        label: 'Duplicate as draft',
        icon: <Copy size={16} aria-hidden="true" />,
        disabled: busy,
        onClick: () => duplicateQuiz(item),
      },
      ...(!item.isChallenge ? [{
        label: item.visibility === 'public' ? 'Make private' : 'Make public',
        icon: item.visibility === 'public'
          ? <Lock size={16} aria-hidden="true" />
          : <Globe size={16} aria-hidden="true" />,
        disabled: busy,
        onClick: () => changeVisibility(item),
      }] : []),
      {
        label: 'Delete quiz',
        icon: <Trash2 size={16} aria-hidden="true" />,
        danger: true,
        disabled: busy,
        onClick: () => setDeleteTarget({ kind: 'quiz', item }),
      },
    ];
  }

  return (
    <div className="my-quizzes-page">
      <header className="my-quizzes-intro">
        <div>
          <p>One place for your drafts and published quizzes.</p>
          <p className="my-quizzes-note">Editing questions is blocked after attempts exist so past results stay tied to the questions participants answered.</p>
        </div>
        <Link className="my-quizzes-create" to="/create">
          <Plus size={17} aria-hidden="true" />
          Create quiz
        </Link>
      </header>

      <section className="my-quizzes-panel" aria-label="Quiz library">
        <div className="my-quizzes-toolbar">
          <div className="my-quizzes-list-switch" role="group" aria-label="Quiz list">
            <button type="button" aria-pressed={!isDraftList} onClick={() => { setActiveList('quizzes'); setPage(1); }}>
              Published quizzes
            </button>
            <button type="button" aria-pressed={isDraftList} onClick={() => { setActiveList('drafts'); setPage(1); }}>
              Drafts
            </button>
          </div>
          <div className="my-quizzes-filters">
            {!isDraftList && (
              <label>
                <span>Visibility</span>
                <select value={visibility} onChange={(event) => { setVisibility(event.target.value); setPage(1); }}>
                  <option value="all">All visibility</option>
                  <option value="public">Public</option>
                  <option value="private">Private</option>
                  <option value="unlisted">Unlisted</option>
                </select>
              </label>
            )}
            <label>
              <span>Sort by</span>
              <select value={sortBy} onChange={(event) => { setSortBy(event.target.value); setPage(1); }}>
                {SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <button className="my-quizzes-refresh" type="button" onClick={refresh} aria-label="Refresh quiz list">
              <RefreshCw size={17} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="my-quizzes-results-bar">
          <p aria-live="polite" aria-atomic="true">
            {loading ? 'Loading your quizzes…' : `${pagination.total || 0} ${isDraftList ? 'drafts' : 'quizzes'}`}
          </p>
          {query && <button type="button" onClick={() => setQuery('')}>Clear search</button>}
        </div>

        {loadError ? (
          <div className="my-quizzes-error" role="alert">
            <p>{loadError}</p>
            <button type="button" onClick={refresh}>Try again</button>
          </div>
        ) : loading ? (
          <div className="my-quizzes-loading" role="status">
            <Spinner size={28} />
            <span>Loading your {isDraftList ? 'drafts' : 'quizzes'}…</span>
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<FileQuestion size={24} aria-hidden="true" />}
            title={emptyTitle}
            description={query || (!isDraftList && visibility !== 'all')
              ? 'Try another search or change the visibility filter.'
              : isDraftList
                ? 'Start a quiz and save it as a draft whenever you need to continue later.'
                : 'Create a quiz or import questions to start building your library.'}
            action={{ label: 'Create quiz', to: '/create', icon: <Plus size={16} aria-hidden="true" /> }}
          />
        ) : (
          <>
            <div className="my-quizzes-table-region" tabIndex={0} role="region" aria-labelledby="my-quizzes-table-caption">
              <table className="my-quizzes-table">
                <caption id="my-quizzes-table-caption">{isDraftList ? 'Your saved quiz drafts' : 'Your published quizzes'}</caption>
                <thead>
                  <tr>
                    <th scope="col">Quiz</th>
                    <th scope="col">{isDraftList ? 'Progress' : 'Visibility'}</th>
                    <th scope="col">Questions</th>
                    {!isDraftList && <th scope="col">Attempts</th>}
                    <th scope="col">Last updated</th>
                    <th scope="col"><span className="visually-hidden">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const id = itemId(item);
                    const readiness = Math.max(0, Math.min(100, Number(item.readiness) || 0));
                    const status = isDraftList
                      ? 'Draft'
                      : item.visibility === 'public' ? 'Public'
                        : item.visibility === 'unlisted' ? 'Unlisted' : 'Private';
                    return (
                      <tr key={id}>
                        <th scope="row" className="my-quizzes-title-cell">
                          <Link to={isDraftList ? builderPath(item) : quizPath(item)}>{item.title || 'Untitled quiz'}</Link>
                          <span>{item.category || (item.isChallenge ? 'Challenge' : 'Quiz')}</span>
                        </th>
                        <td>
                          {isDraftList ? (
                            <span className="my-quizzes-progress">
                              <span>{readiness}% ready</span>
                              <progress value={readiness} max="100" aria-label={`${readiness}% ready`} />
                            </span>
                          ) : (
                            <span className={`my-quizzes-status is-${item.visibility || 'private'}`}>{status}</span>
                          )}
                        </td>
                        <td>{Number(item.questionCount) || 0}</td>
                        {!isDraftList && <td>{Number(item.totalAttempts) || 0}</td>}
                        <td>{formatDate(item.updatedAt || item.createdAt)}</td>
                        <td className="my-quizzes-action-cell">
                          <QuizCardOverflowMenu
                            label={`Actions for ${item.title || 'Untitled quiz'}`}
                            title={item.title || 'Untitled quiz'}
                            details={[
                              { label: 'Status', value: status },
                              { label: 'Questions', value: Number(item.questionCount) || 0 },
                              ...(!isDraftList ? [{ label: 'Attempts', value: Number(item.totalAttempts) || 0 }] : []),
                              { label: 'Last updated', value: formatDate(item.updatedAt || item.createdAt) },
                            ]}
                            actions={actionsFor(item, isDraftList)}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <nav className="my-quizzes-pagination" aria-label="Quiz list pages">
              <span>Page {pagination.page || page} of {pageCount}</span>
              <div>
                <button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button>
                <button type="button" disabled={page >= pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))}>Next</button>
              </div>
            </nav>
          </>
        )}
      </section>

      <p className="my-quizzes-footnote">
        Quiz deletion is blocked when attempts exist, preserving their historical results.
        <Link to="/studio"> View creator analytics <ArrowRight size={14} aria-hidden="true" /></Link>
      </p>

      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
        onConfirm={confirmDelete}
        title={`Delete "${deleteTarget?.item?.title || (deleteTarget?.kind === 'draft' ? 'Draft' : 'Quiz')}"?`}
        message={deleteTarget?.kind === 'draft'
          ? 'Permanently delete this saved draft and its questions?'
          : 'Permanently delete this quiz?'}
        details={deleteTarget?.kind === 'draft'
          ? 'This action cannot be undone.'
          : 'Quizzes with existing attempts cannot be deleted; their historical results are retained.'}
        confirmText={deleteTarget?.kind === 'draft' ? 'Delete draft' : 'Delete quiz'}
        isDeleting={deleting}
      />
    </div>
  );
}
