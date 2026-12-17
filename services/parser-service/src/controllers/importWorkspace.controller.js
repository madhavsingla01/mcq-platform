/**
 * Universal File Import Workspace Controller (Phase 02.04)
 * MappingTemplate CRUD, inspection with parsing options, sample file downloads,
 * chunked async ImportJob + ImportRow review/editing, error CSV export, and idempotent commit.
 */

import XLSX from 'xlsx';
import mongoose from 'mongoose';
import Upload from '../models/Upload.model.js';
import MappingTemplate from '../models/MappingTemplate.model.js';
import ImportJob from '../models/ImportJob.model.js';
import ImportRow from '../models/ImportRow.model.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { assertUploadAccess } from '../utils/authorizeUpload.js';
import { validateColumnMapping } from '../services/parser/validateColumnMapping.js';
import { sanitizeFormulaPrefix } from '../services/security/formulaSanitizer.service.js';
import { findDuplicateQuiz } from '../services/upload/fileHash.service.js';
import {
  canonicalizeText,
  computeQuestionFingerprint,
  computeJobProgress,
  applyThreeLevelDuplicateDetection,
  normalizeParsingOptions,
  parseUploadWithOptions,
  processImportJob,
  generateImportErrorCsv,
  commitImportJobToQuizService,
} from '../services/parser/importPipeline.service.js';

function getSessionId(req) {
  return (
    req.get?.('x-client-session-id') ||
    req.get?.('x-quiz-session-id') ||
    req.headers?.['x-client-session-id'] ||
    req.headers?.['x-quiz-session-id'] ||
    req.body?.sessionId ||
    req.query?.sessionId ||
    null
  );
}

function assertJobAccess(job, req) {
  if (!job) {
    throw new AppError('Import job not found', 404);
  }
  const reqUserId = req.user?._id ? String(req.user._id) : null;
  const reqSessionId = getSessionId(req);

  if (job.userId) {
    if (!reqUserId || String(job.userId) !== reqUserId) {
      throw new AppError('You do not have permission to access this import job', 403);
    }
    return;
  }

  if (job.guestSessionId) {
    if (!reqSessionId || job.guestSessionId !== reqSessionId) {
      throw new AppError('You do not have permission to access this import job', 403);
    }
  }
}

function buildStoredZipBuffer(entries) {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf) => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };

  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.from(entry.content, 'utf8');
    const crc = crc32(dataBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localChunks.push(local, dataBuf);
    centralChunks.push(central);
    offset += local.length + dataBuf.length;
  }

  const cdBuffer = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, cdBuffer, eocd]);
}

// ============================================================================
// MAPPING TEMPLATE CRUD
// ============================================================================

export const listTemplates = catchAsync(async (req, res) => {
  const templates = await MappingTemplate.find({ userId: req.user._id })
    .sort({ updatedAt: -1 })
    .lean();

  res.json({
    success: true,
    data: { templates },
  });
});

export const createTemplate = catchAsync(async (req, res, next) => {
  const { name, description = '', fileType = 'any', parsingOptions = {}, columnMapping, defaultQuizSettings = {} } = req.body || {};

  if (!name || typeof name !== 'string' || !name.trim()) {
    return next(new AppError('Template name is required', 400));
  }
  if (!columnMapping || !columnMapping.question || !columnMapping.answer || !Array.isArray(columnMapping.options) || columnMapping.options.length < 2) {
    return next(new AppError('Template mapping requires question, answer, and at least 2 option columns', 400));
  }

  const template = await MappingTemplate.create({
    userId: req.user._id,
    name: name.trim(),
    description: String(description || '').trim(),
    fileType: fileType || 'any',
    parsingOptions: normalizeParsingOptions(parsingOptions),
    columnMapping,
    defaultQuizSettings,
    lastUsedAt: new Date(),
  });

  res.status(201).json({
    success: true,
    data: { template },
  });
});

