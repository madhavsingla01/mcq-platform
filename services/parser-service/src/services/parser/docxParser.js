/**
 * Pure-Node Safe DOCX Parser (.docx OOXML package)
 * Reuses ZIP decompression bomb / Zip Slip bounds and strips XXE DOCTYPE/ENTITY declarations.
 */

import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import env from '../../config/env.js';
import { inspectZipHeaders } from '../security/decompressionGuard.service.js';
import { cleanCellValue, isEmptyRow } from '../../utils/parserHelpers.js';
import { sanitizeFormulaPrefix } from '../security/formulaSanitizer.service.js';
import { parseStructuredTextQuestions } from './textParser.js';

const MAX_XML_BYTES = 50 * 1024 * 1024;

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractXmlTextRuns(xmlFragment) {
  const withBreaks = String(xmlFragment || '')
    .replace(/<w:tab[^>]*\/>/gi, '\t')
    .replace(/<w:(?:br|cr)[^>]*\/>/gi, '\n');

  const parts = [];
  const textRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:delText\b[^>]*>([\s\S]*?)<\/w:delText>/gi;
  let match;
  while ((match = textRe.exec(withBreaks)) !== null) {
    parts.push(decodeXmlEntities(match[1] ?? match[2] ?? ''));
  }
  return parts.join('').replace(/\u00a0/g, ' ').trim();
}

/**
 * Safely extracts an uncompressed or deflate-compressed entry from a validated ZIP buffer
 * using local file header offsets derived from Central Directory or local scan.
 */
function extractZipEntryUtf8(buffer, targetEntryName) {
  const normalizedTarget = targetEntryName.toLowerCase();

  const tryReadAtLocalHeader = (localOffset) => {
    if (localOffset < 0 || localOffset + 30 > buffer.length) return null;
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) return null;

    const method = buffer.readUInt16LE(localOffset + 8);
    const compSizeFromLocal = buffer.readUInt32LE(localOffset + 18);
    const fileNameLen = buffer.readUInt16LE(localOffset + 26);
    const extraLen = buffer.readUInt16LE(localOffset + 28);
    const nameEnd = localOffset + 30 + fileNameLen;
    if (nameEnd > buffer.length) return null;

    const entryName = buffer.toString('utf8', localOffset + 30, nameEnd).toLowerCase();
    if (entryName !== normalizedTarget) return null;

    const dataStart = localOffset + 30 + fileNameLen + extraLen;
    return { method, dataStart, compSizeFromLocal };
  };

  // Search EOCD -> Central Directory first for reliable compressedSize & localHeaderOffset
  const maxBacktrack = Math.min(buffer.length, 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - maxBacktrack); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  let matchInfo = null;
  if (eocdOffset !== -1) {
    const cdSize = buffer.readUInt32LE(eocdOffset + 12);
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
    const cdEnd = Math.min(cdOffset + cdSize, buffer.length);
    let curr = cdOffset;
    while (curr < cdEnd - 46) {
      if (buffer.readUInt32LE(curr) !== 0x02014b50) break;
      const compSize = buffer.readUInt32LE(curr + 20);
      const uncompSize = buffer.readUInt32LE(curr + 24);
      const fileNameLen = buffer.readUInt16LE(curr + 28);
      const extraLen = buffer.readUInt16LE(curr + 30);
      const commentLen = buffer.readUInt16LE(curr + 32);
      const localHeaderOffset = buffer.readUInt32LE(curr + 42);
      if (curr + 46 + fileNameLen <= buffer.length) {
        const name = buffer.toString('utf8', curr + 46, curr + 46 + fileNameLen).toLowerCase();
        if (name === normalizedTarget) {
          if (uncompSize > MAX_XML_BYTES) {
            throw new Error('DOCX XML payload exceeds maximum safe size');
          }
          const local = tryReadAtLocalHeader(localHeaderOffset);
          if (local) {
            matchInfo = {
              method: local.method,
              dataStart: local.dataStart,
              compSize: compSize || local.compSizeFromLocal,
            };
          }
          break;
        }
      }
      curr += 46 + fileNameLen + extraLen + commentLen;
    }
  }

  // Fallback linear scan of local headers if no Central Directory match
  if (!matchInfo) {
    let offset = 0;
    while (offset < buffer.length - 30) {
      if (buffer.readUInt32LE(offset) === 0x04034b50) {
        const local = tryReadAtLocalHeader(offset);
        if (local) {
          matchInfo = {
            method: local.method,
            dataStart: local.dataStart,
            compSize: local.compSizeFromLocal,
          };
          break;
        }
        const compSize = buffer.readUInt32LE(offset + 18);
        const fnLen = buffer.readUInt16LE(offset + 26);
        const exLen = buffer.readUInt16LE(offset + 28);
        offset += 30 + fnLen + exLen + compSize;
      } else {
        offset++;
      }
    }
  }

  if (!matchInfo) return null;
  const dataEnd = Math.min(buffer.length, matchInfo.dataStart + matchInfo.compSize);
  const compressedSlice = buffer.subarray(matchInfo.dataStart, dataEnd);

  if (matchInfo.method === 0) {
    if (compressedSlice.length > MAX_XML_BYTES) {
      throw new Error('DOCX XML payload exceeds maximum safe size');
    }
    return compressedSlice.toString('utf8');
  }

  if (matchInfo.method === 8) {
    const inflated = inflateRawSync(compressedSlice, { maxOutputLength: MAX_XML_BYTES });
    return inflated.toString('utf8');
  }

  throw new Error(`Unsupported DOCX compression method: ${matchInfo.method}`);
}

