/**
 * Excel parser using SheetJS (xlsx).
 * Parses .xlsx and .xls files into { headers, rows }.
 */

import XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import { cleanCellValue, isEmptyRow } from '../../utils/parserHelpers.js';
import { sanitizeFormulaPrefix } from '../security/formulaSanitizer.service.js';
import { logger } from '../../utils/logger.js';
import env from '../../config/env.js';

/**
 * Parse an Excel file.
 * @param {string} filePath - Absolute path to the Excel file
 * @param {Object} options - Parsing options
 * @returns {{ headers: string[], rows: Object[], sheetNames: string[], allSheets: Object[], metadata: Object }}
 */
export const parseExcel = (filePath, options = {}) => {
  const {
    sheetName = '',
    sheetIndex = 0,
    hasHeader = true,
    maxRows = env.MAX_IMPORT_ROWS,
    maxSheets = Infinity,
  } = options;

  try {
    const workbook = XLSX.read(readFileSync(filePath), {
      type: 'buffer',
      cellText: true,
      cellDates: true,
      sheetRows: maxRows + 1,
    });
    const sheetNames = workbook.SheetNames || [];

    // Extract all sheets
    const sheetsData = [];
    for (const sheet of sheetNames.slice(0, maxSheets)) {
      const s = workbook.Sheets[sheet];
      if (!s) continue;

      if (hasHeader === false) {
        const aoa = XLSX.utils.sheet_to_json(s, { header: 1, defval: '', raw: false });
        const nonEmptyArrays = aoa.filter(
          (arr) => Array.isArray(arr) && arr.some((c) => String(c ?? '').trim() !== '')
        );
        if (nonEmptyArrays.length > 0) {
          const maxCols = nonEmptyArrays.reduce((acc, r) => Math.max(acc, r.length), 0);
          const headers = Array.from({ length: maxCols }, (_, idx) => `Column ${idx + 1}`);
          const rows = nonEmptyArrays
            .slice(0, maxRows)
            .map((arr) => {
              const cleaned = {};
              headers.forEach((h, idx) => {
                cleaned[h] = cleanCellValue(arr[idx] ?? '');
              });
              return cleaned;
            })
            .filter((row) => !isEmptyRow(row));
          sheetsData.push({ sheetName: sheet, headers, rows });
        }
      } else {
        const rawData = XLSX.utils.sheet_to_json(s, { defval: '', raw: false });
        if (rawData.length > 0) {
          const rawHeaders = Object.keys(rawData[0]);
          // Sanitize column headers against formula injection
          const headers = rawHeaders.map((h) => sanitizeFormulaPrefix(h));
          const rows = rawData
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

          sheetsData.push({ sheetName: sheet, headers, rows });
        }
      }
    }

    if (sheetsData.length === 0) {
      return {
        headers: [],
        rows: [],
        sheetNames,
        allSheets: [],
        metadata: {
          format: 'spreadsheet',
          sheetNames,
          sheetCount: sheetNames.length,
          selectedSheet: '',
          hasHeader: hasHeader !== false,
          totalRows: 0,
          totalCols: 0,
          rowCount: 0,
          columnCount: 0,
          headers: [],
          sheets: [],
        },
      };
    }

    // Select requested sheet by name first, then sheetIndex, else first non-empty sheet
    const byName = sheetName ? sheetsData.find((s) => s.sheetName === sheetName) : null;
    const boundedIdx = Number.isInteger(Number(sheetIndex))
      ? Math.max(0, Math.min(sheetsData.length - 1, Number(sheetIndex)))
      : 0;
    const activeSheet = byName || sheetsData[boundedIdx] || sheetsData[0];
    const totalRows = activeSheet.rows.length;
    const totalCols = activeSheet.headers.length;

    const metadata = {
      format: 'spreadsheet',
      sheetNames,
      sheetCount: sheetNames.length,
      selectedSheet: activeSheet.sheetName,
      hasHeader: hasHeader !== false,
      totalRows,
      totalCols,
      rowCount: totalRows,
      columnCount: totalCols,
      headers: activeSheet.headers,
      sheets: sheetsData.map((s) => ({
        name: s.sheetName,
        rowCount: s.rows.length,
        columnCount: s.headers.length,
        headers: s.headers,
      })),
    };

    logger.debug(`Excel parsed: ${sheetsData.length} valid sheets (active=${activeSheet.sheetName})`);

    return {
      headers: activeSheet.headers,
      rows: activeSheet.rows,
      sheetNames,
      allSheets: sheetsData,
      metadata,
    };
  } catch (error) {
    logger.error('Excel parsing error:', error.message);
    throw new Error(`Failed to parse Excel file: ${error.message}`, { cause: error });
  }
};

export default { parseExcel };
