import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload as UploadIcon,
  X,
} from 'lucide-react';
import ImportService from '../../services/import.service';
import { WorkspaceSidebarSection } from '../../components/layout/WorkspaceSidebar';
import './Upload.css';

const ACCEPTED_EXTENSIONS = '.csv,.tsv,.xlsx,.xls,.json,.txt,.pdf,.docx,.zip,.bundle';

const SAMPLE_FORMATS = [
  { id: 'csv', label: 'CSV Starter' },
  { id: 'tsv', label: 'TSV Starter' },
  { id: 'xlsx', label: 'Excel (.xlsx)' },
  { id: 'json', label: 'JSON Bank' },
  { id: 'txt', label: 'Plain Text Q&A' },
  { id: 'docx', label: 'Word (.docx)' },
];

export default function Upload() {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const uploadAbortRef = useRef(null);

  const [viewMode, setViewMode] = useState('upload'); // 'upload' | 'history'
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [errorState, setErrorState] = useState(null); // { message, code, isSecurity }
  const [duplicateWarning, setDuplicateWarning] = useState(null); // { existingQuiz, uploadId }

  // History state
  const [jobs, setJobs] = useState([]);
  const [uploads, setUploads] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const [jobsRes, uploadsRes] = await Promise.all([
        ImportService.listImportJobs({
          limit: 25,
          ...(historyStatus !== 'all' ? { status: historyStatus } : {}),
          ...(historySearch.trim() ? { search: historySearch.trim() } : {}),
        }),
        ImportService.listUploads({
          limit: 25,
          ...(historySearch.trim() ? { search: historySearch.trim() } : {}),
        }),
      ]);
      setJobs(jobsRes.jobs || []);
      setUploads(uploadsRes.uploads || []);
    } catch {
      // History stays quiet when offline or unauthenticated
    } finally {
      setHistoryLoading(false);
    }
  }, [historySearch, historyStatus]);

  useEffect(() => {
    if (viewMode === 'history') {
      void loadHistory();
    }
  }, [viewMode, loadHistory]);

  const handleUploadFile = async (file, { importAnyway = false } = {}) => {
    if (!file) return;
    setSelectedFile(file);
    setErrorState(null);
    setDuplicateWarning(null);
    setUploading(true);
    setUploadProgress(5);
    setStatusLabel('Uploading & running security inspection...');

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      const result = await ImportService.uploadFile(file, {
        signal: controller.signal,
        importAnyway,
        onUploadProgress: (pct) => {
          setUploadProgress(pct);
          if (pct >= 100) setStatusLabel('Scanning structure, macros & parsing preview...');
        },
      });

      const uploadObj = result.upload || {};
      const uploadId = typeof uploadObj['_id'] === 'string' ? uploadObj['_id'] : '';

      if (result.isDuplicate && result.existingQuiz && !importAnyway) {
        setDuplicateWarning({
          existingQuiz: result.existingQuiz,
          uploadId,
        });
        setUploading(false);
        return;
      }

      if (!uploadId) {
        throw new Error('Upload completed without a valid upload record.');
      }

      toast.success(`Uploaded "${file.name}". Opening column mapping workspace...`);
      navigate(`/mapping/${uploadId}`);
    } catch (err) {
      if (controller.signal.aborted) {
        setStatusLabel('Upload cancelled.');
        toast.info('Upload cancelled.');
      } else {
        const respData = err?.response?.data;
        const msg = respData?.message || err?.message || 'Upload failed security validation or parsing.';
        const code = respData?.failureCode || respData?.code || 'UPLOAD_ERROR';
        setErrorState({
          message: msg,
          code,
          isSecurity: Boolean(respData?.failureCode || String(msg).toLowerCase().includes('security') || String(msg).toLowerCase().includes('macro')),
        });
        toast.error(msg);
      }
      setUploading(false);
    } finally {
      uploadAbortRef.current = null;
    }
  };

  const handleCancelUpload = () => {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      setUploading(false);
    }
  };

  const handleDownloadSample = async (fmt) => {
    try {
      const blob = await ImportService.downloadSampleFile(fmt);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `quizfocus-sample.${fmt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${fmt.toUpperCase()} sample file.`);
    } catch (err) {
      toast.error(err?.message || `Could not download ${fmt.toUpperCase()} sample.`);
    }
  };

  const handleDeleteJob = async (jobId) => {
    try {
      await ImportService.deleteImportJob(jobId);
      setJobs((prev) => prev.filter((j) => j._id !== jobId));
      setConfirmDeleteId(null);
      toast.success('Import staging job removed. Previously saved quizzes remain intact.');
    } catch (err) {
      toast.error(err?.message || 'Failed to delete import job.');
    }
  };

  const handleCancelJob = async (jobId) => {
    try {
      const res = await ImportService.cancelImportJob(jobId);
      setJobs((prev) => prev.map((j) => (j._id === jobId ? res.job : j)));
      toast.success('Import job cancelled.');
    } catch (err) {
      toast.error(err?.message || 'Could not cancel job.');
    }
  };

  const handleRetryJob = async (jobId) => {
    try {
      const res = await ImportService.retryImportJob(jobId, { sync: true });
      setJobs((prev) => prev.map((j) => (j._id === jobId ? res.job : j)));
      toast.success('Import job reprocessed.');
    } catch (err) {
      toast.error(err?.message || 'Retry failed.');
    }
  };

  return (
    <div className="qf-upload-shell">
      <WorkspaceSidebarSection title="Import Workspace" order={1}>
        <div className="qf-sidebar-panel">
          <div className="qf-sidebar-nav-group" role="group" aria-label="Import sections">
            <button
              type="button"
              className={`qf-sidebar-nav-btn ${viewMode === 'upload' ? 'is-active' : ''}`}
              onClick={() => setViewMode('upload')}
            >
              <UploadIcon size={15} aria-hidden="true" />
              <span>Upload Dataset</span>
            </button>
            <button
              type="button"
              className={`qf-sidebar-nav-btn ${viewMode === 'history' ? 'is-active' : ''}`}
              onClick={() => setViewMode('history')}
            >
              <History size={15} aria-hidden="true" />
              <span>Import History</span>
            </button>
          </div>

          <div className="qf-sidebar-divider" />

          <div className="qf-sidebar-samples">
            <span className="qf-sidebar-label">Starter Sample Files</span>
            <div className="qf-sample-grid">
              {SAMPLE_FORMATS.map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  className="qf-sample-btn"
                  onClick={() => {
                    void handleDownloadSample(fmt.id);
                  }}
                >
                  <Download size={12} aria-hidden="true" />
                  <span>{fmt.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="qf-sidebar-divider" />

          <div className="qf-sidebar-notes">
            <strong>Supported Formats</strong>
            <p>CSV, TSV, Excel (.xlsx, .xls), JSON, TXT Q&amp;A, Word (.docx), searchable PDF &amp; ZIP bundles up to 50 MB.</p>
          </div>
        </div>
      </WorkspaceSidebarSection>

      {viewMode === 'upload' ? (
        <div className="qf-upload-main">
          <header className="qf-upload-header">
            <h1>Universal File Import</h1>
            <p>
              Import quiz datasets from CSV, TSV, Excel, JSON, Word (.docx), TXT, or PDF. Review rows, fix errors inline,
              and commit safely as a private draft.
            </p>
          </header>

          <div
            className={`qf-dropzone ${dragging ? 'is-dragging' : ''} ${uploading ? 'is-uploading' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer?.files?.[0];
              if (f) void handleUploadFile(f);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_EXTENSIONS}
              aria-label="Choose quiz dataset file"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadFile(f);
              }}
              hidden
            />

            {uploading ? (
              <div className="qf-upload-progress-box" role="status">
                <Loader2 size={28} className="qf-spin" aria-hidden="true" />
                <strong>{selectedFile?.name || 'Uploading file...'}</strong>
                <span>{statusLabel} ({uploadProgress}%)</span>
                <div className="qf-progress-bar">
                  <div
                    className="qf-progress-fill"
                    style={{ transform: `scaleX(${Math.max(0, Math.min(100, uploadProgress)) / 100})` }}
                  />
                </div>
                <button type="button" className="qf-btn-secondary" onClick={handleCancelUpload}>
                  <X size={14} aria-hidden="true" />
                  <span>Cancel Upload</span>
                </button>
              </div>
            ) : (
              <div className="qf-dropzone-idle">
                <div className="qf-dropzone-icon">
                  <FileSpreadsheet size={32} aria-hidden="true" />
                </div>
                <h2>Drop your quiz dataset here</h2>
                <p>CSV, TSV, XLSX, XLS, JSON, TXT Q&amp;A, DOCX, or searchable PDF</p>
                <div className="qf-action-row">
                  <button
                    type="button"
                    className="qf-btn-primary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <UploadIcon size={16} aria-hidden="true" />
                    <span>Select File</span>
                  </button>
                  <button
                    type="button"
                    className="qf-btn-secondary"
                    onClick={() => setViewMode('history')}
                  >
                    <History size={16} aria-hidden="true" />
                    <span>View Past Imports</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {duplicateWarning && (
            <div className="qf-failure-card qf-duplicate-card" role="status">
              <div className="qf-card-header-row">
                <AlertTriangle size={20} className="qf-accent-icon" aria-hidden="true" />
                <h3 className="qf-card-title">Exact File Already Imported</h3>
              </div>
              <p className="qf-card-desc">
                You already imported this exact file as <strong>{duplicateWarning.existingQuiz?.title || 'an existing quiz'}</strong>.
                You can open that quiz or proceed to inspect and stage a new draft anyway.
              </p>
              <div className="qf-action-row">
                {duplicateWarning.existingQuiz?._id && (
                  <button
                    type="button"
                    className="qf-btn-secondary"
                    onClick={() => navigate(`/quiz/${duplicateWarning.existingQuiz._id}/edit`)}
                  >
                    Open Existing Quiz
                  </button>
                )}
                <button
                  type="button"
                  className="qf-btn-primary"
                  onClick={() => {
                    if (duplicateWarning.uploadId) {
                      navigate(`/mapping/${duplicateWarning.uploadId}`);
                    } else if (selectedFile) {
                      void handleUploadFile(selectedFile, { importAnyway: true });
                    }
                  }}
                >
                  <span>Inspect &amp; Map Anyway</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {errorState && (
            <div className={`qf-failure-card ${errorState.isSecurity ? 'quarantined' : 'failed'}`} role="alert">
              <div className="qf-card-header-row">
                {errorState.isSecurity ? (
                  <ShieldAlert size={20} className="qf-danger-icon" aria-hidden="true" />
                ) : (
                  <AlertCircle size={20} className="qf-danger-icon" aria-hidden="true" />
                )}
                <h3 className="qf-card-title">
                  {errorState.isSecurity ? 'File Rejected by Security Inspection' : 'Upload Could Not Be Processed'}
                </h3>
              </div>
              <p className="qf-card-desc">{errorState.message}</p>
              <div className="qf-action-row">
                {selectedFile && !errorState.isSecurity && (
                  <button
                    type="button"
                    className="qf-btn-primary"
                    onClick={() => {
                      void handleUploadFile(selectedFile, { importAnyway: true });
                    }}
                  >
                    <RefreshCw size={15} aria-hidden="true" />
                    <span>Retry Import</span>
                  </button>
                )}
                <button
                  type="button"
                  className="qf-btn-secondary"
                  onClick={() => {
                    setErrorState(null);
                    setSelectedFile(null);
                  }}
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="qf-upload-main">
          <div className="qf-history-header">
            <div>
              <h1>Import History &amp; Saved Jobs</h1>
              <p>Resume pending staged imports, inspect row errors, or clean up old temporary uploads without affecting saved quizzes.</p>
            </div>
            <button
              type="button"
              className="qf-btn-primary"
              onClick={() => setViewMode('upload')}
            >
              <UploadIcon size={15} aria-hidden="true" />
              <span>New Upload</span>
            </button>
          </div>

          <div className="qf-history-filters">
            <div className="qf-search-input-wrap">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                className="qf-input"
                placeholder="Search filenames..."
                aria-label="Search import history"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
              />
            </div>
            <select
              className="qf-select"
              aria-label="Filter import jobs by status"
              value={historyStatus}
              onChange={(e) => setHistoryStatus(e.target.value)}
            >
              <option value="all">All statuses</option>
              <option value="ready_for_review">Ready for Review</option>
              <option value="completed">Completed</option>
              <option value="parsing">In Progress</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <button type="button" className="qf-btn-secondary" onClick={() => void loadHistory()}>
              <RefreshCw size={14} className={historyLoading ? 'qf-spin' : ''} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>

          {historyLoading && jobs.length === 0 && uploads.length === 0 ? (
            <div className="qf-empty-panel">Loading import history...</div>
          ) : jobs.length === 0 && uploads.length === 0 ? (
            <div className="qf-empty-panel">
              <FileText size={24} aria-hidden="true" />
              <p>No import jobs found yet.</p>
              <button type="button" className="qf-btn-primary" onClick={() => setViewMode('upload')}>
                Upload First File
              </button>
            </div>
          ) : (
            <div className="qf-history-list" role="list">
              {jobs.map((job) => (
                <div key={job._id} role="listitem" className="qf-history-card">
                  <div className="qf-history-card-main">
                    <div className="qf-history-title-row">
                      <strong>{job.sourceFile?.originalName || 'Imported file'}</strong>
                      <span className={`qf-status-pill is-${job.status}`}>{job.status}</span>
                      {job.sourceFile?.type && (
                        <span className="qf-status-pill">{job.sourceFile.type.toUpperCase()}</span>
                      )}
                    </div>
                    <p className="qf-history-meta">
                      {job.progress.totalRows} rows · {job.progress.validCount} valid · {job.progress.invalidCount} errors
                      {job.commitResult?.quizId ? ' · Draft committed' : ''}
                    </p>
                  </div>
                  <div className="qf-action-row">
                    <button
                      type="button"
                      className="qf-btn-secondary"
                      onClick={() => navigate(`/mapping/${job.uploadId}?jobId=${encodeURIComponent(job._id)}`)}
                    >
                      Open Workspace
                    </button>
                    {['queued', 'parsing', 'validating'].includes(job.status) && (
                      <button
                        type="button"
                        className="qf-btn-secondary"
                        onClick={() => {
                          void handleCancelJob(job._id);
                        }}
                      >
                        Cancel
                      </button>
                    )}
                    {['failed', 'cancelled'].includes(job.status) && (
                      <button
                        type="button"
                        className="qf-btn-secondary"
                        onClick={() => {
                          void handleRetryJob(job._id);
                        }}
                      >
                        Retry
                      </button>
                    )}
                    {confirmDeleteId === job._id ? (
                      <>
                        <button
                          type="button"
                          className="qf-btn-danger"
                          onClick={() => {
                            void handleDeleteJob(job._id);
                          }}
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          className="qf-btn-secondary"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="qf-btn-icon"
                        aria-label={`Delete import job ${job.sourceFile?.originalName || job._id}`}
                        onClick={() => setConfirmDeleteId(job._id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {uploads
                .filter((u) => !jobs.some((j) => j.uploadId === String(u['_id'])))
                .map((u) => {
                  const id = String(u['_id'] || '');
                  return (
                    <div key={id} role="listitem" className="qf-history-card">
                      <div className="qf-history-card-main">
                        <div className="qf-history-title-row">
                          <strong>{String(u['originalName'] || 'Dataset')}</strong>
                          <span className="qf-status-pill">{String(u['status'] || 'uploaded')}</span>
                        </div>
                        <p className="qf-history-meta">
                          {String(u['fileType'] || '').toUpperCase()} · Uploaded dataset awaiting column mapping
                        </p>
                      </div>
                      <div className="qf-action-row">
                        <button
                          type="button"
                          className="qf-btn-primary"
                          onClick={() => navigate(`/mapping/${id}`)}
                        >
                          <CheckCircle2 size={14} aria-hidden="true" />
                          <span>Map &amp; Import</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