export const updateTemplate = catchAsync(async (req, res, next) => {
  const template = await MappingTemplate.findById(req.params.templateId);
  if (!template) {
    return next(new AppError('Mapping template not found', 404));
  }
  if (String(template.userId) !== String(req.user._id)) {
    return next(new AppError('You do not have permission to update this template', 403));
  }

  const { name, description, fileType, parsingOptions, columnMapping, defaultQuizSettings } = req.body || {};
  if (name !== undefined) {
    if (!String(name).trim()) return next(new AppError('Template name cannot be empty', 400));
    template.name = String(name).trim();
  }
  if (description !== undefined) template.description = String(description || '').trim();
  if (fileType !== undefined) template.fileType = fileType;
  if (parsingOptions !== undefined) template.parsingOptions = normalizeParsingOptions(parsingOptions);
  if (columnMapping !== undefined) {
    if (!columnMapping.question || !columnMapping.answer || !Array.isArray(columnMapping.options) || columnMapping.options.length < 2) {
      return next(new AppError('Template mapping requires question, answer, and at least 2 option columns', 400));
    }
    template.columnMapping = columnMapping;
  }
  if (defaultQuizSettings !== undefined) template.defaultQuizSettings = defaultQuizSettings;
  template.lastUsedAt = new Date();
  await template.save();

  res.json({
    success: true,
    data: { template },
  });
});

export const deleteTemplate = catchAsync(async (req, res, next) => {
  const template = await MappingTemplate.findById(req.params.templateId);
  if (!template) {
    return next(new AppError('Mapping template not found', 404));
  }
  if (String(template.userId) !== String(req.user._id)) {
    return next(new AppError('You do not have permission to delete this template', 403));
  }

  await MappingTemplate.findByIdAndDelete(template._id);
  res.json({
    success: true,
    message: 'Mapping template deleted',
  });
});

// ============================================================================
// SAMPLE FORMAT TEMPLATES DOWNLOAD
// ============================================================================

