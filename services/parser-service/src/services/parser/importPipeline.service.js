/**
 * Universal Import Pipeline Service (Phase 02.04)
 * Handles:
 * - File inspection & configurable parsing options (sheet, delimiter, encoding, header row)
 * - Smart mapping enrichment & validation
 * - Row-level canonical normalization & error/warning classification
 * - Chunked async staging (ImportJob + bounded ImportRow docs) with checkpoints & cancellation
 * - 3-Level owner-scoped duplicate detection (File -> Content -> Per-Question)
 * - Formula-injection-safe error CSV export
 * - Idempotent commit bridge to quiz-service private drafts
 */

import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import Upload from '../../models/Upload.model.js';
import Quiz from '../../models/Quiz.model.js';
import ImportJob from '../../models/ImportJob.model.js';
import ImportRow from '../../models/ImportRow.model.js';
import ParserRegistry from './strategies/ParserRegistry.js';
import { smartMapColumns } from './smartColumnMapper.js';
import { validateColumnMapping } from './validateColumnMapping.js';
import { detectAnswerFormat, matchAnswerToOption } from '../../utils/detectAnswer.js';
import { findDuplicateQuiz } from '../upload/fileHash.service.js';
import { sanitizeFormulaPrefix } from '../security/formulaSanitizer.service.js';
import { logger } from '../../utils/logger.js';

const getReadOnlyModel = (name, schemaDef, collectionName) => {
  if (mongoose.models[name]) return mongoose.models[name];
  const schema = new mongoose.Schema(schemaDef, { strict: false, collection: collectionName });
  return mongoose.model(name, schema);
};

const QuestionReadModel = () =>
  getReadOnlyModel(
    'Question',
    {
      quizId: mongoose.Schema.Types.ObjectId,
      questionText: String,
      questionType: String,
      options: [mongoose.Schema.Types.Mixed],
      correctAnswer: String,
      questionFingerprint: String,
    },
    'questions'
  );

const QuestionBankReadModel = () =>
  getReadOnlyModel(
    'QuestionBank',
    {
      userId: mongoose.Schema.Types.ObjectId,
      questionText: String,
      questionType: String,
      options: [mongoose.Schema.Types.Mixed],
      correctAnswer: String,
      fingerprint: String,
    },
    'questionbanks'
  );

