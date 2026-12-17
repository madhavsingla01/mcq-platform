/**
 * Plain-text Q&A document parser (.txt) and shared structured Q&A block extractor
 * reused by DOCX and searchable PDF strategies.
 */

import { readFileSync } from 'node:fs';
import Papa from 'papaparse';
import env from '../../config/env.js';
import { cleanCellValue, isEmptyRow } from '../../utils/parserHelpers.js';
import { sanitizeFormulaPrefix } from '../security/formulaSanitizer.service.js';

export function decodeTextWithEncoding(buffer, encoding = 'utf-8') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return '';

  const normalizedEncoding = String(encoding || 'utf-8').toLowerCase();
  if (
    normalizedEncoding === 'utf-16le' ||
    normalizedEncoding === 'utf16le' ||
    (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe)
  ) {
    const start = buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe ? 2 : 0;
    return buffer.subarray(start).toString('utf16le').replace(/^\uFEFF/, '');
  }

  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString('utf8');
  }

  if (normalizedEncoding === 'latin1' || normalizedEncoding === 'iso-8859-1') {
    return buffer.toString('latin1');
  }

  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

const OPTION_LINE_RE = /^(\*)?\s*(?:\(([A-Za-z0-9]{1,2})\)|([A-Za-z0-9]{1,2})[.):])\s+(.+)$/;
const QUESTION_START_RE = /^(?:Q(?:uestion)?\s*\d+|\d+)[.):]\s*(.+)$/i;
const META_FIELD_RE = /^(Answer|Ans|Correct(?:\s+Answer)?|Explanation|Rationale|Topic|Subject|Category|Difficulty|Level|Marks|Points|Negative\s*Marks|Type|Question\s*Type|Section|Tags)\s*[:=-]\s*(.+)$/i;

/**
 * Extracts structured question objects from numbered/labeled plain text.
 * Supports multi-line question blocks, A)/A./*A) options, Answer:, Explanation:,
 * Topic:, Difficulty:, Marks:, Type:, and Section: directives.
 */
export function parseStructuredTextQuestions(rawText, options = {}) {
  const { maxRows = env.MAX_IMPORT_ROWS } = options;
  const normalized = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n').map((l) => l.trim());

  const parsedQuestions = [];
  let current = null;

  const flushCurrent = () => {
    if (!current || !current.question) return;
    if (current.options.length === 0 && !current.answer && current.questionType !== 'short_answer') {
      return;
    }
    const answerText = current.answer || current.markedCorrect.join('; ');
    const record = {
      Question: sanitizeFormulaPrefix(current.question),
      'Option A': sanitizeFormulaPrefix(current.options[0] || ''),
      'Option B': sanitizeFormulaPrefix(current.options[1] || ''),
      'Option C': sanitizeFormulaPrefix(current.options[2] || ''),
      'Option D': sanitizeFormulaPrefix(current.options[3] || ''),
      ...(current.options[4] ? { 'Option E': sanitizeFormulaPrefix(current.options[4]) } : {}),
      ...(current.options[5] ? { 'Option F': sanitizeFormulaPrefix(current.options[5]) } : {}),
      'Correct Answer': sanitizeFormulaPrefix(answerText),
      Explanation: sanitizeFormulaPrefix(current.explanation || ''),
      Topic: sanitizeFormulaPrefix(current.topic || ''),
      Difficulty: sanitizeFormulaPrefix(current.difficulty || ''),
      'Question Type': sanitizeFormulaPrefix(current.questionType || ''),
      Marks: sanitizeFormulaPrefix(current.marks || ''),
      Section: sanitizeFormulaPrefix(current.section || ''),
      Tags: sanitizeFormulaPrefix(current.tags || ''),
    };
    parsedQuestions.push(record);
    current = null;
  };

  for (const line of lines) {
    if (parsedQuestions.length >= maxRows) break;

    if (!line) {
      if (current && current.options.length > 0 && (current.answer || current.markedCorrect.length > 0)) {
        flushCurrent();
      }
      continue;
    }

    const qMatch = line.match(QUESTION_START_RE);
    if (qMatch && (!current || current.options.length > 0 || current.answer)) {
      flushCurrent();
      current = {
        question: qMatch[1].trim(),
        options: [],
        markedCorrect: [],
        answer: '',
        explanation: '',
        topic: '',
        difficulty: '',
        questionType: '',
        marks: '',
        section: '',
        tags: '',
      };
      continue;
    }

    const metaMatch = line.match(META_FIELD_RE);
    if (metaMatch && current) {
      const key = metaMatch[1].toLowerCase().replace(/\s+/g, '_');
      const val = metaMatch[2].trim();
      if (key === 'answer' || key === 'ans' || key === 'correct' || key === 'correct_answer') {
        current.answer = val;
      } else if (key === 'explanation' || key === 'rationale') {
        current.explanation = val;
      } else if (key === 'topic' || key === 'subject' || key === 'category') {
        current.topic = val;
      } else if (key === 'difficulty' || key === 'level') {
        current.difficulty = val.toLowerCase();
      } else if (key === 'marks' || key === 'points') {
        current.marks = val;
      } else if (key === 'type' || key === 'question_type') {
        current.questionType = val.toLowerCase();
      } else if (key === 'section') {
        current.section = val;
      } else if (key === 'tags') {
        current.tags = val;
      }
      continue;
    }

    const optMatch = line.match(OPTION_LINE_RE);
    if (optMatch && current) {
      const isMarked = Boolean(optMatch[1]);
      const optLabel = (optMatch[2] || optMatch[3] || '').toUpperCase();
      let optText = optMatch[4].trim();
      const inlineCorrect = /\(\s*(?:correct|\*)\s*\)$/i.test(optText) || /\s+\*$|^\[x\]\s*/i.test(optText);
      if (inlineCorrect) {
        optText = optText.replace(/\(\s*(?:correct|\*)\s*\)$/i, '').replace(/\s+\*$/, '').replace(/^\[x\]\s*/i, '').trim();
      }
      current.options.push(optText);
      if (isMarked || inlineCorrect) {
        current.markedCorrect.push(optLabel || String.fromCharCode(64 + current.options.length));
      }
      continue;
    }

    // Continuation of prompt text if options haven't started yet
    if (current && current.options.length === 0 && !current.answer) {
      current.question = `${current.question} ${line}`.trim();
    } else if (!current && /\?$/.test(line)) {
      current = {
        question: line,
        options: [],
        markedCorrect: [],
        answer: '',
        explanation: '',
        topic: '',
        difficulty: '',
        questionType: '',
        marks: '',
        section: '',
        tags: '',
      };
    }
  }

  flushCurrent();
  return parsedQuestions;
}

