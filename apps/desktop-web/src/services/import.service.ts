import api from '../api/axios';

export interface ParsingOptionsPayload {
  sheetName?: string;
  sheetIndex?: number;
  delimiter?: string;
  encoding?: 'utf-8' | 'utf-16le' | 'latin1';
  hasHeader?: boolean;
}

export interface ImportColumnMapping {
  question: string;
  options: string[];
  answer: string;
  explanation?: string;
  topic?: string;
  difficulty?: string;
  marks?: string;
  negativeMarks?: string;
  questionType?: string;
  section?: string;
  tags?: string;
  serial?: string;
  media?: string;
}

export interface AutoMappingResult {
  mapping: ImportColumnMapping;
  confidence: Record<string, number>;
  overallConfidence: number;
  suggestions: Array<{ header: string; recommendation: string }>;
}

export interface MappingTemplateRecord {
  _id: string;
  name: string;
  description?: string;
  fileType: string;
  parsingOptions?: ParsingOptionsPayload;
  columnMapping: ImportColumnMapping;
  updatedAt?: string;
}

export interface StagedRowOption {
  label: string;
  text: string;
  isCorrect: boolean;
}

export interface StagedNormalizedQuestion {
  questionText: string;
  questionType: string;
  options: StagedRowOption[];
  correctAnswer: string;
  correctAnswers: string[];
  explanation: string;
  topic: string;
  difficulty: string;
  marks: number;
  negativeMarks: number;
  sectionName: string;
  tags: string[];
  media: { url: string; type: string } | null;
}