export const parseDocxDocument = (filePath, options = {}) => {
  const { hasHeader = true, maxRows = env.MAX_IMPORT_ROWS } = options;
  const buffer = readFileSync(filePath);

  const zipGuard = inspectZipHeaders(buffer);
  if (!zipGuard.ok) {
    throw new Error(zipGuard.error || 'Invalid DOCX archive structure');
  }

  const documentXml = extractZipEntryUtf8(buffer, 'word/document.xml');
  if (!documentXml) {
    throw new Error('DOCX document is missing word/document.xml content');
  }

  // Strict XXE defense: reject XML external entity or DOCTYPE declarations
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(documentXml)) {
    throw new Error('Security Error: XML DOCTYPE/ENTITY declarations are forbidden in DOCX');
  }

  // 1. Try table extraction (<w:tbl>) first when structured tabular cells exist
  const tblMatch = documentXml.match(/<w:tbl\b[\s\S]*?<\/w:tbl>/i);
  if (tblMatch) {
    const tableXml = tblMatch[0];
    const tableRows = [];
    const trRe = /<w:tr\b[\s\S]*?<\/w:tr>/gi;
    let trMatch;
    while ((trMatch = trRe.exec(tableXml)) !== null) {
      const cells = [];
      const tcRe = /<w:tc\b[\s\S]*?<\/w:tc>/gi;
      let tcMatch;
      while ((tcMatch = tcRe.exec(trMatch[0])) !== null) {
        const cellParagraphs = [];
        const pRe = /<w:p\b[\s\S]*?<\/w:p>/gi;
        let pMatch;
        while ((pMatch = pRe.exec(tcMatch[0])) !== null) {
          const text = extractXmlTextRuns(pMatch[0]);
          if (text) cellParagraphs.push(text);
        }
        cells.push(cellParagraphs.join(' '));
      }
      if (cells.length >= 2 && cells.some(Boolean)) {
        tableRows.push(cells);
      }
    }

    if (tableRows.length >= (hasHeader ? 2 : 1)) {
      const maxCols = tableRows.reduce((acc, r) => Math.max(acc, r.length), 0);
      const headerSource = hasHeader
        ? tableRows[0]
        : Array.from({ length: maxCols }, (_, i) => `Column ${i + 1}`);
      const headers = headerSource.map((h, idx) => sanitizeFormulaPrefix(h || `Column ${idx + 1}`));
      const dataRows = hasHeader ? tableRows.slice(1) : tableRows;
      const rows = dataRows
        .slice(0, maxRows)
        .map((cells) => {
          const record = {};
          headers.forEach((header, idx) => {
            record[header] = cleanCellValue(cells[idx] || '');
          });
          return record;
        })
        .filter((row) => !isEmptyRow(row));

      if (rows.length > 0) {
        return {
          headers,
          rows,
          sheetNames: ['Document Table'],
          metadata: {
            format: 'docx',
            mode: 'docx_table',
            hasHeader,
            sheetNames: ['Document Table'],
            sheetCount: 1,
            totalRows: rows.length,
            totalCols: headers.length,
            rowCount: rows.length,
            columnCount: headers.length,
            headers,
          },
        };
      }
    }
  }

  // 2. Fallback: extract paragraphs (<w:p>) as plain text and parse structured Q&A blocks
  const paragraphs = [];
  const pRe = /<w:p\b[\s\S]*?<\/w:p>/gi;
  let pMatch;
  while ((pMatch = pRe.exec(documentXml)) !== null) {
    const text = extractXmlTextRuns(pMatch[0]);
    if (text) {
      paragraphs.push(text);
    }
  }

  const joinedText = paragraphs.join('\n');
  const structuredRows = parseStructuredTextQuestions(joinedText, { maxRows });
  if (structuredRows.length > 0) {
    const headerSet = new Set();
    structuredRows.forEach((r) => Object.keys(r).forEach((k) => headerSet.add(k)));
    const headers = Array.from(headerSet);
    return {
      headers,
      rows: structuredRows,
      sheetNames: ['Document'],
      metadata: {
        format: 'docx',
        mode: 'docx_structured_qa',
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

  const fallbackRows = paragraphs.slice(0, maxRows).map((text, idx) => ({
    Paragraph: String(idx + 1),
    Content: sanitizeFormulaPrefix(text),
  }));

  return {
    headers: fallbackRows.length > 0 ? ['Paragraph', 'Content'] : [],
    rows: fallbackRows,
    sheetNames: ['Document'],
    metadata: {
      format: 'docx',
      mode: 'docx_paragraphs',
      hasHeader: true,
      sheetNames: ['Document'],
      sheetCount: 1,
      totalRows: fallbackRows.length,
      totalCols: fallbackRows.length > 0 ? 2 : 0,
      rowCount: fallbackRows.length,
      columnCount: fallbackRows.length > 0 ? 2 : 0,
      headers: fallbackRows.length > 0 ? ['Paragraph', 'Content'] : [],
    },
  };
};

export default { parseDocxDocument };
