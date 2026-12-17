import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Plus,
  Upload,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import ImportService, {
  type ImportColumnMapping,
  type ImportJobRecord,
  type StagedImportRow,
  type UploadInspectResult,
} from '../../../services/import.service';
import type { BuilderQuestion, BuilderQuestionType } from '../types';
import { createBuilderId } from '../editorState';

export interface BuilderInlineImportPanelProps {
  isLocked: boolean;
  onInsertQuestions: (questions: BuilderQuestion[], sectionTitles?: string[]) => void;
  onBackToQuestions: () => void;
}

function toBuilderQuestionType(rawType: string): BuilderQuestionType {
  if (
    rawType === 'checkboxes' ||
    rawType === 'dropdown' ||
    rawType === 'true_false' ||
    rawType === 'short_answer'
  ) {
    return rawType;
  }
  return 'multiple_choice';
}

function toBuilderDifficulty(rawDiff: string): 'Beginner' | 'Intermediate' | 'Advanced' {
  const lower = String(rawDiff || '').toLowerCase();
  if (lower === 'easy' || lower === 'beginner') return 'Beginner';
  if (lower === 'hard' || lower === 'advanced') return 'Advanced';
  return 'Intermediate';
}

export const BuilderInlineImportPanel: React.FC<BuilderInlineImportPanelProps> = ({
  isLocked,
  onInsertQuestions,
  onBackToQuestions,
}) => {
  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [inspectResult, setInspectResult] = useState<UploadInspectResult | null>(null);
  const [mapping, setMapping] = useState<ImportColumnMapping | null>(null);
  const [job, setJob] = useState<ImportJobRecord | null>(null);
  const [rows, setRows] = useState<StagedImportRow[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setErrorMsg(null);
    setUploading(true);
    setProgressPct(10);
    setInspectResult(null);
    setJob(null);
    setRows([]);

    try {
      const uploaded = await ImportService.uploadFile(file, {
        importAnyway: true,
        onUploadProgress: (pct) => setProgressPct(pct),
      });
      const uploadId = typeof uploaded.upload?.['_id'] === 'string' ? uploaded.upload['_id'] : '';
      if (!uploadId) {
        throw new Error('Upload succeeded without an upload identifier.');
      }
      const inspected = await ImportService.inspectUpload(uploadId, {});
      setInspectResult(inspected);
      setMapping(inspected.autoMapping.mapping);

      if (inspected.autoMapping.mapping.question && inspected.autoMapping.mapping.answer) {
        const jobRes = await ImportService.createImportJob({
          uploadId,
          parsingOptions: inspected.parsingOptions,
          columnMapping: inspected.autoMapping.mapping,
          sync: true,
        });
        setJob(jobRes.job);
        const rowsRes = await ImportService.getImportRows(jobRes.job._id, { limit: 100 });
        setRows(rowsRes.rows);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse file.');
    } finally {
      setUploading(false);
    }
  };

  const handleInsertIntoDraft = () => {
    const validRows = rows.filter(
      (r) => !r.excluded && r.classification !== 'error' && r.normalizedQuestion
    );
    if (validRows.length === 0) return;

    const converted: BuilderQuestion[] = validRows.map((row) => {
      const nq = row.normalizedQuestion;
      if (!nq) {
        return {
          id: createBuilderId('q'),
          type: 'multiple_choice',
          question: '',
          options: [],
          correctAnswerText: '',
          explanation: '',
          explanationMedia: [],
          marks: 1,
          negativeMarks: 0,
          difficulty: 'Intermediate',
          category: '',
          accessibilityMedia: [],
          sourceBankQuestionId: null,
        };
      }
      const qType = toBuilderQuestionType(nq.questionType);
      return {
        id: createBuilderId('q'),
        type: qType,
        question: nq.questionText,
        options: (nq.options || []).map((opt, idx) => ({
          id: createBuilderId('opt'),
          label: opt.label || String.fromCharCode(65 + idx),
          text: opt.text,
          isCorrect: Boolean(opt.isCorrect),
          accessibilityMedia: [],
        })),
        correctAnswerText: qType === 'short_answer' ? nq.correctAnswer : '',
        explanation: nq.explanation || '',
        explanationMedia: [],
        marks: Math.max(1, nq.marks || 1),
        negativeMarks: Math.max(0, nq.negativeMarks || 0),
        difficulty: toBuilderDifficulty(nq.difficulty),
        category: nq.topic || '',
        tags: nq.tags || [],
        accessibilityMedia: [],
        sourceBankQuestionId: null,
      };
    });

    onInsertQuestions(
      converted,
      Array.from(new Set(validRows.map((r) => r.normalizedQuestion?.sectionName || '').filter(Boolean)))
    );
    onBackToQuestions();
  };

  return (
    <section className="uqb-import-view" aria-label="Import questions into current quiz">
      <div className="uqb-view-top">
        <div>
          <h2>Import Questions Into This Quiz</h2>
          <p>
            Upload CSV, TSV, XLSX, JSON, TXT, DOCX, or readable PDF datasets directly into this draft, or use the{' '}
            <Link to="/create/upload" className="uqb-inline-link">
              Full Universal Import Workspace
            </Link>
            .
          </p>
        </div>
        <button type="button" className="uqb-tool-btn" onClick={onBackToQuestions}>
          Back to Questions
        </button>
      </div>

      {isLocked ? (
        <div className="uqb-panel-notice">
          Questions cannot be imported into an assessment that already has participant attempts.
        </div>
      ) : (
        <div className="uqb-config-card">
          <div className="uqb-import-drop-row">
            <label className="uqb-import-file-btn">
              <Upload size={16} aria-hidden="true" />
              <span>{uploading ? `Processing (${progressPct}%)...` : 'Choose Question Dataset'}</span>
              <input
                type="file"
                accept=".csv,.tsv,.xlsx,.xls,.json,.txt,.docx,.pdf"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  void handleFileChange(file);
                }}
                hidden
              />
            </label>
            <span className="uqb-muted-note">
              Supports CSV, TSV, Excel (.xlsx/.xls), JSON, TXT Q&amp;A, DOCX, and searchable PDF.
            </span>
          </div>

          {uploading && (
            <div className="uqb-status-row" role="status">
              <Loader2 size={15} className="uqb-spin" aria-hidden="true" />
              <span>Parsing and validating rows safely...</span>
            </div>
          )}

          {errorMsg && (
            <div className="uqb-panel-notice is-error" role="alert">
              <AlertCircle size={15} aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {inspectResult && !job && mapping && (
            <div className="uqb-panel-notice">
              <FileSpreadsheet size={15} aria-hidden="true" />
              <span>
                File parsed ({inspectResult.totalRows} rows), but automatic mapping needs column selection.{' '}
                <Link to={`/mapping/${inspectResult.uploadId}`} className="uqb-inline-link">
                  Open in Mapping Workspace
                </Link>
              </span>
            </div>
          )}

          {job && (
            <div className="uqb-import-summary-card">
              <div className="uqb-import-stats-row">
                <span className="uqb-tag-pill">Total: {job.progress.totalRows}</span>
                <span className="uqb-tag-pill is-ready">
                  <CheckCircle2 size={12} aria-hidden="true" /> Valid: {job.progress.validCount}
                </span>
                {job.progress.invalidCount > 0 && (
                  <span className="uqb-tag-pill is-error">Errors: {job.progress.invalidCount}</span>
                )}
                {job.progress.duplicateCount > 0 && (
                  <span className="uqb-tag-pill">Duplicates: {job.progress.duplicateCount}</span>
                )}
              </div>

              <div className="uqb-import-preview-list">
                {rows.slice(0, 6).map((r) => (
                  <div key={r._id} className={`uqb-import-preview-item is-${r.classification}`}>
                    <span className="uqb-row-num">#{r.rowNumber}</span>
                    <span className="uqb-row-q">
                      {r.normalizedQuestion?.questionText || '(Missing question prompt)'}
                    </span>
                    <span className="uqb-tag-pill">{r.classification}</span>
                  </div>
                ))}
              </div>

              <div className="uqb-import-actions-row">
                <button
                  type="button"
                  className="uqb-primary-btn"
                  disabled={job.progress.validCount === 0}
                  onClick={handleInsertIntoDraft}
                >
                  <Plus size={15} aria-hidden="true" />
                  <span>Append {job.progress.validCount} Question{job.progress.validCount === 1 ? '' : 's'} to Quiz</span>
                </button>
                <Link to={`/mapping/${job.uploadId}`} className="uqb-tool-btn">
                  Review All Rows in Full Importer
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default BuilderInlineImportPanel;