export function canonicalizeText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function computeQuestionFingerprint(normalizedQuestion) {
  if (!normalizedQuestion || !canonicalizeText(normalizedQuestion.questionText)) {
    return null;
  }

  const options = Array.isArray(normalizedQuestion.options) ? normalizedQuestion.options : [];
  const optionEntries = options
    .map((opt) => ({
      text: canonicalizeText(typeof opt === 'string' ? opt : opt?.text),
      isCorrect: Boolean(opt?.isCorrect),
    }))
    .filter((o) => Boolean(o.text));

  const correctValues = Array.isArray(normalizedQuestion.correctAnswers) && normalizedQuestion.correctAnswers.length > 0
    ? normalizedQuestion.correctAnswers.map((a) => canonicalizeText(a)).sort()
    : optionEntries.filter((o) => o.isCorrect).map((o) => o.text).sort();

  const payload = {
    v: 1,
    prompt: canonicalizeText(normalizedQuestion.questionText),
    type: canonicalizeText(normalizedQuestion.questionType || 'multiple_choice'),
    options: optionEntries.map((o) => o.text),
    correct: correctValues,
  };

  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function computeLegacyPromptKey(questionText, options = []) {
  const prompt = canonicalizeText(questionText);
  if (!prompt) return '';
  const optionTexts = (options || [])
    .map((o) => canonicalizeText(typeof o === 'string' ? o : o?.text))
    .filter(Boolean)
    .sort();
  return `${prompt}::${optionTexts.join('|')}`;
}

export function computeContentFingerprint(questionFingerprints) {
  const clean = (questionFingerprints || []).filter(Boolean).sort();
  if (clean.length === 0) return null;
  return createHash('sha256').update(clean.join('|')).digest('hex');
}

export function normalizeParsingOptions(raw = {}) {
  const encoding = ['utf-8', 'utf-16le', 'latin1'].includes(String(raw.encoding || '').toLowerCase())
    ? String(raw.encoding).toLowerCase()
    : 'utf-8';
  const delimiterRaw = String(raw.delimiter ?? 'auto');
  const delimiter = ['auto', ',', ';', '|', '\t', 'tab'].includes(delimiterRaw)
    ? (delimiterRaw === 'tab' ? '\t' : delimiterRaw)
    : 'auto';

  return {
    sheetName: typeof raw.sheetName === 'string' ? raw.sheetName.trim() : '',
    sheetIndex: Number.isInteger(Number(raw.sheetIndex)) && Number(raw.sheetIndex) >= 0 ? Number(raw.sheetIndex) : 0,
    delimiter,
    encoding,
    hasHeader: raw.hasHeader === false || raw.hasHeader === 'false' ? false : true,
  };
}

/**
 * Enhances SmartColumnMapper with optional QuizFocus question bank fields.
 */
export function suggestImportColumnMapping(headers, rows) {
  const base = smartMapColumns(headers || [], rows || []);
  const used = new Set(
    [
      base.mapping.question,
      ...(base.mapping.options || []),
      base.mapping.answer,
      base.mapping.explanation,
      base.mapping.serial,
      base.mapping.media,
    ].filter(Boolean)
  );

  const matchField = (patterns) => {
    for (const h of headers || []) {
      if (used.has(h)) continue;
      const norm = String(h || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
      if (patterns.some((re) => re.test(norm))) {
        used.add(h);
        return h;
      }
    }
    return '';
  };

  const mapping = {
    question: base.mapping.question || '',
    options: Array.isArray(base.mapping.options) ? base.mapping.options : [],
    answer: base.mapping.answer || '',
    explanation: base.mapping.explanation || '',
    serial: base.mapping.serial || '',
    media: base.mapping.media || '',
    topic: matchField([/^(topic|subject|category|unit|chapter)$/]),
    difficulty: matchField([/^(difficulty|level|complexity)$/]),
    marks: matchField([/^(marks|points|score|weight)$/]),
    negativeMarks: matchField([/^(negative_marks|neg_marks|penalty|deduction)$/]),
    questionType: matchField([/^(question_type|qtype|type|format)$/]),
    section: matchField([/^(section|group|part|module)$/]),
    tags: matchField([/^(tags|keywords|labels)$/]),
  };

  return {
    ...base,
    mapping,
  };
}

const VALID_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
const ALLOWED_MEDIA_PROTOCOLS = /^(?:https?:\/\/|\/uploads\/|\/media\/)/i;

function normalizeQuestionTypeValue(rawType, optionCount, answerCount, optionTexts) {
  const token = canonicalizeText(rawType).replace(/[\s-]+/g, '_');
  if (token === 'checkboxes' || token === 'checkbox' || token === 'multi' || token === 'multiple' || token === 'multi_select') {
    return 'checkboxes';
  }
  if (token === 'true_false' || token === 'tf' || token === 'boolean' || token === 'bool') {
    return 'true_false';
  }
  if (token === 'dropdown' || token === 'short_answer') {
    return token;
  }
  if (token === 'multiple_choice' || token === 'mcq' || token === 'single' || token === 'single_choice') {
    return answerCount > 1 ? 'checkboxes' : 'multiple_choice';
  }
  if (answerCount > 1) return 'checkboxes';
  if (
    optionCount === 2 &&
    optionTexts.length === 2 &&
    canonicalizeText(optionTexts[0]) === 'true' &&
    canonicalizeText(optionTexts[1]) === 'false'
  ) {
    return 'true_false';
  }
  return 'multiple_choice';
}

function splitAnswerTokens(rawAnswer, options) {
  const str = String(rawAnswer ?? '').trim();
  if (!str) return [];

  // First check whether the whole rawAnswer directly matches a single option text cleanly
  const exactFullIdx = options.findIndex(
    (opt) => canonicalizeText(opt.text) === canonicalizeText(str)
  );
  if (exactFullIdx !== -1) {
    return [str];
  }

  // Otherwise split on ; or | or ,
  if (/[;|,]/.test(str)) {
    const parts = str
      .split(/[;|,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts;
  }

  return [str];
}

function sanitizeRawRow(row = {}) {
  const out = {};
  for (const [key, val] of Object.entries(row || {})) {
    out[sanitizeFormulaPrefix(key)] =
      typeof val === 'string' ? sanitizeFormulaPrefix(val) : cleanPrimitiveToString(val);
  }
  return out;
}

function cleanPrimitiveToString(val) {
  if (val === null || val === undefined) return '';
  return sanitizeFormulaPrefix(String(val));
}

function normalizeAndScoreAnswer(rawAnswer, optionObjects) {
  const tokens = splitAnswerTokens(rawAnswer, optionObjects);
  if (tokens.length === 0) {
    return { matchedIndices: [], unmatchedTokens: ['(empty)'] };
  }

  const matchedIndices = [];
  const unmatchedTokens = [];

  for (const token of tokens) {
    const fmt = detectAnswerFormat(token);
    let idx = -1;

    if (fmt.type === 'letter') {
      idx = fmt.value.charCodeAt(0) - 65;
      if (idx < 0 || idx >= optionObjects.length) idx = -1;
    } else if (fmt.type === 'number') {
      idx = Number.parseInt(fmt.value, 10) - 1;
      if (idx < 0 || idx >= optionObjects.length) idx = -1;
    } else {
      idx = matchAnswerToOption(token, optionObjects);
    }

    if (idx >= 0 && idx < optionObjects.length) {
      if (!matchedIndices.includes(idx)) matchedIndices.push(idx);
    } else {
      unmatchedTokens.push(token);
    }
  }

  return { matchedIndices, unmatchedTokens };
}

/**
 * Validates and normalizes a single raw row into canonical staged ImportRow payload.
 * Never invents missing correct answers.
 */
export function normalizeAndValidateImportRow(rawRow, rowNumber, mapping = {}, defaults = {}) {
  const safeRaw = sanitizeRawRow(rawRow);
  const errors = [];

  const getCell = (colName) => {
    if (!colName) return '';
    const direct = safeRaw[colName];
    if (direct !== undefined) return String(direct).trim();
    const sanitizedKey = sanitizeFormulaPrefix(colName);
    return safeRaw[sanitizedKey] !== undefined ? String(safeRaw[sanitizedKey]).trim() : '';
  };

  const questionText = getCell(mapping.question);
  if (!questionText) {
    errors.push({
      field: 'questionText',
      code: 'EMPTY_QUESTION',
      message: 'Question text cannot be empty.',
      severity: 'error',
    });
  }

  const rawTypeVal = getCell(mapping.questionType);
  const prelimType = canonicalizeText(rawTypeVal).replace(/[\s-]+/g, '_');

  const optionCols = Array.isArray(mapping.options) ? mapping.options : [];
  let rawOptions = optionCols.map((col) => getCell(col)).filter((text) => text !== '');
  if (rawOptions.length === 0 && (prelimType === 'true_false' || prelimType === 'tf' || prelimType === 'boolean')) {
    rawOptions = ['True', 'False'];
  }

  if (prelimType !== 'short_answer' && rawOptions.length < 2) {
    errors.push({
      field: 'options',
      code: 'INSUFFICIENT_OPTIONS',
      message: `At least 2 non-empty answer options are required (found ${rawOptions.length}).`,
      severity: 'error',
    });
  }

  // Warn on duplicate option text within the same question
  const seenOptionTexts = new Set();
  for (const text of rawOptions) {
    const key = canonicalizeText(text);
    if (key && seenOptionTexts.has(key)) {
      errors.push({
        field: 'options',
        code: 'DUPLICATE_OPTION_TEXT',
        message: `Duplicate answer option "${text}" in question.`,
        severity: 'warning',
      });
      break;
    }
    seenOptionTexts.add(key);
  }

  const optionObjects = rawOptions.map((text, idx) => ({
    label: String.fromCharCode(65 + idx),
    text,
    isCorrect: false,
  }));

  const rawAnswer = getCell(mapping.answer);
  let matchedIndices = [];
  if (!rawAnswer) {
    errors.push({
      field: 'correctAnswer',
      code: 'MISSING_ANSWER',
      message: 'Correct answer is missing.',
      severity: 'error',
    });
  } else if (prelimType !== 'short_answer' && optionObjects.length > 0) {
    const result = normalizeAndScoreAnswer(rawAnswer, optionObjects);
    matchedIndices = result.matchedIndices;
    if (result.unmatchedTokens.length > 0 || matchedIndices.length === 0) {
      errors.push({
        field: 'correctAnswer',
        code: 'INVALID_ANSWER',
        message: `Correct answer "${rawAnswer}" does not match any option (${optionObjects.map((o) => o.label).join(', ')}).`,
        severity: 'error',
      });
    }
  }

  matchedIndices.forEach((idx) => {
    if (optionObjects[idx]) optionObjects[idx].isCorrect = true;
  });

  const resolvedType = normalizeQuestionTypeValue(
    rawTypeVal,
    optionObjects.length,
    matchedIndices.length,
    rawOptions
  );

  if (
    resolvedType === 'true_false' &&
    matchedIndices.length > 1
  ) {
    errors.push({
      field: 'correctAnswer',
      code: 'TRUE_FALSE_MULTI_ANSWER',
      message: 'True/False questions must have exactly one correct answer.',
      severity: 'error',
    });
  }

  const explanation = getCell(mapping.explanation);
  const topic = getCell(mapping.topic) || defaults.topic || '';
  const rawDifficulty = getCell(mapping.difficulty).toLowerCase();
  let difficulty = defaults.difficulty || 'medium';
  if (rawDifficulty) {
    if (VALID_DIFFICULTIES.has(rawDifficulty)) {
      difficulty = rawDifficulty;
    } else {
      errors.push({
        field: 'difficulty',
        code: 'UNRECOGNIZED_DIFFICULTY',
        message: `Unrecognized difficulty "${rawDifficulty}"; defaulted to "${difficulty}".`,
        severity: 'warning',
      });
    }
  }

  const rawMarks = getCell(mapping.marks);
  let marks = 1;
  if (rawMarks !== '') {
    const parsedMarks = Number(rawMarks);
    if (!Number.isFinite(parsedMarks) || parsedMarks <= 0) {
      errors.push({
        field: 'marks',
        code: 'INVALID_MARKS',
        message: `Invalid marks value "${rawMarks}"; defaulted to 1.`,
        severity: 'warning',
      });
    } else {
      marks = parsedMarks;
    }
  }

  const rawNegMarks = getCell(mapping.negativeMarks);
  let negativeMarks = 0;
  if (rawNegMarks !== '') {
    const parsedNeg = Number(rawNegMarks);
    if (!Number.isFinite(parsedNeg) || parsedNeg < 0) {
      errors.push({
        field: 'negativeMarks',
        code: 'INVALID_NEGATIVE_MARKS',
        message: `Invalid negative marks value "${rawNegMarks}"; defaulted to 0.`,
        severity: 'warning',
      });
    } else {
      negativeMarks = parsedNeg;
    }
  }

  const sectionName = getCell(mapping.section);
  const rawTags = getCell(mapping.tags);
  const tags = rawTags
    ? rawTags
        .split(/[;,]/)
        .map((t) => sanitizeFormulaPrefix(t.trim()))
        .filter(Boolean)
    : [];

  const rawMedia = getCell(mapping.media);
  let media = null;
  if (rawMedia) {
    if (ALLOWED_MEDIA_PROTOCOLS.test(rawMedia)) {
      media = { url: rawMedia, type: /\.(mp3|wav|ogg|m4a)$/i.test(rawMedia) ? 'audio' : /\.(mp4|webm|mov)$/i.test(rawMedia) ? 'video' : 'image' };
    } else {
      errors.push({
        field: 'media',
        code: 'UNSAFE_MEDIA_URL',
        message: `Media reference "${rawMedia}" rejected (only https://, http://, /uploads/, or /media/ allowed).`,
        severity: 'warning',
      });
    }
  }

  const primaryCorrect =
    matchedIndices.length > 0 && optionObjects[matchedIndices[0]]
      ? optionObjects[matchedIndices[0]].text
      : prelimType === 'short_answer'
        ? rawAnswer
        : '';

  const correctAnswers =
    matchedIndices.length > 0
      ? matchedIndices.map((idx) => optionObjects[idx].text)
      : prelimType === 'short_answer' && rawAnswer
        ? [rawAnswer]
        : [];

  const normalizedQuestion = {
    questionText,
    questionType: resolvedType,
    options: optionObjects,
    correctAnswer: primaryCorrect,
    correctAnswers,
    explanation,
    topic,
    difficulty,
    marks,
    negativeMarks,
    sectionName,
    tags,
    media,
  };

  const hasError = errors.some((e) => e.severity === 'error');
  const hasWarning = errors.some((e) => e.severity === 'warning');
  const classification = hasError ? 'error' : hasWarning ? 'warning' : 'valid';
  const questionFingerprint = hasError ? null : computeQuestionFingerprint(normalizedQuestion);

  return {
    rowNumber,
    rawData: safeRaw,
    normalizedQuestion,
    classification,
    errors,
    questionFingerprint,
  };
}

/**
 * 3-Level owner-scoped duplicate detection (strictly privacy-preserving):
 * 1) File SHA-256 hash against owner's Quizzes
 * 2) Normalized dataset contentFingerprint against owner's Quizzes / completed ImportJobs
 * 3) Per-question fingerprint against earlier rows in same file + owner's Questions & QuestionBank
 */
export async function applyThreeLevelDuplicateDetection({ job, upload, stagedRows, userId, deps = {} }) {
  const duplicateSummary = {
    exactFileDuplicate: null,
    identicalContentDuplicate: null,
    questionDuplicateCount: 0,
    withinFileDuplicateCount: 0,
  };

  const QuizModel = deps.quizModel || Quiz;
  const QuestionModel = deps.questionModel || QuestionReadModel();
  const BankModel = deps.questionBankModel || QuestionBankReadModel();
  const dbReady = mongoose.connection?.readyState === 1;

  // Level 1: exact binary file hash (owner-scoped ONLY)
  if (userId && upload?.fileHash && (dbReady || deps.quizModel || QuizModel.findOne?._isMockFunction)) {
    const fileDupQuiz = await findDuplicateQuiz({
      fileHash: upload.fileHash,
      uploaderId: userId,
    });
    if (fileDupQuiz) {
      duplicateSummary.exactFileDuplicate = {
        quizId: String(fileDupQuiz._id),
        title: fileDupQuiz.title,
        visibility: fileDupQuiz.visibility || (fileDupQuiz.isPublic ? 'public' : 'private'),
      };
    }
  }

  const validFingerprints = stagedRows
    .filter((r) => r.classification !== 'error' && !r.excluded && r.questionFingerprint)
    .map((r) => r.questionFingerprint);
  const contentFingerprint = computeContentFingerprint(validFingerprints);

  // Level 2: identical dataset content hash across formats (owner-scoped ONLY)
  if (userId && contentFingerprint && (dbReady || deps.quizModel || QuizModel.findOne?._isMockFunction)) {
    const contentDupQuery = QuizModel.findOne({
      uploader: userId,
      'metadata.contentFingerprint': contentFingerprint,
    }).select('_id title visibility isPublic');
    const contentDupQuiz = typeof contentDupQuery?.lean === 'function'
      ? await contentDupQuery.lean()
      : await contentDupQuery;

    if (contentDupQuiz) {
      duplicateSummary.identicalContentDuplicate = {
        quizId: String(contentDupQuiz._id),
        title: contentDupQuiz.title,
        source: 'quiz',
      };
    }
  }

  // Build lookup sets for Level 3 owner-scoped library questions & QuestionBank
  const ownerFingerprintMap = new Map();
  const ownerPromptKeyMap = new Map();

  if (userId) {
    try {
      const canQueryQuizzes = dbReady || deps.quizModel || QuizModel.find?._isMockFunction;
      const ownerQuizzes = canQueryQuizzes
        ? await (async () => {
            const q = QuizModel.find({ uploader: userId })
              .select('_id title')
              .sort({ updatedAt: -1 })
              .limit(200);
            return typeof q?.lean === 'function' ? q.lean() : q;
          })()
        : [];

      const quizTitleMap = new Map((ownerQuizzes || []).map((q) => [String(q._id), q.title]));
      const quizIds = (ownerQuizzes || []).map((q) => q._id);

      const canQueryQuestions = dbReady || deps.questionModel || QuestionModel.find?._isMockFunction;
      if (quizIds.length > 0 && canQueryQuestions) {
        const eq = QuestionModel.find({ quizId: { $in: quizIds } })
          .select('_id quizId questionText questionType options correctAnswer questionFingerprint')
          .limit(3000);
        const existingQuestions = typeof eq?.lean === 'function' ? await eq.lean() : await eq;

        for (const q of existingQuestions || []) {
          const info = {
            matchLevel: 'quiz',
            matchedQuestionId: String(q._id),
            matchedQuizId: String(q.quizId),
            matchedQuizTitle: quizTitleMap.get(String(q.quizId)) || 'Your quiz',
          };
          if (q.questionFingerprint && !ownerFingerprintMap.has(q.questionFingerprint)) {
            ownerFingerprintMap.set(q.questionFingerprint, info);
          }
          const legacyKey = computeLegacyPromptKey(q.questionText, q.options);
          if (legacyKey && !ownerPromptKeyMap.has(legacyKey)) {
            ownerPromptKeyMap.set(legacyKey, info);
          }
        }
      }

      const canQueryBank = dbReady || deps.questionBankModel || BankModel.find?._isMockFunction;
      if (canQueryBank) {
        const bq = BankModel.find({ userId })
          .select('_id questionText options fingerprint')
          .limit(2000);
        const bankItems = typeof bq?.lean === 'function' ? await bq.lean() : await bq;

        for (const b of bankItems || []) {
          const info = {
            matchLevel: 'bank',
            matchedQuestionId: String(b._id),
            matchedQuizId: null,
            matchedQuizTitle: 'Question Bank',
          };
          if (b.fingerprint && !ownerFingerprintMap.has(b.fingerprint)) {
            ownerFingerprintMap.set(b.fingerprint, info);
          }
          const legacyKey = computeLegacyPromptKey(b.questionText, b.options);
          if (legacyKey && !ownerPromptKeyMap.has(legacyKey)) {
            ownerPromptKeyMap.set(legacyKey, info);
          }
        }
      }
    } catch (err) {
      logger.warn('Duplicate library scan skipped due to error:', err.message);
    }
  }

  // Within-file tracking & per-row classification annotations
  const seenInFile = new Map();
  for (const row of stagedRows) {
    // Strip prior duplicate warnings before recomputing cleanly
    row.errors = (row.errors || []).filter(
      (e) => e.code !== 'DUPLICATE_IN_FILE' && e.code !== 'DUPLICATE_IN_LIBRARY'
    );

    const fp = row.questionFingerprint;
    const legacyKey = row.normalizedQuestion
      ? computeLegacyPromptKey(row.normalizedQuestion.questionText, row.normalizedQuestion.options)
      : '';

    let duplicateInfo = {
      isDuplicate: false,
      matchLevel: 'none',
      matchedQuestionId: null,
      matchedQuizId: null,
      matchedQuizTitle: null,
      duplicateOfRow: null,
    };

    const dedupeKey = fp || legacyKey;
    if (dedupeKey && seenInFile.has(dedupeKey)) {
      const firstRowNum = seenInFile.get(dedupeKey);
      duplicateInfo = {
        isDuplicate: true,
        matchLevel: 'within_file',
        matchedQuestionId: null,
        matchedQuizId: null,
        matchedQuizTitle: null,
        duplicateOfRow: firstRowNum,
      };
      row.errors.push({
        field: 'questionText',
        code: 'DUPLICATE_IN_FILE',
        message: `Duplicate of row #${firstRowNum} in this import.`,
        severity: 'warning',
      });
      duplicateSummary.withinFileDuplicateCount += 1;
      duplicateSummary.questionDuplicateCount += 1;
    } else if (dedupeKey) {
      seenInFile.set(dedupeKey, row.rowNumber);
      const libMatch =
        (fp && ownerFingerprintMap.get(fp)) ||
        (legacyKey && ownerPromptKeyMap.get(legacyKey));
      if (libMatch) {
        duplicateInfo = {
          isDuplicate: true,
          matchLevel: libMatch.matchLevel,
          matchedQuestionId: libMatch.matchedQuestionId,
          matchedQuizId: libMatch.matchedQuizId,
          matchedQuizTitle: libMatch.matchedQuizTitle,
          duplicateOfRow: null,
        };
        row.errors.push({
          field: 'questionText',
          code: 'DUPLICATE_IN_LIBRARY',
          message:
            libMatch.matchLevel === 'bank'
              ? 'Already exists in your Question Bank.'
              : `Already exists in your quiz "${libMatch.matchedQuizTitle}".`,
          severity: 'warning',
        });
        duplicateSummary.questionDuplicateCount += 1;
      }
    }

    const hasError = row.errors.some((e) => e.severity === 'error');
    const hasWarning = row.errors.some((e) => e.severity === 'warning');
    row.classification = hasError ? 'error' : hasWarning ? 'warning' : 'valid';
    row.duplicateInfo = duplicateInfo;
  }

  return { contentFingerprint, duplicateSummary };
}

export function computeJobProgress(stagedRows, totalRows, processedRows) {
  let validCount = 0;
  let invalidCount = 0;
  let warningCount = 0;
  let duplicateCount = 0;
  let excludedCount = 0;

  for (const row of stagedRows) {
    if (row.excluded) excludedCount += 1;
    if (row.duplicateInfo?.isDuplicate) duplicateCount += 1;
    if (row.classification === 'error') {
      invalidCount += 1;
    } else if (row.classification === 'warning') {
      warningCount += 1;
      if (!row.excluded) validCount += 1;
    } else if (!row.excluded) {
      validCount += 1;
    }
  }

  const percent = totalRows > 0 ? Math.min(100, Math.round((processedRows / totalRows) * 100)) : 100;
  return {
    processedRows,
    totalRows,
    validCount,
    invalidCount,
    warningCount,
    duplicateCount,
    excludedCount,
    percent,
  };
}

/**
 * Parses the source upload with active parsing options and returns headers, rows, sheets,
 * resolved column mapping, and auto-mapping suggestions.
 */
export async function parseUploadWithOptions(upload, rawOptions = {}) {
  const parsingOptions = normalizeParsingOptions(rawOptions);
  const parsed = await ParserRegistry.parse(upload.filePath, upload.fileType, {
    fileType: upload.fileType,
    ...parsingOptions,
  });

  const headers = Array.isArray(parsed.headers) ? parsed.headers : [];
  const rows = Array.isArray(parsed.rows) ? parsed.rows : [];
  const sheets = Array.isArray(parsed.sheetNames) ? parsed.sheetNames : [];
  const autoSuggestion = suggestImportColumnMapping(headers, rows);

  return {
    parsingOptions,
    headers,
    rows,
    sheets,
    metadata: parsed.metadata || {},
    autoMapping: autoSuggestion,
  };
}

/**
 * Processes an ImportJob asynchronously in bounded chunks with checkpoints and cancellation.
 */
export async function processImportJob(jobId, options = {}) {
  const chunkSize = options.chunkSize || 100;
  const yieldBetweenChunks = options.yieldBetweenChunks !== false;

  const job = await ImportJob.findById(jobId);
  if (!job) {
    throw new Error(`ImportJob ${jobId} not found`);
  }

  if (job.cancelRequested || job.status === 'cancelled') {
    job.status = 'cancelled';
    await job.save();
    return job;
  }

  const upload = await Upload.findById(job.uploadId);
  if (!upload) {
    job.status = 'failed';
    job.errorMessage = 'Associated upload record not found';
    await job.save();
    return job;
  }

  job.attemptCount = (job.attemptCount || 0) + 1;
  job.status = 'parsing';
  job.checkpoint = {
    lastProcessedRow: job.checkpoint?.lastProcessedRow || 0,
    chunkSize,
    heartbeatAt: new Date(),
  };
  await job.save();

  try {
    const parsedResult = await parseUploadWithOptions(upload, job.parsingOptions);
    const { headers, rows, sheets } = parsedResult;
    const mapping = job.columnMapping || parsedResult.autoMapping.mapping;

    const validationError = validateColumnMapping(headers, mapping);
    if (validationError) {
      job.headers = headers;
      job.availableSheets = sheets;
      job.columnMapping = mapping;
      job.status = 'failed';
      job.errorMessage = validationError;
      await job.save();
      return job;
    }

    job.headers = headers;
    job.availableSheets = sheets;
    job.columnMapping = mapping;
    job.status = 'validating';
    await job.save();

    const resumeIndex = Math.max(0, job.checkpoint?.lastProcessedRow || 0);
    const totalRows = rows.length;
    const stagedList = [];

    if (resumeIndex > 0) {
      const existingRows = await ImportRow.find({ jobId: job._id }).sort({ rowNumber: 1 }).lean();
      stagedList.push(...existingRows);
    } else {
      await ImportRow.deleteMany({ jobId: job._id });
    }

    for (let start = resumeIndex; start < totalRows; start += chunkSize) {
      const freshState = await ImportJob.findById(job._id).select('cancelRequested').lean();
      if (freshState?.cancelRequested) {
        job.status = 'cancelled';
        await job.save();
        return job;
      }

      const end = Math.min(totalRows, start + chunkSize);
      const batchDocs = [];
      for (let idx = start; idx < end; idx += 1) {
        const rowNumber = idx + 1;
        const staged = normalizeAndValidateImportRow(rows[idx], rowNumber, mapping, options.defaults);
        const doc = {
          jobId: job._id,
          uploadId: upload._id,
          ...staged,
          excluded: false,
          duplicateInfo: {
            isDuplicate: false,
            matchLevel: 'none',
            matchedQuestionId: null,
            matchedQuizId: null,
            matchedQuizTitle: null,
            duplicateOfRow: null,
          },
        };
        stagedList.push(doc);
        batchDocs.push(doc);
      }

      if (batchDocs.length > 0) {
        await ImportRow.bulkWrite(
          batchDocs.map((doc) => ({
            updateOne: {
              filter: { jobId: job._id, rowNumber: doc.rowNumber },
              update: { $set: doc },
              upsert: true,
            },
          })),
          { ordered: false }
        );
      }

      job.checkpoint = {
        lastProcessedRow: end,
        chunkSize,
        heartbeatAt: new Date(),
      };
      job.progress = computeJobProgress(stagedList, totalRows, end);
      await job.save();

      if (yieldBetweenChunks && end < totalRows) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    }

    const { contentFingerprint, duplicateSummary } = await applyThreeLevelDuplicateDetection({
      job,
      upload,
      stagedRows: stagedList,
      userId: job.userId,
    });

    if (stagedList.length > 0) {
      await ImportRow.bulkWrite(
        stagedList.map((doc) => ({
          updateOne: {
            filter: { jobId: job._id, rowNumber: doc.rowNumber },
            update: {
              $set: {
                errors: doc.errors,
                classification: doc.classification,
                duplicateInfo: doc.duplicateInfo,
                questionFingerprint: doc.questionFingerprint,
              },
            },
          },
        })),
        { ordered: false }
      );
    }

    job.contentFingerprint = contentFingerprint;
    job.duplicateSummary = duplicateSummary;
    job.progress = computeJobProgress(stagedList, totalRows, totalRows);
    job.checkpoint = {
      lastProcessedRow: totalRows,
      chunkSize,
      heartbeatAt: new Date(),
    };
    job.status = 'ready_for_review';
    job.errorMessage = '';
    await job.save();

    upload.parsingOptions = job.parsingOptions;
    upload.selectedSheet = job.parsingOptions?.sheetName || sheets[0] || '';
    upload.contentFingerprint = contentFingerprint;
    upload.duplicateSummary = duplicateSummary;
    upload.status = 'mapped';
    upload.parsedData = {
      headers,
      rowCount: totalRows,
      preview: rows.slice(0, 5),
    };
    await upload.save();

    return job;
  } catch (err) {
    logger.error(`ImportJob ${jobId} failed:`, err.message);
    job.status = 'failed';
    job.errorMessage = err.message;
    await job.save();
    return job;
  }
}

/**
 * Re-checks stalled queued/parsing/validating jobs on service boot (checkpoint recovery).
 */
export async function recoverStalledImportJobs({ staleMs = 60_000 } = {}) {
  try {
    const cutoff = new Date(Date.now() - staleMs);
    const stalled = await ImportJob.find({
      status: { $in: ['queued', 'parsing', 'validating'] },
      $or: [
        { 'checkpoint.heartbeatAt': { $lt: cutoff } },
        { 'checkpoint.heartbeatAt': null },
      ],
    }).limit(20);

    for (const job of stalled) {
      if ((job.attemptCount || 0) >= (job.maxAttempts || 3)) {
        job.status = 'failed';
        job.errorMessage = 'Import job exceeded maximum automatic recovery attempts after worker interruption.';
        await job.save();
      } else {
        setImmediate(() => {
          processImportJob(job._id).catch((e) => logger.warn('Recovery job failed:', e.message));
        });
      }
    }
    return stalled.length;
  } catch (err) {
    logger.warn('recoverStalledImportJobs skipped:', err.message);
    return 0;
  }
}

const escapeCsvCell = (value) => {
  const safe = sanitizeFormulaPrefix(String(value ?? ''));
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
};

/**
 * Builds a spreadsheet-formula-safe CSV error & warning report from staged ImportRows.
 */
export function generateImportErrorCsv(rows = []) {
  const columns = [
    'Row Number',
    'Classification',
    'Excluded',
    'Question',
    'Correct Answer',
    'Issues',
    'Duplicate Match',
  ];

  const lines = [columns.map(escapeCsvCell).join(',')];

  for (const row of rows) {
    const nq = row.normalizedQuestion || {};
    const issueSummary = (row.errors || [])
      .map((e) => `[${e.severity.toUpperCase()}:${e.code}] ${e.message}`)
      .join(' | ');
    const dupSummary = row.duplicateInfo?.isDuplicate
      ? row.duplicateInfo.matchLevel === 'within_file'
        ? `Duplicate of row #${row.duplicateInfo.duplicateOfRow}`
        : `Duplicate in ${row.duplicateInfo.matchedQuizTitle || row.duplicateInfo.matchLevel}`
      : 'None';

    lines.push(
      [
        row.rowNumber,
        row.classification,
        row.excluded ? 'Yes' : 'No',
        nq.questionText || '',
        nq.correctAnswer || '',
        issueSummary || 'None',
        dupSummary,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\r\n');
}

/**
 * Commits reviewed ImportRows into a private Quiz Draft via quiz-service /api/v1/quiz/imports/commit.
 */
export async function commitImportJobToQuizService({
  job,
  upload,
  stagedRows,
  body = {},
  forwardHeaders = {},
}) {
  const idempotencyKey = String(body.idempotencyKey || `import_${job._id}`).trim();

  if (job.commitResult && job.commitResult.commitKey === idempotencyKey && job.commitResult.quizId) {
    return {
      ...job.commitResult,
      idempotentReplay: true,
    };
  }

  const eligibleRows = stagedRows.filter(
    (row) => !row.excluded && row.classification !== 'error' && row.normalizedQuestion
  );
  const excludedCount = stagedRows.filter((row) => row.excluded).length;
  const skippedCount = stagedRows.length - eligibleRows.length;

  if (eligibleRows.length === 0) {
    const err = new Error('No valid unexcluded rows remain to import.');
    err.statusCode = 400;
    throw err;
  }

  const invalidUnexcludedCount = stagedRows.filter(
    (row) => !row.excluded && row.classification === 'error'
  ).length;
  if (invalidUnexcludedCount > 0 && !body.allowPartialImport) {
    const err = new Error(
      `${invalidUnexcludedCount} row(s) have validation errors. Fix, exclude them, or confirm partial import.`
    );
    err.statusCode = 400;
    err.details = { invalidCount: invalidUnexcludedCount, requiresPartialConfirmation: true };
    throw err;
  }

  // Group optional sections in encountered order
  const sectionMap = new Map();
  const questions = eligibleRows.map((row, idx) => {
    const nq = row.normalizedQuestion;
    let sectionId = null;
    if (nq.sectionName) {
      if (!sectionMap.has(nq.sectionName)) {
        const secId = `sec_imp_${sectionMap.size + 1}`;
        sectionMap.set(nq.sectionName, {
          id: secId,
          title: nq.sectionName,
          description: '',
          orderIndex: sectionMap.size,
        });
      }
      sectionId = sectionMap.get(nq.sectionName).id;
    }

    return {
      questionText: nq.questionText,
      questionType: nq.questionType === 'true_false' ? 'multiple_choice' : (nq.questionType || 'multiple_choice'),
      options: (nq.options || []).map((opt, optIdx) => ({
        label: opt.label || String.fromCharCode(65 + optIdx),
        text: opt.text,
        isCorrect: Boolean(opt.isCorrect),
      })),
      correctAnswer: nq.correctAnswer,
      explanation: nq.explanation || '',
      topic: nq.topic || '',
      difficulty: nq.difficulty || 'medium',
      marks: nq.marks || 1,
      negativeMarks: nq.negativeMarks || 0,
      sectionId,
      tags: Array.isArray(nq.tags) ? nq.tags : [],
      media: nq.media || undefined,
      questionNumber: idx + 1,
      orderIndex: idx,
    };
  });

  const sections = Array.from(sectionMap.values());
  const quizServiceUrl = (process.env.QUIZ_SERVICE_URL || 'http://127.0.0.1:5002').replace(/\/+$/, '');

  const payload = {
    idempotencyKey,
    targetDraftId: body.targetDraftId || undefined,
    expectedDraftVersion: body.expectedDraftVersion,
    title: body.title || (upload?.originalName ? upload.originalName.replace(/\.[^/.]+$/, '') : 'Imported Quiz'),
    description: body.description || '',
    category: body.category || 'General',
    difficulty: body.difficulty || 'medium',
    tags: Array.isArray(body.tags) ? body.tags : [],
    settings: body.settings || {},
    sections,
    questions,
    sourceFile: {
      name: upload?.originalName || job.sourceFile?.originalName || '',
      type: upload?.fileType || job.sourceFile?.type || '',
      size: upload?.fileSize || job.sourceFile?.size || 0,
      hash: upload?.fileHash || job.sourceFile?.hash || '',
    },
    fileHash: upload?.fileHash || job.sourceFile?.hash || '',
    skippedCount,
    excludedCount,
    metadata: {
      importJobId: String(job._id),
      uploadId: String(job.uploadId),
      contentFingerprint: job.contentFingerprint || null,
      duplicateSummary: job.duplicateSummary || null,
    },
  };

  job.status = 'committing';
  await job.save();

  const headers = {
    'Content-Type': 'application/json',
  };
  if (forwardHeaders.authorization) headers.authorization = forwardHeaders.authorization;
  if (forwardHeaders.cookie) headers.cookie = forwardHeaders.cookie;
  if (forwardHeaders['x-quiz-session-id']) {
    headers['x-quiz-session-id'] = forwardHeaders['x-quiz-session-id'];
  }

  const response = await fetch(`${quizServiceUrl}/api/v1/quiz/imports/commit`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const resultJson = await response.json().catch(() => ({}));
  if (!response.ok || !resultJson?.success) {
    job.status = 'ready_for_review';
    job.errorMessage = resultJson?.message || `Failed to commit draft (${response.status})`;
    await job.save();
    const err = new Error(job.errorMessage);
    err.statusCode = response.status || 502;
    err.details = resultJson;
    throw err;
  }

  const commitData = resultJson.data || {};
  const commitRecord = {
    commitKey: idempotencyKey,
    draftId: commitData.draftId || commitData.quizId,
    quizId: commitData.quizId || commitData.draftId,
    quiz: commitData.quiz || null,
    insertedCount: commitData.insertedCount ?? questions.length,
    skippedCount,
    excludedCount,
    version: commitData.version ?? commitData.quiz?.version ?? 1,
    committedAt: new Date().toISOString(),
    idempotentReplay: Boolean(commitData.idempotentReplay),
  };

  job.commitResult = commitRecord;
  job.status = 'completed';
  job.errorMessage = '';
  await job.save();

  if (upload) {
    upload.status = 'generated';
    if (!upload.quizId && commitRecord.quizId) {
      upload.quizId = commitRecord.quizId;
    }
    if (commitRecord.quizId) {
      upload.generatedQuizIds = Array.from(
        new Set([...(upload.generatedQuizIds || []).map(String), String(commitRecord.quizId)])
      );
    }
    await upload.save();
  }

  return commitRecord;
}

export default {
  canonicalizeText,
  computeQuestionFingerprint,
  computeContentFingerprint,
  normalizeParsingOptions,
  suggestImportColumnMapping,
  normalizeAndValidateImportRow,
  applyThreeLevelDuplicateDetection,
  computeJobProgress,
  parseUploadWithOptions,
  processImportJob,
  recoverStalledImportJobs,
  generateImportErrorCsv,
  commitImportJobToQuizService,
};
