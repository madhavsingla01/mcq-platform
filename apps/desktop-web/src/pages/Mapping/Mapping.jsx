import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  EyeOff,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import ImportService from '../../services/import.service';
import { WorkspaceSidebarSection } from '../../components/layout/WorkspaceSidebar';
import './Mapping.css';

const STEPS = [
  { id: 'parse', label: '1. Parse Options' },
  { id: 'map', label: '2. Column Mapping' },
  { id: 'review', label: '3. Staged Row Review' },
  { id: 'commit', label: '4. Private Draft & Commit' },
];

const OPTIONAL_FIELDS = [
  { key: 'explanation', label: 'Explanation' },
  { key: 'questionType', label: 'Question Type' },
  { key: 'topic', label: 'Topic / Subject' },
  { key: 'difficulty', label: 'Difficulty' },
  { key: 'marks', label: 'Marks / Points' },
  { key: 'negativeMarks', label: 'Negative Marks' },
  { key: 'section', label: 'Section / Group' },
  { key: 'tags', label: 'Tags' },
  { key: 'media', label: 'Media URL' },
  { key: 'serial', label: 'Serial / Index' },
];

export default function Mapping() {
  const { uploadId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const initialJobId = searchParams.get('jobId');
  const targetDraftParam = searchParams.get('targetDraftId');

  const [step, setStep] = useState(initialJobId ? 'review' : 'parse');
  const [loading, setLoading] = useState(true);
  const [reParsing, setReParsing] = useState(false);
  const [stagingJob, setStagingJob] = useState(false);
  const [committing, setCommitting] = useState(false);

  // Inspect state
  const [inspection, setInspection] = useState(null);
  const [parsingOptions, setParsingOptions] = useState({
    sheetName: '',
    sheetIndex: 0,
    delimiter: 'auto',
    encoding: 'utf-8',
    hasHeader: true,
  });

  // Mapping & templates
  const [mapping, setMapping] = useState({
    question: '',
    options: [],
    answer: '',
    explanation: '',
    topic: '',
    difficulty: '',
    marks: '',
    negativeMarks: '',
    questionType: '',
    section: '',
    tags: '',
    media: '',
    serial: '',
  });
  const [templates, setTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [newTemplateName, setNewTemplateName] = useState('');
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);

  // Staged job & paginated rows
  const [job, setJob] = useState(null);
  const [rows, setRows] = useState([]);
  const [rowPagination, setRowPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [rowFilter, setRowFilter] = useState('all');
  const [rowSearch, setRowSearch] = useState('');
  const [editingRowId, setEditingRowId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [rowsLoading, setRowsLoading] = useState(false);

  // Commit metadata (in-workspace, no floating modal)
  const [quizTitle, setQuizTitle] = useState('');
  const [quizDescription, setQuizDescription] = useState('');
  const [quizCategory, setQuizCategory] = useState('General');
  const [quizDifficulty, setQuizDifficulty] = useState('Intermediate');
  const [timerMode, setTimerMode] = useState('none');
  const [timeLimit, setTimeLimit] = useState(15);
  const [showExplanation, setShowExplanation] = useState(true);
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [allowPartialImport, setAllowPartialImport] = useState(false);

  // Stable commit idempotency key per job session
  const commitKeyRef = useRef(`imp_commit_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);

  const loadTemplates = useCallback(async () => {
    try {
      const res = await ImportService.listTemplates();
      setTemplates(res.templates || []);
    } catch {
      // Templates require login; safe silent fallback for guests
    }
  }, []);

  const loadRows = useCallback(async (jobIdToLoad, opts = {}) => {
    if (!jobIdToLoad) return;
    setRowsLoading(true);
    try {
      const res = await ImportService.getImportRows(jobIdToLoad, {
        filter: opts.filter ?? rowFilter,
        search: opts.search ?? rowSearch,
        page: opts.page ?? rowPagination.page,
        limit: 25,
      });
      setRows(res.rows || []);
      setRowPagination(res.pagination || { page: 1, limit: 25, total: 0, totalPages: 1 });
      if (res.progress) {
        setJob((prev) => (prev ? { ...prev, progress: res.progress } : prev));
      }
    } catch (err) {
      toast.error(err?.message || 'Could not load staged rows.');
    } finally {
      setRowsLoading(false);
    }
  }, [rowFilter, rowSearch, rowPagination.page]);

  const runInspect = useCallback(
    async (optsOverride = {}) => {
      if (!uploadId) return;
      const mergedOpts = { ...parsingOptions, ...optsOverride };
      const data = await ImportService.inspectUpload(uploadId, mergedOpts);
      setInspection(data);
      setParsingOptions(data.parsingOptions || mergedOpts);

      const autoMap = data.autoMapping?.mapping || {};
      setMapping((prev) => ({
        ...prev,
        ...autoMap,
        question: autoMap.question || prev.question || '',
        options: Array.isArray(autoMap.options) && autoMap.options.length ? autoMap.options : prev.options,
        answer: autoMap.answer || prev.answer || '',
      }));

      if (!quizTitle && data.originalName) {
        setQuizTitle(data.originalName.replace(/\.[^/.]+$/, ''));
      }
      return data;
    },
    [uploadId, parsingOptions, quizTitle]
  );

  // Initial load
  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      try {
        await Promise.all([runInspect({}), loadTemplates()]);
        if (initialJobId && active) {
          const jobRes = await ImportService.getImportJob(initialJobId);
          setJob(jobRes.job);
          if (jobRes.job.columnMapping) {
            setMapping((prev) => ({ ...prev, ...jobRes.job.columnMapping }));
          }
          await loadRows(jobRes.job._id, { page: 1, filter: 'all', search: '' });
          setStep('review');
        }
      } catch (err) {
        if (active) {
          toast.error(err?.response?.data?.message || err?.message || 'Failed to inspect uploaded file.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadId, initialJobId]);

  // Reload staged rows when filter/search/page changes during review
  useEffect(() => {
    if (job?._id && step === 'review') {
      void loadRows(job._id, { filter: rowFilter, search: rowSearch, page: rowPagination.page });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?._id, step, rowFilter, rowSearch, rowPagination.page]);

  // Poll job while async staging is still running
  useEffect(() => {
    if (!job?._id || !['queued', 'parsing', 'validating', 'committing'].includes(job.status)) {
      return undefined;
    }
    const timer = window.setInterval(async () => {
      try {
        const res = await ImportService.getImportJob(job._id);
        setJob(res.job);
        if (res.job.status === 'ready_for_review') {
          await loadRows(res.job._id, { page: 1 });
        }
      } catch {
        // Ignore transient poll glitches
      }
    }, 800);
    return () => window.clearInterval(timer);
  }, [job?._id, job?.status, loadRows]);

  const handleApplyParsingOptions = async () => {
    setReParsing(true);
    try {
      await runInspect(parsingOptions);
      toast.success('Preview updated with selected parsing options.');
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to re-parse with those options.');
    } finally {
      setReParsing(false);
    }
  };

  const mappingValidationError = useMemo(() => {
    if (!mapping.question) return 'Select the Question Text column.';
    if (!Array.isArray(mapping.options) || mapping.options.length < 2) {
      return 'Select at least 2 Option columns.';
    }
    if (!mapping.answer) return 'Select the Correct Answer column.';
    const used = [
      mapping.question,
      ...mapping.options,
      mapping.answer,
      mapping.explanation,
      mapping.topic,
      mapping.difficulty,
      mapping.marks,
      mapping.negativeMarks,
      mapping.questionType,
      mapping.section,
      mapping.tags,
      mapping.media,
      mapping.serial,
    ].filter(Boolean);
    if (new Set(used).size !== used.length) {
      return 'Each mapped field must point to a distinct column.';
    }
    return null;
  }, [mapping]);

  const toggleOptionColumn = (header) => {
    setMapping((prev) => {
      const exists = prev.options.includes(header);
      return {
        ...prev,
        options: exists ? prev.options.filter((h) => h !== header) : [...prev.options, header],
      };
    });
  };

  const handleSelectTemplate = (tplId) => {
    setSelectedTemplateId(tplId);
    const tpl = templates.find((t) => t._id === tplId);
    if (!tpl) return;
    setMapping((prev) => ({
      ...prev,
      ...tpl.columnMapping,
    }));
    if (tpl.parsingOptions) {
      setParsingOptions((prev) => ({ ...prev, ...tpl.parsingOptions }));
    }
    toast.success(`Applied template "${tpl.name}".`);
  };

  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    if (!newTemplateName.trim() || mappingValidationError) return;
    try {
      const res = await ImportService.createTemplate({
        name: newTemplateName.trim(),
        fileType: inspection?.fileType || 'any',
        parsingOptions,
        columnMapping: mapping,
      });
      setTemplates((prev) => [res.template, ...prev]);
      setSelectedTemplateId(res.template._id);
      setNewTemplateName('');
      setShowSaveTemplate(false);
      toast.success('Mapping template saved for reuse.');
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Sign in to save reusable templates.');
    }
  };

  const handleDeleteTemplate = async () => {
    if (!selectedTemplateId) return;
    try {
      await ImportService.deleteTemplate(selectedTemplateId);
      setTemplates((prev) => prev.filter((t) => t._id !== selectedTemplateId));
      setSelectedTemplateId('');
      toast.success('Mapping template deleted.');
    } catch (err) {
      toast.error(err?.message || 'Could not delete mapping template.');
    }
  };

  const handleStageRows = async () => {
    if (!uploadId || mappingValidationError) return;
    setStagingJob(true);
    try {
      const res = await ImportService.createImportJob({
        uploadId,
        parsingOptions,
        columnMapping: mapping,
        ...(selectedTemplateId ? { templateId: selectedTemplateId } : {}),
        sync: true,
      });
      setJob(res.job);
      commitKeyRef.current = `imp_commit_${res.job._id}`;
      setRowFilter('all');
      setRowSearch('');
      setRowPagination({ page: 1, limit: 25, total: 0, totalPages: 1 });
      await loadRows(res.job._id, { page: 1, filter: 'all', search: '' });
      setStep('review');
      toast.success(`Staged ${res.job.progress.totalRows} rows (${res.job.progress.validCount} valid).`);
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to stage dataset rows.');
    } finally {
      setStagingJob(false);
    }
  };

  const handleStartEditRow = (row) => {
    const nq = row.normalizedQuestion || {
      questionText: '',
      questionType: 'multiple_choice',
      options: [
        { label: 'A', text: '', isCorrect: true },
        { label: 'B', text: '', isCorrect: false },
      ],
      correctAnswer: '',
      explanation: '',
      topic: '',
      difficulty: 'medium',
      marks: 1,
      sectionName: '',
    };
    setEditingRowId(row._id);
    setEditDraft({
      questionText: nq.questionText || '',
      questionType: nq.questionType || 'multiple_choice',
      options: (nq.options || []).map((o) => ({ ...o })),
      correctAnswer: nq.correctAnswer || '',
      explanation: nq.explanation || '',
      topic: nq.topic || '',
      difficulty: nq.difficulty || 'medium',
      marks: nq.marks || 1,
      sectionName: nq.sectionName || '',
    });
  };

  const handleSaveRowEdit = async (rowId) => {
    if (!job?._id || !editDraft) return;
    try {
      const res = await ImportService.updateImportRow(job._id, rowId, editDraft);
      setRows((prev) => prev.map((r) => (r._id === rowId ? res.row : r)));
      if (res.job) setJob(res.job);
      setEditingRowId(null);
      setEditDraft(null);
      toast.success(
        res.row.classification === 'error' ? 'Saved row (still has validation errors).' : 'Row fixed & validated.'
      );
    } catch (err) {
      toast.error(err?.message || 'Failed to update row.');
    }
  };

  const handleToggleExcludeRow = async (row) => {
    if (!job?._id) return;
    try {
      const res = await ImportService.updateImportRow(job._id, row._id, {
        excluded: !row.excluded,
      });
      setRows((prev) => prev.map((r) => (r._id === row._id ? res.row : r)));
      if (res.job) setJob(res.job);
    } catch (err) {
      toast.error(err?.message || 'Could not update row exclusion.');
    }
  };

  const handleBulkRowsAction = async (action) => {
    if (!job?._id) return;
    try {
      const res = await ImportService.bulkUpdateRows(job._id, action);
      setJob(res.job);
      await loadRows(job._id, { page: rowPagination.page, filter: rowFilter, search: rowSearch });
      toast.success('Updated staged rows.');
    } catch (err) {
      toast.error(err?.message || 'Bulk action failed.');
    }
  };

  const handleDownloadErrorsCsv = async () => {
    if (!job?._id) return;
    try {
      const blob = await ImportService.downloadErrorReportCsv(job._id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(inspection?.originalName || 'import').replace(/\.[^/.]+$/, '')}-issues.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Downloaded issue report CSV (formula-safe).');
    } catch (err) {
      toast.error(err?.message || 'Could not download error report CSV.');
    }
  };

  const handleCommitDraft = async () => {
    if (!job?._id) return;
    if ((job.progress?.invalidCount || 0) > 0 && !allowPartialImport) {
      toast.error('Confirm partial import or fix/exclude all error rows first.');
      return;
    }

    setCommitting(true);
    try {
      const res = await ImportService.commitImportJob(job._id, {
        idempotencyKey: commitKeyRef.current,
        ...(targetDraftParam ? { targetDraftId: targetDraftParam } : {}),
        title: quizTitle.trim() || 'Imported Quiz',
        description: quizDescription.trim(),
        category: quizCategory,
        difficulty: quizDifficulty,
        settings: {
          timerMode,
          timeLimit: timerMode === 'none' ? 0 : Number(timeLimit) || 15,
          showExplanation,
          shuffleQuestions,
          shuffleOptions,
        },
        allowPartialImport,
      });

      const targetDraftId = res.draftId || res.quizId;
      toast.success(`Imported ${res.insertedCount} questions into a private draft!`);
      if (targetDraftId) {
        navigate(`/create/quiz?draftId=${encodeURIComponent(targetDraftId)}`);
      } else {
        navigate('/my-quizzes');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to create private draft from import.');
    } finally {
      setCommitting(false);
    }
  };

  if (loading) {
    return (
      <div className="qf-imp-workspace" role="status">
        <div className="qf-imp-card">
          <Loader2 size={24} className="qf-spin" aria-hidden="true" />
          <span>Inspecting uploaded dataset...</span>
        </div>
      </div>
    );
  }

  const headers = inspection?.headers || [];
  const sheets = inspection?.sheets || [];
  const unexcludedErrors = job?.progress?.invalidCount || 0;
  const readyForCommitCount = job?.progress?.validCount || 0;

  return (
    <div className="qf-imp-workspace">
      <WorkspaceSidebarSection title="Import Pipeline" order={1}>
        <div className="qf-imp-sidebar">
          <div className="qf-imp-step-list" role="navigation" aria-label="Import steps">
            {STEPS.map((s) => {
              const disabled = (s.id === 'review' || s.id === 'commit') && !job;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={disabled}
                  className={`qf-imp-step-btn ${step === s.id ? 'is-active' : ''}`}
                  onClick={() => setStep(s.id)}
                >
                  <span>{s.label}</span>
                  {s.id === 'review' && job && (
                    <span className="qf-imp-pill">{job.progress.validCount}/{job.progress.totalRows}</span>
                  )}
                </button>
              );
            })}
          </div>

          {inspection?.exactFileDuplicate && (
            <div className="qf-imp-banner is-warning">
              <div>
                <strong>Level 1 File Duplicate</strong>
                <p>Same binary file already imported as &ldquo;{inspection.exactFileDuplicate.title}&rdquo;.</p>
              </div>
            </div>
          )}

          {job?.duplicateSummary?.identicalContentDuplicate && (
            <div className="qf-imp-banner is-warning">
              <div>
                <strong>Level 2 Content Duplicate</strong>
                <p>Questions match your quiz &ldquo;{job.duplicateSummary.identicalContentDuplicate.title}&rdquo;.</p>
              </div>
            </div>
          )}

          {job && (
            <div className="qf-imp-card">
              <strong>Staged Summary</strong>
              <div className="qf-imp-stats-bar">
                <span className="qf-imp-pill is-valid">Valid: {job.progress.validCount}</span>
                {job.progress.warningCount > 0 && (
                  <span className="qf-imp-pill is-warning">Warnings: {job.progress.warningCount}</span>
                )}
                {job.progress.invalidCount > 0 && (
                  <span className="qf-imp-pill is-error">Errors: {job.progress.invalidCount}</span>
                )}
                {(job.progress.duplicateCount || 0) > 0 && (
                  <span className="qf-imp-pill is-warning">Duplicates: {job.progress.duplicateCount}</span>
                )}
              </div>
              <button
                type="button"
                className="qf-imp-btn-secondary"
                onClick={() => {
                  void handleDownloadErrorsCsv();
                }}
              >
                <Download size={14} aria-hidden="true" />
                <span>Download Issues CSV</span>
              </button>
            </div>
          )}

          <button
            type="button"
            className="qf-imp-btn-secondary"
            onClick={() => navigate('/create/upload')}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Back to Uploads</span>
          </button>
        </div>
      </WorkspaceSidebarSection>

      {/* Main Workspace Step View */}
      {step === 'parse' && (
        <section className="qf-imp-card" aria-label="Parsing options and file preview">
          <div className="qf-imp-top-bar">
            <div>
              <h1>1. Inspect &amp; Configure Parsing Options</h1>
              <p>
                File: <strong>{inspection?.originalName || 'Dataset'}</strong> · {inspection?.fileType?.toUpperCase()} ·{' '}
                {inspection?.totalRows || 0} rows detected
              </p>
            </div>
            <button
              type="button"
              className="qf-imp-btn-primary"
              onClick={() => setStep('map')}
              disabled={headers.length === 0}
            >
              <span>Continue to Mapping</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="qf-imp-grid-2">
            {sheets.length > 1 && (
              <div className="qf-imp-field">
                <label htmlFor="imp-sheet-select">Worksheet</label>
                <select
                  id="imp-sheet-select"
                  className="qf-imp-select"
                  value={parsingOptions.sheetName || sheets[0] || ''}
                  onChange={(e) => setParsingOptions((p) => ({ ...p, sheetName: e.target.value }))}
                >
                  {sheets.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {['csv', 'tsv', 'txt'].includes(String(inspection?.fileType || '').toLowerCase()) && (
              <div className="qf-imp-field">
                <label htmlFor="imp-delimiter-select">Delimiter</label>
                <select
                  id="imp-delimiter-select"
                  className="qf-imp-select"
                  value={parsingOptions.delimiter || 'auto'}
                  onChange={(e) => setParsingOptions((p) => ({ ...p, delimiter: e.target.value }))}
                >
                  <option value="auto">Auto-detect</option>
                  <option value=",">Comma (,)</option>
                  <option value={'\t'}>Tab (\t)</option>
                  <option value=";">Semicolon (;)</option>
                  <option value="|">Pipe (|)</option>
                </select>
              </div>
            )}

            <div className="qf-imp-field">
              <label htmlFor="imp-encoding-select">Text Encoding</label>
              <select
                id="imp-encoding-select"
                className="qf-imp-select"
                value={parsingOptions.encoding || 'utf-8'}
                onChange={(e) => setParsingOptions((p) => ({ ...p, encoding: e.target.value }))}
              >
                <option value="utf-8">UTF-8</option>
                <option value="utf-16le">UTF-16 LE</option>
                <option value="latin1">Latin-1 / Windows-1252</option>
              </select>
            </div>

            <div className="qf-imp-field">
              <label htmlFor="imp-header-toggle">Header Row</label>
              <select
                id="imp-header-toggle"
                className="qf-imp-select"
                value={parsingOptions.hasHeader === false ? 'false' : 'true'}
                onChange={(e) => setParsingOptions((p) => ({ ...p, hasHeader: e.target.value !== 'false' }))}
              >
                <option value="true">First row contains headers</option>
                <option value="false">No header row (generate Column 1..N)</option>
              </select>
            </div>
          </div>

          <div className="qf-imp-actions">
            <button
              type="button"
              className="qf-imp-btn-secondary"
              disabled={reParsing}
              onClick={() => {
                void handleApplyParsingOptions();
              }}
            >
              <RefreshCw size={14} className={reParsing ? 'qf-spin' : ''} aria-hidden="true" />
              <span>Re-Parse with Options</span>
            </button>
          </div>

          {headers.length === 0 && (
            <div className="qf-imp-banner is-warning" role="status">
              <div>
                <strong>No Structured Columns Detected</strong>
                <p>
                  Try switching encoding, delimiter, or worksheet above. For scanned PDFs, use the client-side PDF extractor.
                </p>
              </div>
              <button
                type="button"
                className="qf-imp-btn-secondary"
                onClick={() => navigate('/create/import-pdf')}
              >
                Open PDF Extractor
              </button>
            </div>
          )}

          <div className="qf-imp-table-wrap">
            <table className="qf-imp-table" aria-label="Raw file preview table">
              <thead>
                <tr>
                  <th>#</th>
                  {headers.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(inspection?.previewRows || []).map((row, idx) => (
                  <tr key={idx}>
                    <td>{idx + 1}</td>
                    {headers.map((h) => (
                      <td key={h}>{row[h] || ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {step === 'map' && (
        <section className="qf-imp-card" aria-label="Column mapping configuration">
          <div className="qf-imp-top-bar">
            <div>
              <h1>2. Map Source Columns &amp; Templates</h1>
              <p>
                Match source columns to QuizFocus question fields. Auto-detection confidence:{' '}
                <strong>{inspection?.autoMapping?.overallConfidence || 0}%</strong>.
              </p>
            </div>
            <button
              type="button"
              className="qf-imp-btn-primary"
              disabled={stagingJob || Boolean(mappingValidationError)}
              onClick={() => {
                void handleStageRows();
              }}
            >
              {stagingJob ? <Loader2 size={15} className="qf-spin" aria-hidden="true" /> : <FileSpreadsheet size={15} aria-hidden="true" />}
              <span>{stagingJob ? 'Staging Rows...' : 'Validate & Stage Rows'}</span>
            </button>
          </div>

          {/* Reusable MappingTemplate Bar */}
          <div className="qf-imp-template-bar">
            <div className="qf-imp-field" style={{ flex: '1 1 200px' }}>
              <label htmlFor="imp-template-select">Saved Mapping Templates</label>
              <select
                id="imp-template-select"
                className="qf-imp-select"
                value={selectedTemplateId}
                onChange={(e) => handleSelectTemplate(e.target.value)}
              >
                <option value="">Auto-detected mapping ({headers.length} columns)</option>
                {templates.map((tpl) => (
                  <option key={tpl._id} value={tpl._id}>
                    {tpl.name} ({tpl.fileType.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="qf-imp-btn-secondary"
              disabled={Boolean(mappingValidationError)}
              onClick={() => setShowSaveTemplate((v) => !v)}
            >
              <BookmarkPlus size={14} aria-hidden="true" />
              <span>Save Template</span>
            </button>
            {selectedTemplateId && (
              <button
                type="button"
                className="qf-imp-btn-secondary"
                aria-label="Delete selected template"
                onClick={() => {
                  void handleDeleteTemplate();
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          {showSaveTemplate && (
            <form className="qf-imp-template-bar" onSubmit={handleSaveTemplate}>
              <div className="qf-imp-field" style={{ flex: '1 1 220px' }}>
                <label htmlFor="imp-template-name">Template Name</label>
                <input
                  id="imp-template-name"
                  type="text"
                  className="qf-imp-input"
                  placeholder="e.g. Biology Weekly CSV"
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="qf-imp-btn-primary">
                <Check size={14} aria-hidden="true" />
                <span>Save</span>
              </button>
              <button type="button" className="qf-imp-btn-secondary" onClick={() => setShowSaveTemplate(false)}>
                Cancel
              </button>
            </form>
          )}

          {mappingValidationError && (
            <div className="qf-imp-banner is-error" role="alert">
              <span>{mappingValidationError}</span>
            </div>
          )}

          <div className="qf-imp-grid-2">
            <div className="qf-imp-field">
              <label htmlFor="map-question-col">Question Text (Required)</label>
              <select
                id="map-question-col"
                className="qf-imp-select"
                value={mapping.question}
                onChange={(e) => setMapping((p) => ({ ...p, question: e.target.value }))}
              >
                <option value="">-- Select column --</option>
                {headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>

            <div className="qf-imp-field">
              <label htmlFor="map-answer-col">Correct Answer (Required)</label>
              <select
                id="map-answer-col"
                className="qf-imp-select"
                value={mapping.answer}
                onChange={(e) => setMapping((p) => ({ ...p, answer: e.target.value }))}
              >
                <option value="">-- Select column --</option>
                {headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="qf-imp-field">
            <label>Answer Option Columns (Select at least 2)</label>
            <div className="qf-imp-options-picker">
              {headers.map((h) => {
                const selected = mapping.options.includes(h);
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={selected}
                    className={`qf-imp-option-chip ${selected ? 'is-selected' : ''}`}
                    onClick={() => toggleOptionColumn(h)}
                  >
                    {selected && <Check size={13} aria-hidden="true" />}
                    <span>{h}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="qf-imp-grid-2">
            {OPTIONAL_FIELDS.map((field) => (
              <div key={field.key} className="qf-imp-field">
                <label htmlFor={`map-${field.key}`}>{field.label} (Optional)</label>
                <select
                  id={`map-${field.key}`}
                  className="qf-imp-select"
                  value={mapping[field.key] || ''}
                  onChange={(e) => setMapping((p) => ({ ...p, [field.key]: e.target.value }))}
                >
                  <option value="">-- None --</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </section>
      )}

      {step === 'review' && job && (
        <section className="qf-imp-card" aria-label="Staged row validation and duplicate review">
          <div className="qf-imp-top-bar">
            <div>
              <h1>3. Review Validated &amp; Duplicate Rows</h1>
              <p>
                Fix invalid rows inline, exclude unwanted rows, check 3-level duplicates, or download a formula-safe issue report.
              </p>
            </div>
            <button
              type="button"
              className="qf-imp-btn-primary"
              disabled={readyForCommitCount === 0}
              onClick={() => setStep('commit')}
            >
              <span>Continue to Commit ({readyForCommitCount})</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="qf-imp-filter-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 220px' }}>
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                className="qf-imp-input"
                placeholder="Search staged questions..."
                aria-label="Search staged rows"
                value={rowSearch}
                onChange={(e) => {
                  setRowSearch(e.target.value);
                  setRowPagination((p) => ({ ...p, page: 1 }));
                }}
              />
            </div>

            {(['all', 'valid', 'warning', 'error', 'duplicate', 'excluded']).map((tabKey) => (
              <button
                key={tabKey}
                type="button"
                className={`qf-imp-chip ${rowFilter === tabKey ? 'is-active' : ''}`}
                onClick={() => {
                  setRowFilter(tabKey);
                  setRowPagination((p) => ({ ...p, page: 1 }));
                }}
              >
                {tabKey === 'all'
                  ? `All (${job.progress.totalRows})`
                  : tabKey === 'valid'
                    ? `Valid (${job.progress.validCount})`
                    : tabKey === 'warning'
                      ? `Warnings (${job.progress.warningCount})`
                      : tabKey === 'error'
                        ? `Errors (${job.progress.invalidCount})`
                        : tabKey === 'duplicate'
                          ? `Duplicates (${job.progress.duplicateCount || 0})`
                          : `Excluded (${job.progress.excludedCount || 0})`}
              </button>
            ))}
          </div>

          <div className="qf-imp-actions">
            {job.progress.invalidCount > 0 && (
              <button
                type="button"
                className="qf-imp-btn-secondary"
                onClick={() => {
                  void handleBulkRowsAction('exclude_invalid');
                }}
              >
                Exclude All Errors
              </button>
            )}
            {(job.progress.duplicateCount || 0) > 0 && (
              <button
                type="button"
                className="qf-imp-btn-secondary"
                onClick={() => {
                  void handleBulkRowsAction('exclude_duplicates');
                }}
              >
                Exclude All Duplicates
              </button>
            )}
            <button
              type="button"
              className="qf-imp-btn-secondary"
              onClick={() => {
                void handleBulkRowsAction('include_all');
              }}
            >
              Include All Rows
            </button>
            <button
              type="button"
              className="qf-imp-btn-secondary"
              onClick={() => {
                void handleDownloadErrorsCsv();
              }}
            >
              <Download size={14} aria-hidden="true" />
              <span>Export Issues CSV</span>
            </button>
          </div>

          {rowsLoading && rows.length === 0 ? (
            <div className="qf-imp-banner">
              <Loader2 size={16} className="qf-spin" aria-hidden="true" />
              <span>Loading staged rows...</span>
            </div>
          ) : (
            <div className="qf-imp-row-list" role="list">
              {rows.map((row) => {
                const nq = row.normalizedQuestion;
                const isEditing = editingRowId === row._id;
                return (
                  <div
                    key={row._id}
                    role="listitem"
                    className={`qf-imp-row-card is-${row.classification} ${row.excluded ? 'is-excluded' : ''}`}
                  >
                    <div className="qf-imp-row-head">
                      <div className="qf-imp-row-badges">
                        <span className="qf-imp-pill">Row #{row.rowNumber}</span>
                        <span className={`qf-imp-pill is-${row.classification}`}>
                          {row.classification.toUpperCase()}
                        </span>
                        {nq?.questionType && <span className="qf-imp-pill">{nq.questionType}</span>}
                        {nq?.sectionName && <span className="qf-imp-pill">{nq.sectionName}</span>}
                        {row.duplicateInfo?.isDuplicate && (
                          <span className="qf-imp-pill is-warning">
                            {row.duplicateInfo.matchLevel === 'within_file'
                              ? `Duplicate of Row #${row.duplicateInfo.duplicateOfRow}`
                              : `Duplicate in ${row.duplicateInfo.matchedQuizTitle || row.duplicateInfo.matchLevel}`}
                          </span>
                        )}
                        {row.excluded && <span className="qf-imp-pill">EXCLUDED</span>}
                      </div>

                      <div className="qf-imp-actions">
                        <button
                          type="button"
                          className="qf-imp-btn-secondary"
                          onClick={() => (isEditing ? setEditingRowId(null) : handleStartEditRow(row))}
                        >
                          {isEditing ? <X size={13} /> : <Edit3 size={13} />}
                          <span>{isEditing ? 'Cancel Edit' : 'Edit Row'}</span>
                        </button>
                        <button
                          type="button"
                          className="qf-imp-btn-secondary"
                          onClick={() => {
                            void handleToggleExcludeRow(row);
                          }}
                        >
                          <EyeOff size={13} aria-hidden="true" />
                          <span>{row.excluded ? 'Include' : 'Exclude'}</span>
                        </button>
                      </div>
                    </div>

                    {isEditing && editDraft ? (
                      <div className="qf-imp-grid-2">
                        <div className="qf-imp-field">
                          <label>Question Prompt</label>
                          <input
                            type="text"
                            className="qf-imp-input"
                            aria-label={`Edit row ${row.rowNumber} question`}
                            value={editDraft.questionText}
                            onChange={(e) => setEditDraft((d) => ({ ...d, questionText: e.target.value }))}
                          />
                        </div>
                        <div className="qf-imp-field">
                          <label>Correct Answer (Letter A/B/C... or Option Text)</label>
                          <input
                            type="text"
                            className="qf-imp-input"
                            aria-label={`Edit row ${row.rowNumber} correct answer`}
                            value={editDraft.correctAnswer}
                            onChange={(e) => setEditDraft((d) => ({ ...d, correctAnswer: e.target.value }))}
                          />
                        </div>
                        <div className="qf-imp-field">
                          <label>OptionTexts (comma-separated quick edit)</label>
                          <input
                            type="text"
                            className="qf-imp-input"
                            value={(editDraft.options || []).map((o) => o.text).join(' | ')}
                            onChange={(e) => {
                              const parts = e.target.value.split('|').map((s) => s.trim());
                              setEditDraft((d) => ({
                                ...d,
                                options: parts.map((txt, idx) => ({
                                  label: String.fromCharCode(65 + idx),
                                  text: txt,
                                  isCorrect: false,
                                })),
                              }));
                            }}
                          />
                        </div>
                        <div className="qf-imp-field">
                          <label>Explanation</label>
                          <input
                            type="text"
                            className="qf-imp-input"
                            value={editDraft.explanation}
                            onChange={(e) => setEditDraft((d) => ({ ...d, explanation: e.target.value }))}
                          />
                        </div>
                        <div className="qf-imp-actions">
                          <button
                            type="button"
                            className="qf-imp-btn-primary"
                            onClick={() => {
                              void handleSaveRowEdit(row._id);
                            }}
                          >
                            <Check size={14} aria-hidden="true" />
                            <span>Save &amp; Re-validate Row</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="qf-imp-row-prompt">{nq?.questionText || '(Missing question prompt)'}</p>
                        {Array.isArray(nq?.options) && nq.options.length > 0 && (
                          <div className="qf-imp-row-options">
                            {nq.options.map((opt, idx) => (
                              <span
                                key={`${row._id}-opt-${idx}`}
                                className={`qf-imp-row-opt ${opt.isCorrect ? 'is-correct' : ''}`}
                              >
                                {opt.label}. {opt.text} {opt.isCorrect ? '✓' : ''}
                              </span>
                            ))}
                          </div>
                        )}
                        {row.errors?.length > 0 && (
                          <div className="qf-imp-row-badges">
                            {row.errors.map((err, idx) => (
                              <span key={idx} className={`qf-imp-pill is-${err.severity}`}>
                                {err.message}
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {rowPagination.totalPages > 1 && (
            <div className="qf-imp-pagination">
              <button
                type="button"
                className="qf-imp-btn-secondary"
                disabled={rowPagination.page <= 1}
                onClick={() => setRowPagination((p) => ({ ...p, page: Math.max(1, p.page - 1) }))}
              >
                Previous Page
              </button>
              <span>
                Page {rowPagination.page} of {rowPagination.totalPages} ({rowPagination.total} rows)
              </span>
              <button
                type="button"
                className="qf-imp-btn-secondary"
                disabled={rowPagination.page >= rowPagination.totalPages}
                onClick={() =>
                  setRowPagination((p) => ({ ...p, page: Math.min(p.totalPages, p.page + 1) }))
                }
              >
                Next Page
              </button>
            </div>
          )}
        </section>
      )}

      {step === 'commit' && job && (
        <section className="qf-imp-card" aria-label="Draft metadata and import commit">
          <div className="qf-imp-top-bar">
            <div>
              <h1>4. Commit Into Private Quiz Draft</h1>
              <p>
                Imported questions default safely to a <strong>Private Draft</strong> and open immediately in the unified Quiz Builder.
              </p>
            </div>
            <button type="button" className="qf-imp-btn-secondary" onClick={() => setStep('review')}>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back to Review</span>
            </button>
          </div>

          <div className="qf-imp-banner is-ready">
            <div>
              <strong>{readyForCommitCount} Valid Question{readyForCommitCount === 1 ? '' : 's'} Ready to Import</strong>
              <p>
                {job.progress.excludedCount || 0} excluded · {unexcludedErrors} unresolved error rows · Visibility defaults to{' '}
                <strong>Private Draft</strong>.
              </p>
            </div>
            <CheckCircle2 size={20} aria-hidden="true" />
          </div>

          {unexcludedErrors > 0 && (
            <label className="qf-imp-partial-confirm">
              <input
                type="checkbox"
                checked={allowPartialImport}
                onChange={(e) => setAllowPartialImport(e.target.checked)}
              />
              <div>
                <strong>Partial Import Confirmation ({unexcludedErrors} rows with errors)</strong>
                <p>
                  Skip the {unexcludedErrors} unresolved invalid row(s) and commit only the {readyForCommitCount} valid
                  question(s) into the draft.
                </p>
              </div>
            </label>
          )}

          <div className="qf-imp-grid-2">
            <div className="qf-imp-field">
              <label htmlFor="commit-quiz-title">Draft Quiz Title</label>
              <input
                id="commit-quiz-title"
                type="text"
                className="qf-imp-input"
                value={quizTitle}
                onChange={(e) => setQuizTitle(e.target.value.slice(0, 70))}
              />
            </div>

            <div className="qf-imp-field">
              <label htmlFor="commit-quiz-category">Category</label>
              <input
                id="commit-quiz-category"
                type="text"
                className="qf-imp-input"
                value={quizCategory}
                onChange={(e) => setQuizCategory(e.target.value)}
              />
            </div>

            <div className="qf-imp-field">
              <label htmlFor="commit-quiz-diff">Difficulty</label>
              <select
                id="commit-quiz-diff"
                className="qf-imp-select"
                value={quizDifficulty}
                onChange={(e) => setQuizDifficulty(e.target.value)}
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
                <option value="All Levels">All Levels</option>
              </select>
            </div>

            <div className="qf-imp-field">
              <label htmlFor="commit-timer-mode">Timer Mode</label>
              <select
                id="commit-timer-mode"
                className="qf-imp-select"
                value={timerMode}
                onChange={(e) => setTimerMode(e.target.value)}
              >
                <option value="none">Untimed</option>
                <option value="soft">Soft Timer</option>
                <option value="strict">Strict Auto-Submit</option>
              </select>
            </div>
          </div>

          {timerMode !== 'none' && (
            <div className="qf-imp-field">
              <label htmlFor="commit-time-limit">Time Limit (Minutes)</label>
              <input
                id="commit-time-limit"
                type="number"
                min={1}
                max={300}
                className="qf-imp-input"
                value={timeLimit}
                onChange={(e) => setTimeLimit(Math.max(1, Number(e.target.value) || 15))}
              />
            </div>
          )}

          <div className="qf-imp-field">
            <label htmlFor="commit-quiz-desc">Description (Optional)</label>
            <textarea
              id="commit-quiz-desc"
              rows={2}
              className="qf-imp-textarea"
              value={quizDescription}
              onChange={(e) => setQuizDescription(e.target.value)}
            />
          </div>

          <div className="qf-imp-actions">
            <label className="qf-imp-chip">
              <input
                type="checkbox"
                checked={showExplanation}
                onChange={(e) => setShowExplanation(e.target.checked)}
              />
              <span>Show Explanations</span>
            </label>
            <label className="qf-imp-chip">
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
              />
              <span>Shuffle Questions</span>
            </label>
            <label className="qf-imp-chip">
              <input
                type="checkbox"
                checked={shuffleOptions}
                onChange={(e) => setShuffleOptions(e.target.checked)}
              />
              <span>Shuffle Options</span>
            </label>
          </div>

          <div className="qf-imp-actions">
            <button
              type="button"
              className="qf-imp-btn-primary"
              disabled={committing || readyForCommitCount === 0 || (unexcludedErrors > 0 && !allowPartialImport)}
              onClick={() => {
                void handleCommitDraft();
              }}
            >
              {committing ? <Loader2 size={15} className="qf-spin" aria-hidden="true" /> : <CheckCircle2 size={15} aria-hidden="true" />}
              <span>
                {committing
                  ? 'Creating Private Draft...'
                  : 'Create Private Draft & Open in Quiz Builder'}
              </span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