const buildHeadersFromRows = (rows) => {
  const seen = new Set();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      seen.add(key);
    }
  }
  return Array.from(seen);
};

/**
 * Parse a .txt file supporting either structured Q&A blocks or delimited plain text.
 */
export const parseTextDocument = (filePath, options = {}) => {
  const {
    encoding = 'utf-8',
    delimiter = 'auto',
    hasHeader = true,
    maxRows = env.MAX_IMPORT_ROWS,
  } = options;

  const buffer = readFileSync(filePath);
  const content = decodeTextWithEncoding(buffer, encoding);

  // First try structured Q&A block format (1. ... A) ... Answer: ...)
  const structuredRows = parseStructuredTextQuestions(content, { maxRows });
  if (structuredRows.length > 0) {
    const headers = buildHeadersFromRows(structuredRows);
    return {
      headers,
      rows: structuredRows,
      sheetNames: ['Document'],
      metadata: {
        format: 'txt',
        mode: 'structured_qa',
        encoding,
        hasHeader: true,
        sheetNames: ['Document'],
        sheetCount: 1,
        totalRows: structuredRows.length,
        totalCols: headers.length,
        rowCount: structuredRows.length,
        columnCount: headers.length,
        headers,
      },
    };
  }

  // Fallback: check delimited tabular text (tab, pipe, semicolon, comma)
  const resolvedDelimiter =
    delimiter === 'tab' ? '\t' : delimiter === 'auto' ? '' : delimiter;
  const parsed = Papa.parse(content, {
    delimiter: resolvedDelimiter,
    header: hasHeader,
    skipEmptyLines: true,
    dynamicTyping: false,
    transformHeader: hasHeader ? (h) => sanitizeFormulaPrefix(h.trim()) : undefined,
  });

  if (hasHeader && Array.isArray(parsed.data) && parsed.meta?.fields?.length >= 2) {
    const headers = (parsed.meta.fields || []).map((h) => sanitizeFormulaPrefix(String(h || '').trim())).filter(Boolean);
    const rows = parsed.data
      .slice(0, maxRows)
      .map((row) => {
        const cleaned = {};
        headers.forEach((h) => {
          cleaned[h] = cleanCellValue(row[h]);
        });
        return cleaned;
      })
      .filter((row) => !isEmptyRow(row));

    return {
      headers,
      rows,
      sheetNames: ['Sheet1'],
      metadata: {
        format: 'txt',
        mode: 'delimited',
        delimiter: parsed.meta?.delimiter || resolvedDelimiter || '\t',
        encoding,
        hasHeader,
        sheetNames: ['Sheet1'],
        sheetCount: 1,
        totalRows: rows.length,
        totalCols: headers.length,
        rowCount: rows.length,
        columnCount: headers.length,
        headers,
      },
    };
  }

  if (!hasHeader && Array.isArray(parsed.data) && parsed.data.length > 0 && Array.isArray(parsed.data[0]) && parsed.data[0].length >= 2) {
    const maxCols = parsed.data.reduce((acc, row) => Math.max(acc, Array.isArray(row) ? row.length : 0), 0);
    const headers = Array.from({ length: maxCols }, (_, idx) => `Column ${idx + 1}`);
    const rows = parsed.data
      .slice(0, maxRows)
      .map((arr) => {
        const cleaned = {};
        headers.forEach((h, idx) => {
          cleaned[h] = cleanCellValue(arr[idx]);
        });
        return cleaned;
      })
      .filter((row) => !isEmptyRow(row));

    return {
      headers,
      rows,
      sheetNames: ['Sheet1'],
      metadata: {
        format: 'txt',
        mode: 'delimited_no_header',
        delimiter: parsed.meta?.delimiter || resolvedDelimiter || '\t',
        encoding,
        hasHeader: false,
        sheetNames: ['Sheet1'],
        sheetCount: 1,
        totalRows: rows.length,
        totalCols: headers.length,
        rowCount: rows.length,
        columnCount: headers.length,
        headers,
      },
    };
  }

  return {
    headers: [],
    rows: [],
    sheetNames: ['Document'],
    metadata: {
      format: 'txt',
      mode: 'unstructured',
      encoding,
      hasHeader,
      sheetNames: ['Document'],
      sheetCount: 1,
      totalRows: 0,
      totalCols: 0,
      rowCount: 0,
      columnCount: 0,
      headers: [],
    },
  };
};

export default {
  decodeTextWithEncoding,
  parseStructuredTextQuestions,
  parseTextDocument,
};