export interface StagedRowIssue {
  field: string;
  code: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface StagedImportRow {
  _id: string;
  jobId: string;
  uploadId: string;
  rowNumber: number;
  rawData: Record<string, string>;
  normalizedQuestion: StagedNormalizedQuestion | null;
  classification: 'valid' | 'warning' | 'error';
  errors: StagedRowIssue[];
  excluded: boolean;
  duplicateInfo?: {
    isDuplicate: boolean;
    matchLevel: 'none' | 'within_file' | 'quiz' | 'bank';
    matchedQuestionId?: string | null;
    matchedQuizId?: string | null;
    matchedQuizTitle?: string | null;
    duplicateOfRow?: number | null;
  };
}

export interface ImportJobRecord {
  _id: string;
  uploadId: string;
  sourceFile: {
    name: string;
    originalName: string;
    size: number;
    type: string;
    hash?: string;
  };
  parsingOptions: ParsingOptionsPayload;
  availableSheets: string[];
  headers: string[];
  columnMapping: ImportColumnMapping | null;
  status:
    | 'queued'
    | 'inspecting'
    | 'parsing'
    | 'validating'
    | 'ready_for_review'
    | 'committing'
    | 'completed'
    | 'cancelled'
    | 'failed';
  progress: {
    processedRows: number;
    totalRows: number;
    validCount: number;
    invalidCount: number;
    warningCount: number;
    duplicateCount: number;
    excludedCount: number;
    percent: number;
  };
  duplicateSummary?: {
    exactFileDuplicate?: { quizId: string; title: string } | null;
    identicalContentDuplicate?: { quizId: string; title: string; source: string } | null;
    questionDuplicateCount?: number;
    withinFileDuplicateCount?: number;
  };
  commitResult?: {
    draftId?: string;
    quizId?: string;
    insertedCount?: number;
    skippedCount?: number;
    excludedCount?: number;
    idempotentReplay?: boolean;
  } | null;
  errorMessage?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UploadInspectResult {
  uploadId: string;
  originalName: string;
  fileType: string;
  fileHash: string | null;
  headers: string[];
  sheets: string[];
  totalRows: number;
  previewRows: Array<Record<string, string>>;
  parsingOptions: ParsingOptionsPayload;
  autoMapping: AutoMappingResult;
  exactFileDuplicate: { quizId: string; title: string } | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function getPayloadRecord(responseData: unknown): Record<string, unknown> {
  if (isRecord(responseData) && isRecord(responseData['data'])) {
    return responseData['data'];
  }
  return isRecord(responseData) ? responseData : {};
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function toStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function toColumnMapping(raw: unknown): ImportColumnMapping {
  const rec = isRecord(raw) ? raw : {};
  const mapping: ImportColumnMapping = {
    question: asString(rec['question']),
    options: toStringArray(rec['options']),
    answer: asString(rec['answer']),
  };
  const optionalKeys = ['explanation', 'topic', 'difficulty', 'marks', 'negativeMarks', 'questionType', 'section', 'tags', 'serial', 'media'] as const;
  for (const key of optionalKeys) {
    const v = rec[key];
    if (typeof v === 'string' && v) {
      mapping[key] = v;
    }
  }
  return mapping;
}

function toParsingOptions(raw: unknown): ParsingOptionsPayload {
  const rec = isRecord(raw) ? raw : {};
  const encRaw = asString(rec['encoding'], 'utf-8');
  const encoding: 'utf-8' | 'utf-16le' | 'latin1' =
    encRaw === 'utf-16le' || encRaw === 'latin1' ? encRaw : 'utf-8';
  return {
    ...(typeof rec['sheetName'] === 'string' ? { sheetName: rec['sheetName'] } : {}),
    ...(typeof rec['sheetIndex'] === 'number' ? { sheetIndex: rec['sheetIndex'] } : {}),
    ...(typeof rec['delimiter'] === 'string' ? { delimiter: rec['delimiter'] } : {}),
    encoding,
    ...(typeof rec['hasHeader'] === 'boolean' ? { hasHeader: rec['hasHeader'] } : {}),
  };
}

function toTemplateRecord(raw: unknown): MappingTemplateRecord {
  const rec = isRecord(raw) ? raw : {};
  return {
    _id: asString(rec['_id'] ?? rec['id']),
    name: asString(rec['name']),
    ...(typeof rec['description'] === 'string' ? { description: rec['description'] } : {}),
    fileType: asString(rec['fileType'], 'any'),
    parsingOptions: toParsingOptions(rec['parsingOptions']),
    columnMapping: toColumnMapping(rec['columnMapping']),
    ...(typeof rec['updatedAt'] === 'string' ? { updatedAt: rec['updatedAt'] } : {}),
  };
}

function toImportRow(raw: unknown): StagedImportRow {
  const rec = isRecord(raw) ? raw : {};
  const clsRaw = asString(rec['classification'], 'error');
  const classification: 'valid' | 'warning' | 'error' =
    clsRaw === 'valid' || clsRaw === 'warning' ? clsRaw : 'error';
  const rawErrors = Array.isArray(rec['errors']) ? rec['errors'] : [];
  const errors: StagedRowIssue[] = rawErrors.filter(isRecord).map((e) => ({
    field: asString(e['field']),
    code: asString(e['code']),
    message: asString(e['message']),
    severity: e['severity'] === 'warning' ? 'warning' : 'error',
  }));
  const rawDataRec = isRecord(rec['rawData']) ? rec['rawData'] : {};
  const rawData: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawDataRec)) {
    rawData[k] = typeof v === 'string' ? v : String(v ?? '');
  }

  const nqRec = isRecord(rec['normalizedQuestion']) ? rec['normalizedQuestion'] : null;
  const normalizedQuestion: StagedNormalizedQuestion | null = nqRec
    ? {
        questionText: asString(nqRec['questionText']),
        questionType: asString(nqRec['questionType'], 'multiple_choice'),
        options: (Array.isArray(nqRec['options']) ? nqRec['options'] : []).filter(isRecord).map((o) => ({
          label: asString(o['label']),
          text: asString(o['text']),
          isCorrect: o['isCorrect'] === true,
        })),
        correctAnswer: asString(nqRec['correctAnswer']),
        correctAnswers: toStringArray(nqRec['correctAnswers']),
        explanation: asString(nqRec['explanation']),
        topic: asString(nqRec['topic']),
        difficulty: asString(nqRec['difficulty'], 'medium'),
        marks: asNumber(nqRec['marks'], 1),
        negativeMarks: asNumber(nqRec['negativeMarks'], 0),
        sectionName: asString(nqRec['sectionName']),
        tags: toStringArray(nqRec['tags']),
        media: isRecord(nqRec['media'])
          ? { url: asString(nqRec['media']['url']), type: asString(nqRec['media']['type'], 'image') }
          : null,
      }
    : null;

  const dupRec = isRecord(rec['duplicateInfo']) ? rec['duplicateInfo'] : null;
  const matchRaw = dupRec ? asString(dupRec['matchLevel'], 'none') : 'none';
  const matchLevel: 'none' | 'within_file' | 'quiz' | 'bank' =
    matchRaw === 'within_file' || matchRaw === 'quiz' || matchRaw === 'bank' ? matchRaw : 'none';

  return {
    _id: asString(rec['_id'] ?? rec['id']),
    jobId: asString(rec['jobId']),
    uploadId: asString(rec['uploadId']),
    rowNumber: asNumber(rec['rowNumber'], 1),
    rawData,
    normalizedQuestion,
    classification,
    errors,
    excluded: rec['excluded'] === true,
    ...(dupRec
      ? {
          duplicateInfo: {
            isDuplicate: dupRec['isDuplicate'] === true,
            matchLevel,
            matchedQuestionId: typeof dupRec['matchedQuestionId'] === 'string' ? dupRec['matchedQuestionId'] : null,
            matchedQuizId: typeof dupRec['matchedQuizId'] === 'string' ? dupRec['matchedQuizId'] : null,
            matchedQuizTitle: typeof dupRec['matchedQuizTitle'] === 'string' ? dupRec['matchedQuizTitle'] : null,
            duplicateOfRow: typeof dupRec['duplicateOfRow'] === 'number' ? dupRec['duplicateOfRow'] : null,
          },
        }
      : {}),
  };
}

function toImportJob(raw: unknown): ImportJobRecord {
  const rec = isRecord(raw) ? raw : {};
  const sf = isRecord(rec['sourceFile']) ? rec['sourceFile'] : {};
  const prog = isRecord(rec['progress']) ? rec['progress'] : {};
  const statusRaw = asString(rec['status'], 'queued');
  const status: ImportJobRecord['status'] =
    statusRaw === 'inspecting' ||
    statusRaw === 'parsing' ||
    statusRaw === 'validating' ||
    statusRaw === 'ready_for_review' ||
    statusRaw === 'committing' ||
    statusRaw === 'completed' ||
    statusRaw === 'cancelled' ||
    statusRaw === 'failed'
      ? statusRaw
      : 'queued';

  const dupSum = isRecord(rec['duplicateSummary']) ? rec['duplicateSummary'] : null;
  const exactDup = dupSum && isRecord(dupSum['exactFileDuplicate']) ? dupSum['exactFileDuplicate'] : null;
  const contentDup = dupSum && isRecord(dupSum['identicalContentDuplicate']) ? dupSum['identicalContentDuplicate'] : null;
  const commitRec = isRecord(rec['commitResult']) ? rec['commitResult'] : null;

  return {
    _id: asString(rec['_id'] ?? rec['id']),
    uploadId: asString(rec['uploadId']),
    sourceFile: {
      name: asString(sf['name']),
      originalName: asString(sf['originalName']),
      size: asNumber(sf['size']),
      type: asString(sf['type']),
      ...(typeof sf['hash'] === 'string' ? { hash: sf['hash'] } : {}),
    },
    parsingOptions: toParsingOptions(rec['parsingOptions']),
    availableSheets: toStringArray(rec['availableSheets']),
    headers: toStringArray(rec['headers']),
    columnMapping: isRecord(rec['columnMapping']) ? toColumnMapping(rec['columnMapping']) : null,
    status,
    progress: {
      processedRows: asNumber(prog['processedRows']),
      totalRows: asNumber(prog['totalRows']),
      validCount: asNumber(prog['validCount']),
      invalidCount: asNumber(prog['invalidCount']),
      warningCount: asNumber(prog['warningCount']),
      duplicateCount: asNumber(prog['duplicateCount']),
      excludedCount: asNumber(prog['excludedCount']),
      percent: asNumber(prog['percent']),
    },
    ...(dupSum
      ? {
          duplicateSummary: {
            exactFileDuplicate: exactDup
              ? { quizId: asString(exactDup['quizId']), title: asString(exactDup['title']) }
              : null,
            identicalContentDuplicate: contentDup
              ? {
                  quizId: asString(contentDup['quizId']),
                  title: asString(contentDup['title']),
                  source: asString(contentDup['source'], 'quiz'),
                }
              : null,
            questionDuplicateCount: asNumber(dupSum['questionDuplicateCount']),
            withinFileDuplicateCount: asNumber(dupSum['withinFileDuplicateCount']),
          },
        }
      : {}),
    ...(commitRec
      ? {
          commitResult: {
            draftId: asString(commitRec['draftId'] ?? commitRec['quizId']),
            quizId: asString(commitRec['quizId'] ?? commitRec['draftId']),
            insertedCount: asNumber(commitRec['insertedCount']),
            skippedCount: asNumber(commitRec['skippedCount']),
            excludedCount: asNumber(commitRec['excludedCount']),
            idempotentReplay: commitRec['idempotentReplay'] === true,
          },
        }
      : {}),
    ...(typeof rec['errorMessage'] === 'string' ? { errorMessage: rec['errorMessage'] } : {}),
    ...(typeof rec['createdAt'] === 'string' ? { createdAt: rec['createdAt'] } : {}),
    ...(typeof rec['updatedAt'] === 'string' ? { updatedAt: rec['updatedAt'] } : {}),
  };
}

function toPagination(raw: unknown): { page: number; limit: number; total: number; totalPages: number } {
  const rec = isRecord(raw) ? raw : {};
  return {
    page: asNumber(rec['page'], 1),
    limit: asNumber(rec['limit'], 20),
    total: asNumber(rec['total'], 0),
    totalPages: asNumber(rec['totalPages'], 0),
  };
}

export const ImportService = {
  uploadFile: async (
    file: File,
    options: {
      signal?: AbortSignal;
      onUploadProgress?: (percent: number) => void;
      importAnyway?: boolean;
    } = {}
  ): Promise<{ upload: Record<string, unknown>; isDuplicate?: boolean; existingQuiz?: Record<string, unknown> | null }> => {
    const formData = new FormData();
    formData.append('file', file);
    if (options.importAnyway) {
      formData.append('importAnyway', 'true');
    }

    const { data } = await api.post('/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      ...(options.signal ? { signal: options.signal } : {}),
      onUploadProgress: (evt) => {
        if (evt.total && options.onUploadProgress) {
          options.onUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      },
    });
    const payload = getPayloadRecord(data);
    return {
      upload: isRecord(payload['upload']) ? payload['upload'] : {},
      isDuplicate: payload['isDuplicate'] === true,
      existingQuiz: isRecord(payload['existingQuiz']) ? payload['existingQuiz'] : null,
    };
  },

  listUploads: async (params: {
    page?: number;
    limit?: number;
    status?: string;
    fileType?: string;
    search?: string;
  } = {}): Promise<{ uploads: Array<Record<string, unknown>>; pagination?: Record<string, number> }> => {
    const { data } = await api.get('/upload/my', { params });
    const payload = getPayloadRecord(data);
    const uploads = (Array.isArray(payload['uploads']) ? payload['uploads'] : []).filter(isRecord);
    return {
      uploads,
      ...(isRecord(payload['pagination']) ? { pagination: toPagination(payload['pagination']) } : {}),
    };
  },

  deleteUpload: async (uploadId: string): Promise<void> => {
    await api.delete(`/upload/${uploadId}`);
  },

  inspectUpload: async (
    uploadId: string,
    parsingOptions: ParsingOptionsPayload = {}
  ): Promise<UploadInspectResult> => {
    const { data } = await api.post(`/parser/imports/inspect/${uploadId}`, { parsingOptions });
    const payload = getPayloadRecord(data);
    const autoRec = isRecord(payload['autoMapping']) ? payload['autoMapping'] : {};
    const confRec = isRecord(autoRec['confidence']) ? autoRec['confidence'] : {};
    const confidence: Record<string, number> = {};
    for (const [k, v] of Object.entries(confRec)) {
      confidence[k] = asNumber(v);
    }
    const previewRowsRaw = Array.isArray(payload['previewRows']) ? payload['previewRows'] : [];
    const previewRows: Array<Record<string, string>> = previewRowsRaw.filter(isRecord).map((row) => {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(row)) {
        clean[k] = typeof v === 'string' ? v : String(v ?? '');
      }
      return clean;
    });
    const exactDup = isRecord(payload['exactFileDuplicate']) ? payload['exactFileDuplicate'] : null;

    return {
      uploadId: asString(payload['uploadId'], uploadId),
      originalName: asString(payload['originalName']),
      fileType: asString(payload['fileType']),
      fileHash: typeof payload['fileHash'] === 'string' ? payload['fileHash'] : null,
      headers: toStringArray(payload['headers']),
      sheets: toStringArray(payload['sheets']),
      totalRows: asNumber(payload['totalRows']),
      previewRows,
      parsingOptions: toParsingOptions(payload['parsingOptions']),
      autoMapping: {
        mapping: toColumnMapping(autoRec['mapping']),
        confidence,
        overallConfidence: asNumber(autoRec['overallConfidence']),
        suggestions: (Array.isArray(autoRec['suggestions']) ? autoRec['suggestions'] : [])
          .filter(isRecord)
          .map((s) => ({
            header: asString(s['header']),
            recommendation: asString(s['recommendation']),
          })),
      },
      exactFileDuplicate: exactDup
        ? { quizId: asString(exactDup['quizId']), title: asString(exactDup['title']) }
        : null,
    };
  },