export const downloadSampleFormat = catchAsync(async (req, res, next) => {
  const format = String(req.params.format || 'csv').toLowerCase();
  const sampleRows = [
    {
      Section: 'Core Basics',
      'Question Type': 'multiple_choice',
      Question: 'What does HTTP status code 201 indicate?',
      'Option A': 'Resource created successfully',
      'Option B': 'Unauthorized access',
      'Option C': 'Internal server error',
      'Option D': 'Moved permanently',
      'Correct Answer': 'A',
      Explanation: 'HTTP 201 Created confirms a new resource was created by the request.',
      Topic: 'Web Architecture',
      Difficulty: 'easy',
      Marks: '1',
      Tags: 'http,rest,api',
    },
    {
      Section: 'Core Basics',
      'Question Type': 'checkboxes',
      Question: 'Which of the following are ACID transaction properties?',
      'Option A': 'Atomicity',
      'Option B': 'Consistency',
      'Option C': 'Interpolation',
      'Option D': 'Durability',
      'Correct Answer': 'A;B;D',
      Explanation: 'ACID stands for Atomicity, Consistency, Isolation, and Durability.',
      Topic: 'Databases',
      Difficulty: 'medium',
      Marks: '2',
      Tags: 'databases,transactions',
    },
    {
      Section: 'Verification',
      'Question Type': 'true_false',
      Question: 'SHA-256 is a reversible encryption cipher.',
      'Option A': 'True',
      'Option B': 'False',
      'Correct Answer': 'False',
      Explanation: 'SHA-256 is a one-way cryptographic hash function, not an encryption cipher.',
      Topic: 'Security',
      Difficulty: 'easy',
      Marks: '1',
      Tags: 'crypto,security',
    },
  ];

  if (format === 'json') {
    const payload = {
      title: 'QuizFocus Sample Quiz',
      questions: sampleRows.map((r) => ({
        question: r.Question,
        questionType: r['Question Type'],
        options: [r['Option A'], r['Option B'], r['Option C'], r['Option D']].filter(Boolean),
        correctAnswer: r['Correct Answer'],
        explanation: r.Explanation,
        topic: r.Topic,
        difficulty: r.Difficulty,
        marks: Number(r.Marks),
        section: r.Section,
        tags: r.Tags,
      })),
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="quizfocus-sample.json"');
    return res.send(JSON.stringify(payload, null, 2));
  }

  if (format === 'tsv') {
    const headers = Object.keys(sampleRows[0]);
    const tsv = [
      headers.join('\t'),
      ...sampleRows.map((row) => headers.map((h) => String(row[h] ?? '').replace(/\t/g, ' ')).join('\t')),
    ].join('\n');
    res.setHeader('Content-Type', 'text/tab-separated-values; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="quizfocus-sample.tsv"');
    return res.send(tsv);
  }

  if (format === 'txt') {
    const txt = [
      '1. What does HTTP status code 201 indicate?',
      'A) Resource created successfully',
      'B) Unauthorized access',
      'C) Internal server error',
      'D) Moved permanently',
      'Answer: A',
      'Explanation: HTTP 201 Created confirms a new resource was created by the request.',
      'Topic: Web Architecture',
      'Difficulty: easy',
      'Marks: 1',
      '',
      '2. Which of the following are ACID transaction properties?',
      'A) Atomicity',
      'B) Consistency',
      'C) Interpolation',
      'D) Durability',
      'Answer: A;B;D',
      'Type: checkboxes',
      'Topic: Databases',
      'Difficulty: medium',
      'Marks: 2',
    ].join('\n');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="quizfocus-sample.txt"');
    return res.send(txt);
  }

  if (format === 'xlsx') {
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Questions');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="quizfocus-sample.xlsx"');
    return res.send(buffer);
  }

  if (format === 'docx') {
    const escapeXml = (s) =>
      String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const paragraphs = [
      '1. What does HTTP status code 201 indicate?',
      'A) Resource created successfully',
      'B) Unauthorized access',
      'C) Internal server error',
      'D) Moved permanently',
      'Answer: A',
      'Explanation: HTTP 201 Created confirms a new resource was created by the request.',
      '',
      '2. SHA-256 is a reversible encryption cipher.',
      'A) True',
      'B) False',
      'Answer: False',
      'Type: true_false',
    ]
      .map((line) => `<w:p><w:r><w:t>${escapeXml(line)}</w:t></w:r></w:p>`)
      .join('');

    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}</w:body></w:document>`;
    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
    const zipBuffer = buildStoredZipBuffer([
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: 'word/document.xml', content: documentXml },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', 'attachment; filename="quizfocus-sample.docx"');
    return res.send(zipBuffer);
  }

  if (format === 'csv') {
    const headers = Object.keys(sampleRows[0]);
    const csvCell = (val) => {
      const s = String(val ?? '');
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      headers.map(csvCell).join(','),
      ...sampleRows.map((row) => headers.map((h) => csvCell(row[h])).join(',')),
    ].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="quizfocus-sample.csv"');
    return res.send(csv);
  }

  return next(new AppError(`Unsupported sample format "${format}". Supported: csv, tsv, xlsx, json, txt, docx.`, 400));
});

// ============================================================================
// UPLOAD INSPECTION & STAGED IMPORT JOBS
// ============================================================================

export const inspectUploadWithOptions = catchAsync(async (req, res, next) => {
  const upload = await Upload.findById(req.params.uploadId);
  if (!upload) {
    return next(new AppError('Upload not found', 404));
  }
  assertUploadAccess(upload, req);

  const requestedOptions = req.body?.parsingOptions || req.body || {};
  const result = await parseUploadWithOptions(upload, requestedOptions);

  let exactFileDuplicate = null;
  if (req.user?._id && upload.fileHash) {
    const dupQuiz = await findDuplicateQuiz({
      fileHash: upload.fileHash,
      uploaderId: req.user._id,
    });
    if (dupQuiz) {
      exactFileDuplicate = {
        quizId: String(dupQuiz._id),
        title: dupQuiz.title,
      };
    }
  }

  upload.parsingOptions = result.parsingOptions;
  upload.selectedSheet = result.parsingOptions.sheetName || result.sheets[0] || '';
  upload.parsedData = {
    headers: result.headers,
    rowCount: result.rows.length,
    preview: result.rows.slice(0, 10),
  };
  upload.autoMapping = result.autoMapping;
  if (upload.status === 'uploaded') {
    upload.status = 'parsed';
  }
  await upload.save();

  res.json({
    success: true,
    data: {
      uploadId: String(upload._id),
      originalName: upload.originalName,
      fileType: upload.fileType,
      fileHash: upload.fileHash || null,
      headers: result.headers,
      sheets: result.sheets,
      totalRows: result.rows.length,
      previewRows: result.rows.slice(0, 15),
      parsingOptions: result.parsingOptions,
      autoMapping: result.autoMapping,
      metadata: result.metadata,
      exactFileDuplicate,
    },
  });
});

export const createImportJob = catchAsync(async (req, res, next) => {
  const { uploadId, parsingOptions = {}, columnMapping, templateId, sync = false, defaults = {} } = req.body || {};
  if (!uploadId || !mongoose.Types.ObjectId.isValid(uploadId)) {
    return next(new AppError('Valid uploadId is required', 400));
  }

  const upload = await Upload.findById(uploadId);
  if (!upload) {
    return next(new AppError('Upload not found', 404));
  }
  assertUploadAccess(upload, req);

  const parsedPreview = await parseUploadWithOptions(upload, parsingOptions);
  let resolvedMapping = columnMapping;

  if (!resolvedMapping && templateId && req.user?._id && mongoose.Types.ObjectId.isValid(templateId)) {
    const template = await MappingTemplate.findOne({ _id: templateId, userId: req.user._id }).lean();
    if (template) {
      resolvedMapping = template.columnMapping;
    }
  }

  if (!resolvedMapping) {
    resolvedMapping = parsedPreview.autoMapping.mapping;
  }

  const validationError = validateColumnMapping(parsedPreview.headers, resolvedMapping);
  if (validationError) {
    return next(new AppError(validationError, 400));
  }

  const job = await ImportJob.create({
    userId: req.user?._id || upload.userId || null,
    guestSessionId: req.user?._id ? null : upload.guestSessionId || getSessionId(req) || null,
    uploadId: upload._id,
    mappingTemplateId: templateId && mongoose.Types.ObjectId.isValid(templateId) ? templateId : null,
    sourceFile: {
      name: upload.fileName || upload.filename || '',
      originalName: upload.originalName,
      size: upload.fileSize,
      type: upload.fileType,
      hash: upload.fileHash || '',
    },
    parsingOptions: parsedPreview.parsingOptions,
    availableSheets: parsedPreview.sheets,
    headers: parsedPreview.headers,
    columnMapping: resolvedMapping,
    status: 'queued',
    progress: {
      processedRows: 0,
      totalRows: parsedPreview.rows.length,
      validCount: 0,
      invalidCount: 0,
      warningCount: 0,
      duplicateCount: 0,
      excludedCount: 0,
      percent: 0,
    },
    checkpoint: {
      lastProcessedRow: 0,
      chunkSize: 100,
      heartbeatAt: new Date(),
    },
  });

  if (sync) {
    const completedJob = await processImportJob(job._id, { yieldBetweenChunks: false, defaults });
    return res.status(201).json({
      success: true,
      data: { job: completedJob },
    });
  }

  setImmediate(() => {
    processImportJob(job._id, { defaults }).catch(() => {});
  });

  res.status(202).json({
    success: true,
    data: { job },
  });
});

export const listImportJobs = catchAsync(async (req, res) => {
  const reqUserId = req.user?._id ? String(req.user._id) : null;
  const reqSessionId = getSessionId(req);

  const filter = reqUserId
    ? { userId: reqUserId }
    : reqSessionId
      ? { guestSessionId: reqSessionId, userId: null }
      : null;

  if (!filter) {
    return res.json({
      success: true,
      data: { jobs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } },
    });
  }

  if (req.query.status && req.query.status !== 'all') {
    filter.status = String(req.query.status);
  }
  if (req.query.fileType && req.query.fileType !== 'all') {
    filter['sourceFile.type'] = String(req.query.fileType).toLowerCase();
  }
  if (req.query.search && String(req.query.search).trim()) {
    const safeTerm = String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter['sourceFile.originalName'] = { $regex: safeTerm, $options: 'i' };
  }

  const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || '20'), 10) || 20));
  const skip = (page - 1) * limit;

  const [jobs, total] = await Promise.all([
    ImportJob.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ImportJob.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: {
      jobs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    },
  });
});

export const getImportJob = catchAsync(async (req, res, next) => {
  const job = await ImportJob.findById(req.params.jobId).lean();
  if (!job) {
    return next(new AppError('Import job not found', 404));
  }
  assertJobAccess(job, req);

  res.json({
    success: true,
    data: { job },
  });
});

export const getImportRows = catchAsync(async (req, res, next) => {
  const job = await ImportJob.findById(req.params.jobId).lean();
  if (!job) {
    return next(new AppError('Import job not found', 404));
  }
  assertJobAccess(job, req);

  const filter = { jobId: job._id };
  const tab = String(req.query.filter || req.query.classification || 'all').toLowerCase();

  if (tab === 'valid') {
    filter.classification = 'valid';
    filter.excluded = false;
  } else if (tab === 'warning' || tab === 'warnings') {
    filter.classification = 'warning';
  } else if (tab === 'error' || tab === 'errors' || tab === 'invalid') {
    filter.classification = 'error';
  } else if (tab === 'duplicate' || tab === 'duplicates') {
    filter['duplicateInfo.isDuplicate'] = true;
  } else if (tab === 'excluded') {
    filter.excluded = true;
  }

  if (req.query.search && String(req.query.search).trim()) {
    const safe = String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { 'normalizedQuestion.questionText': { $regex: safe, $options: 'i' } },
      { 'normalizedQuestion.topic': { $regex: safe, $options: 'i' } },
      { 'normalizedQuestion.sectionName': { $regex: safe, $options: 'i' } },
    ];
  }

  const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '50'), 10) || 50));
  const skip = (page - 1) * limit;

  const [rows, total] = await Promise.all([
    ImportRow.find(filter).sort({ rowNumber: 1 }).skip(skip).limit(limit).lean(),
    ImportRow.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: {
      rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      progress: job.progress,
    },
  });
});

function recomputeEditedImportRow(rowDoc, patch = {}) {
  const prev = rowDoc.normalizedQuestion || {
    questionText: '',
    questionType: 'multiple_choice',
    options: [],
    correctAnswer: '',
    correctAnswers: [],
    explanation: '',
    topic: '',
    difficulty: 'medium',
    marks: 1,
    negativeMarks: 0,
    sectionName: '',
    tags: [],
    media: null,
  };

  const nextQuestionText =
    patch.questionText !== undefined ? sanitizeFormulaPrefix(String(patch.questionText).trim()) : prev.questionText;
  const nextType =
    patch.questionType !== undefined ? String(patch.questionType).trim() : (prev.questionType || 'multiple_choice');

  let nextOptions = Array.isArray(prev.options) ? prev.options.map((o) => ({ ...o })) : [];
  if (Array.isArray(patch.options)) {
    nextOptions = patch.options
      .map((opt, idx) => ({
        label: String.fromCharCode(65 + idx),
        text: sanitizeFormulaPrefix(String(typeof opt === 'string' ? opt : opt?.text ?? '').trim()),
        isCorrect: Boolean(typeof opt === 'object' ? opt?.isCorrect : false),
      }))
      .filter((o) => o.text !== '');
  }

  let nextCorrectAnswer =
    patch.correctAnswer !== undefined ? sanitizeFormulaPrefix(String(patch.correctAnswer).trim()) : prev.correctAnswer;
  let nextCorrectAnswers = Array.isArray(patch.correctAnswers)
    ? patch.correctAnswers.map((a) => sanitizeFormulaPrefix(String(a).trim())).filter(Boolean)
    : Array.isArray(prev.correctAnswers)
      ? prev.correctAnswers
      : [];

  if (patch.correctAnswer !== undefined && patch.correctAnswers === undefined) {
    const matched = nextOptions.filter((opt) => canonicalizeText(opt.text) === canonicalizeText(nextCorrectAnswer));
    if (matched.length > 0) {
      nextCorrectAnswers = matched.map((m) => m.text);
      nextOptions = nextOptions.map((opt) => ({
        ...opt,
        isCorrect: canonicalizeText(opt.text) === canonicalizeText(nextCorrectAnswer),
      }));
    } else if (/^[A-Za-z]$/.test(nextCorrectAnswer)) {
      const idx = nextCorrectAnswer.toUpperCase().charCodeAt(0) - 65;
      if (nextOptions[idx]) {
        nextCorrectAnswer = nextOptions[idx].text;
        nextCorrectAnswers = [nextCorrectAnswer];
        nextOptions = nextOptions.map((opt, i) => ({ ...opt, isCorrect: i === idx }));
      } else {
        nextCorrectAnswers = [];
        nextOptions = nextOptions.map((opt) => ({ ...opt, isCorrect: false }));
      }
    } else {
      nextCorrectAnswers = [];
      nextOptions = nextOptions.map((opt) => ({ ...opt, isCorrect: false }));
    }
  } else if (patch.correctAnswers !== undefined) {
    const targetSet = new Set(nextCorrectAnswers.map((a) => canonicalizeText(a)));
    nextOptions = nextOptions.map((opt) => ({
      ...opt,
      isCorrect: targetSet.has(canonicalizeText(opt.text)),
    }));
    const validMatches = nextOptions.filter((o) => o.isCorrect).map((o) => o.text);
    nextCorrectAnswers = validMatches;
    nextCorrectAnswer = validMatches[0] || '';
  }

  const errors = [];
  if (!nextQuestionText) {
    errors.push({ field: 'questionText', code: 'EMPTY_QUESTION', message: 'Question text cannot be empty.', severity: 'error' });
  }
  if (nextType !== 'short_answer' && nextOptions.length < 2) {
    errors.push({ field: 'options', code: 'INSUFFICIENT_OPTIONS', message: 'At least 2 non-empty answer options are required.', severity: 'error' });
  }
  const hasMatchedOption = nextOptions.some((o) => o.isCorrect);
  if (nextType !== 'short_answer' && (!nextCorrectAnswer || !hasMatchedOption)) {
    errors.push({ field: 'correctAnswer', code: 'INVALID_ANSWER', message: 'Select a valid correct option matching the answer choices.', severity: 'error' });
  }

  const marks = patch.marks !== undefined ? Number(patch.marks) : (prev.marks ?? 1);
  if (!Number.isFinite(marks) || marks <= 0) {
    errors.push({ field: 'marks', code: 'INVALID_MARKS', message: 'Marks must be greater than 0.', severity: 'warning' });
  }

  const negativeMarks = patch.negativeMarks !== undefined ? Number(patch.negativeMarks) : (prev.negativeMarks ?? 0);
  const difficulty = ['easy', 'medium', 'hard'].includes(String(patch.difficulty || prev.difficulty || 'medium').toLowerCase())
    ? String(patch.difficulty || prev.difficulty || 'medium').toLowerCase()
    : 'medium';

  const normalizedQuestion = {
    questionText: nextQuestionText,
    questionType: nextType,
    options: nextOptions,
    correctAnswer: nextCorrectAnswer,
    correctAnswers: nextCorrectAnswers,
    explanation: patch.explanation !== undefined ? sanitizeFormulaPrefix(String(patch.explanation || '')) : (prev.explanation || ''),
    topic: patch.topic !== undefined ? sanitizeFormulaPrefix(String(patch.topic || '')) : (prev.topic || ''),
    difficulty,
    marks: Number.isFinite(marks) && marks > 0 ? marks : 1,
    negativeMarks: Number.isFinite(negativeMarks) && negativeMarks >= 0 ? negativeMarks : 0,
    sectionName: patch.sectionName !== undefined ? sanitizeFormulaPrefix(String(patch.sectionName || '')) : (prev.sectionName || ''),
    tags: Array.isArray(patch.tags) ? patch.tags.map((t) => sanitizeFormulaPrefix(String(t).trim())).filter(Boolean) : (prev.tags || []),
    media: patch.media !== undefined ? patch.media : (prev.media || null),
  };

  const hasError = errors.some((e) => e.severity === 'error');
  rowDoc.normalizedQuestion = normalizedQuestion;
  rowDoc.errors = errors;
  rowDoc.classification = hasError ? 'error' : errors.some((e) => e.severity === 'warning') ? 'warning' : 'valid';
  rowDoc.questionFingerprint = hasError ? null : computeQuestionFingerprint(normalizedQuestion);
  if (patch.excluded !== undefined) {
    rowDoc.excluded = Boolean(patch.excluded);
  }
}

export const updateImportRow = catchAsync(async (req, res, next) => {
  const job = await ImportJob.findById(req.params.jobId);
  if (!job) return next(new AppError('Import job not found', 404));
  assertJobAccess(job, req);

  const row = await ImportRow.findOne({ _id: req.params.rowId, jobId: job._id });
  if (!row) return next(new AppError('Import row not found', 404));

  recomputeEditedImportRow(row, req.body || {});
  await row.save();

  const allRows = await ImportRow.find({ jobId: job._id }).sort({ rowNumber: 1 });
  const upload = await Upload.findById(job.uploadId).lean();
  const { contentFingerprint, duplicateSummary } = await applyThreeLevelDuplicateDetection({
    job,
    upload,
    stagedRows: allRows,
    userId: job.userId,
  });

  await Promise.all(allRows.map((r) => ImportRow.updateOne({ _id: r._id }, { $set: { errors: r.errors, classification: r.classification, duplicateInfo: r.duplicateInfo, questionFingerprint: r.questionFingerprint } })));

  job.contentFingerprint = contentFingerprint;
  job.duplicateSummary = duplicateSummary;
  job.progress = computeJobProgress(allRows, allRows.length, allRows.length);
  await job.save();

  const refreshedRow = await ImportRow.findById(row._id).lean();
  res.json({
    success: true,
    data: { row: refreshedRow, job },
  });
});

export const bulkUpdateImportRows = catchAsync(async (req, res, next) => {
  const job = await ImportJob.findById(req.params.jobId);
  if (!job) return next(new AppError('Import job not found', 404));
  assertJobAccess(job, req);

  const { action } = req.body || {};
  if (action === 'exclude_invalid') {
    await ImportRow.updateMany({ jobId: job._id, classification: 'error' }, { $set: { excluded: true } });
  } else if (action === 'exclude_duplicates') {
    await ImportRow.updateMany({ jobId: job._id, 'duplicateInfo.isDuplicate': true }, { $set: { excluded: true } });
  } else if (action === 'include_all') {
    await ImportRow.updateMany({ jobId: job._id }, { $set: { excluded: false } });
  } else {
    return next(new AppError('Unknown bulk row action', 400));
  }

  const allRows = await ImportRow.find({ jobId: job._id }).sort({ rowNumber: 1 });
  job.progress = computeJobProgress(allRows, allRows.length, allRows.length);
  await job.save();

  res.json({
    success: true,
    data: { job },
  });
});

export const cancelImportJob = catchAsync(async (req, res, next) => {
  const job = await ImportJob.findById(req.params.jobId);
  if (!job) return next(new AppError('Import job not found', 404));
  assertJobAccess(job, req);

  if (['completed', 'cancelled'].includes(job.status)) {
    return res.json({ success: true, data: { job } });
  }

  job.cancelRequested = true;
  if (['queued', 'inspecting', 'ready_for_review', 'failed'].includes(job.status)) {
    job.status = 'cancelled';
  }
  await job.save();

  res.json({
    success: true,
    data: { job },
  });
});

export const retryImportJob = catchAsync(async (req, res, next) => {
  const job = await ImportJob.findById(req.params.jobId);
  if (!job) return next(new AppError('Import job not found', 404));
  assertJobAccess(job, req);

  job.cancelRequested = false;
  job.errorMessage = '';
  if (req.body?.resetCheckpoint) {
    job.checkpoint = { lastProcessedRow: 0, chunkSize: 100, heartbeatAt: new Date() };
  }
  if (req.body?.parsingOptions) {
    job.parsingOptions = normalizeParsingOptions(req.body.parsingOptions);
  }
  if (req.body?.columnMapping) {
    job.columnMapping = req.body.columnMapping;
  }
  job.status = 'queued';
  await job.save();

  if (req.body?.sync) {
    const processed = await processImportJob(job._id, { yieldBetweenChunks: false });
    return res.json({ success: true, data: { job: processed } });
  }

  setImmediate(() => {
    processImportJob(job._id).catch(() => {});
  });

  res.status(202).json({
    success: true,
    data: { job },
  });
});

export const deleteImportJob = catchAsync(async (req, res, next) => {
  const job = await ImportJob.findById(req.params.jobId);
  if (!job) return next(new AppError('Import job not found', 404));
  assertJobAccess(job, req);

  // Only delete staging rows & job record; never delete independently saved quizzes!
  await ImportRow.deleteMany({ jobId: job._id });
  await ImportJob.findByIdAndDelete(job._id);

  res.json({
    success: true,
    message: 'Import job deleted',
  });
});

export const downloadErrorReportCsv = catchAsync(async (req, res, next) => {
  const job = await ImportJob.findById(req.params.jobId).lean();
  if (!job) return next(new AppError('Import job not found', 404));
  assertJobAccess(job, req);

  const issueRows = await ImportRow.find({
    jobId: job._id,
    $or: [
      { classification: { $in: ['error', 'warning'] } },
      { 'duplicateInfo.isDuplicate': true },
      { excluded: true },
    ],
  })
    .sort({ rowNumber: 1 })
    .limit(5000)
    .lean();

  const csvContent = generateImportErrorCsv(issueRows);
  const safeBaseName = sanitizeFormulaPrefix(String(job.sourceFile?.originalName || 'import').replace(/[^a-zA-Z0-9_.-]/g, '_'));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeBaseName}-issues.csv"`);
  res.send(csvContent);
});

export const commitImportJob = catchAsync(async (req, res, next) => {
  const job = await ImportJob.findById(req.params.jobId);
  if (!job) return next(new AppError('Import job not found', 404));
  assertJobAccess(job, req);

  if (job.status === 'cancelled') {
    return next(new AppError('Cannot commit a cancelled import job. Retry the job first.', 400));
  }

  const upload = await Upload.findById(job.uploadId);
  const stagedRows = await ImportRow.find({ jobId: job._id }).sort({ rowNumber: 1 }).lean();

  try {
    const result = await commitImportJobToQuizService({
      job,
      upload,
      stagedRows,
      body: req.body || {},
      forwardHeaders: {
        authorization: req.headers.authorization,
        cookie: req.headers.cookie,
        'x-quiz-session-id': req.headers['x-quiz-session-id'],
      },
    });

    res.status(result.idempotentReplay ? 200 : 201).json({
      success: true,
      data: result,
    });
  } catch (err) {
    return next(
      new AppError(err.message || 'Failed to commit import draft', err.statusCode || 500, err.details ? [err.details] : [])
    );
  }
});
