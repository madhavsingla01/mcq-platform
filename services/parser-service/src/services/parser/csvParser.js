/**
 * CSV parser using PapaParse.
 * Parses .csv files into { headers, rows }.
 */

import Papa from 'papaparse';
import fs from 'fs';
import { cleanCellValue, isEmptyRow } from '../../utils/parserHelpers.js';
import { sanitizeFormulaPrefix } from '../security/formulaSanitizer.service.js';
import { decodeTextWithEncoding } from './textParser.js';
import { logger } from '../../utils/logger.js';
import env from '../../config/env.js';

/**
 * Parse a CSV or TSV file with configurable delimiter, encoding, and header mode.
 * @param {string} filePath - Absolute path to the CSV/TSV file
 * @param {Object} options - Parsing options
 * @returns {{ headers: string[], rows: Object[], sheetNames: string[], metadata: Object }}
 */
export const parseCsv = (filePath, options = {}) => {
  const {
    maxRows = env.MAX_IMPORT_ROWS,
    delimiter = 'auto',
    encoding = 'utf-8',
    hasHeader = true,
  } = options;

  try {
    const buffer = fs.readFileSync(filePath);
    const fileContent = decodeTextWithEncoding(buffer, encoding);
    const resolvedDelimiter =
      delimiter === 'tab'
        ? '\t'
        : delimiter && delimiter !== 'auto'
          ? delimiter
          : '';

    const result = Papa.parse(fileContent, {
      delimiter: resolvedDelimiter,
      header: hasHeader !== false,
      skipEmptyLines: true,
      dynamicTyping: false,
      transformHeader: hasHeader !== false ? (header) => header.trim() : undefined,
    });

    if (result.errors && result.errors.length > 0) {
      const criticalErrors = result.errors.filter((e) => e.type === 'FieldMismatch');
      if (criticalErrors.length > 0) {
        logger.warn('CSV parsing warnings:', criticalErrors.length, 'field mismatch errors');
      }
    }

    let headers = [];
    let rows = [];

    if (hasHeader !== false) {
      const rawHeaders = result.meta.fields || [];
      // Sanitize headers against formula injection triggers while preserving numeric names
      headers = rawHeaders.map((h) => sanitizeFormulaPrefix(h));

      // Clean and filter rows
      rows = (result.data || [])
        .slice(0, maxRows)
        .map((row) => {
          const cleaned = {};
          rawHeaders.forEach((rawHeader, idx) => {
            const sanitizedHeader = headers[idx];
            cleaned[sanitizedHeader] = cleanCellValue(row[rawHeader]);
          });
          return cleaned;
        })
        .filter((row) => !isEmptyRow(row));
    } else {
      const rawArrays = (result.data || []).filter(
        (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== '')
      );
      const maxCols = rawArrays.reduce((acc, arr) => Math.max(acc, arr.length), 0);
      headers = Array.from({ length: maxCols }, (_, idx) => `Column ${idx + 1}`);
      rows = rawArrays
        .slice(0, maxRows)
        .map((arr) => {
          const cleaned = {};
          headers.forEach((h, idx) => {
            cleaned[h] = cleanCellValue(arr[idx] ?? '');
          });
          return cleaned;
        })
        .filter((row) => !isEmptyRow(row));
    }

    const totalRows = rows.length;
    const totalCols = headers.length;
    const detectedDelimiter = result.meta?.delimiter || resolvedDelimiter || ',';

    const metadata = {
      format: detectedDelimiter === '\t' ? 'tsv' : 'csv',
      delimiter: detectedDelimiter,
      encoding,
      hasHeader: hasHeader !== false,
      sheetNames: ['Sheet1'],
      sheetCount: 1,
      totalRows,
      totalCols,
      rowCount: totalRows,
      columnCount: totalCols,
      headers,
    };

    logger.debug(`CSV parsed: ${headers.length} columns, ${rows.length} rows`);

    return { headers, rows, sheetNames: ['Sheet1'], metadata };
  } catch (error) {
    logger.error('CSV parsing error:', error.message);
    throw new Error(`Failed to parse CSV file: ${error.message}`, { cause: error });
  }
};

export default { parseCsv };