  listTemplates: async (): Promise<{ templates: MappingTemplateRecord[] }> => {
    const { data } = await api.get('/parser/templates');
    const payload = getPayloadRecord(data);
    const templates = (Array.isArray(payload['templates']) ? payload['templates'] : []).map(toTemplateRecord);
    return { templates };
  },

  createTemplate: async (payload: {
    name: string;
    description?: string;
    fileType?: string;
    parsingOptions?: ParsingOptionsPayload;
    columnMapping: ImportColumnMapping;
  }): Promise<{ template: MappingTemplateRecord }> => {
    const { data } = await api.post('/parser/templates', payload);
    return { template: toTemplateRecord(getPayloadRecord(data)['template']) };
  },

  updateTemplate: async (
    templateId: string,
    payload: Partial<{
      name: string;
      description: string;
      fileType: string;
      parsingOptions: ParsingOptionsPayload;
      columnMapping: ImportColumnMapping;
    }>
  ): Promise<{ template: MappingTemplateRecord }> => {
    const { data } = await api.request({
      method: 'PATCH',
      url: `/parser/templates/${templateId}`,
      data: payload,
    });
    return { template: toTemplateRecord(getPayloadRecord(data)['template']) };
  },

  deleteTemplate: async (templateId: string): Promise<void> => {
    await api.delete(`/parser/templates/${templateId}`);
  },

  createImportJob: async (payload: {
    uploadId: string;
    parsingOptions?: ParsingOptionsPayload;
    columnMapping?: ImportColumnMapping;
    templateId?: string;
    sync?: boolean;
  }): Promise<{ job: ImportJobRecord }> => {
    const { data } = await api.post('/parser/imports/jobs', payload);
    return { job: toImportJob(getPayloadRecord(data)['job']) };
  },

  listImportJobs: async (params: {
    page?: number;
    limit?: number;
    status?: string;
    fileType?: string;
    search?: string;
  } = {}): Promise<{ jobs: ImportJobRecord[]; pagination: { page: number; limit: number; total: number; totalPages: number } }> => {
    const { data } = await api.get('/parser/imports/jobs', { params });
    const payload = getPayloadRecord(data);
    const jobs = (Array.isArray(payload['jobs']) ? payload['jobs'] : []).map(toImportJob);
    return { jobs, pagination: toPagination(payload['pagination']) };
  },

  getImportJob: async (jobId: string): Promise<{ job: ImportJobRecord }> => {
    const { data } = await api.get(`/parser/imports/jobs/${jobId}`);
    return { job: toImportJob(getPayloadRecord(data)['job']) };
  },

  getImportRows: async (
    jobId: string,
    params: { filter?: string; search?: string; page?: number; limit?: number } = {}
  ): Promise<{
    rows: StagedImportRow[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
    progress: ImportJobRecord['progress'];
  }> => {
    const { data } = await api.get(`/parser/imports/jobs/${jobId}/rows`, { params });
    const payload = getPayloadRecord(data);
    const rows = (Array.isArray(payload['rows']) ? payload['rows'] : []).map(toImportRow);
    const jobDummy = toImportJob({ progress: payload['progress'] });
    return { rows, pagination: toPagination(payload['pagination']), progress: jobDummy.progress };
  },

  updateImportRow: async (
    jobId: string,
    rowId: string,
    patch: Record<string, unknown>
  ): Promise<{ row: StagedImportRow; job: ImportJobRecord }> => {
    const { data } = await api.request({
      method: 'PATCH',
      url: `/parser/imports/jobs/${jobId}/rows/${rowId}`,
      data: patch,
    });
    const payload = getPayloadRecord(data);
    return {
      row: toImportRow(payload['row']),
      job: toImportJob(payload['job']),
    };
  },

  bulkUpdateRows: async (
    jobId: string,
    action: 'exclude_invalid' | 'exclude_duplicates' | 'include_all'
  ): Promise<{ job: ImportJobRecord }> => {
    const { data } = await api.post(`/parser/imports/jobs/${jobId}/rows/bulk`, { action });
    return { job: toImportJob(getPayloadRecord(data)['job']) };
  },

  cancelImportJob: async (jobId: string): Promise<{ job: ImportJobRecord }> => {
    const { data } = await api.post(`/parser/imports/jobs/${jobId}/cancel`);
    return { job: toImportJob(getPayloadRecord(data)['job']) };
  },

  retryImportJob: async (
    jobId: string,
    options: { resetCheckpoint?: boolean; parsingOptions?: ParsingOptionsPayload; columnMapping?: ImportColumnMapping; sync?: boolean } = {}
  ): Promise<{ job: ImportJobRecord }> => {
    const { data } = await api.post(`/parser/imports/jobs/${jobId}/retry`, options);
    return { job: toImportJob(getPayloadRecord(data)['job']) };
  },

  deleteImportJob: async (jobId: string): Promise<void> => {
    await api.delete(`/parser/imports/jobs/${jobId}`);
  },

  downloadErrorReportCsv: async (jobId: string): Promise<Blob> => {
    const { data } = await api.get(`/parser/imports/jobs/${jobId}/errors.csv`, {
      responseType: 'blob',
    });
    return data instanceof Blob ? data : new Blob([String(data ?? '')], { type: 'text/csv;charset=utf-8' });
  },

  downloadSampleFile: async (format: 'csv' | 'tsv' | 'xlsx' | 'json' | 'txt' | 'docx'): Promise<Blob> => {
    const { data } = await api.get(`/parser/samples/${format}`, {
      responseType: 'blob',
    });
    return data instanceof Blob ? data : new Blob([String(data ?? '')]);
  },

  commitImportJob: async (
    jobId: string,
    payload: {
      idempotencyKey?: string;
      targetDraftId?: string;
      expectedDraftVersion?: number;
      title?: string;
      description?: string;
      category?: string;
      difficulty?: string;
      tags?: string[];
      settings?: Record<string, unknown>;
      allowPartialImport?: boolean;
    }
  ): Promise<{
    draftId: string;
    quizId: string;
    insertedCount: number;
    skippedCount: number;
    excludedCount: number;
    idempotentReplay?: boolean;
    version?: number;
  }> => {
    const { data } = await api.post(`/parser/imports/jobs/${jobId}/commit`, payload);
    const rec = getPayloadRecord(data);
    return {
      draftId: asString(rec['draftId'] ?? rec['quizId']),
      quizId: asString(rec['quizId'] ?? rec['draftId']),
      insertedCount: asNumber(rec['insertedCount']),
      skippedCount: asNumber(rec['skippedCount']),
      excludedCount: asNumber(rec['excludedCount']),
      idempotentReplay: rec['idempotentReplay'] === true,
      version: asNumber(rec['version'], 1),
    };
  },
};

export default ImportService;
