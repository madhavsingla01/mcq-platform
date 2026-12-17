import { BaseParserStrategy } from './BaseParserStrategy.js';
import { parseCsv } from '../csvParser.js';

/**
 * CsvParserStrategy: handles delimited files (.csv, .tsv).
 */
export class CsvParserStrategy extends BaseParserStrategy {
  supports(fileType) {
    const norm = String(fileType || '').toLowerCase();
    return (
      norm === 'csv' ||
      norm === 'tsv' ||
      norm === 'text/csv' ||
      norm === 'text/tab-separated-values' ||
      norm === 'text/tsv' ||
      norm.includes('csv') ||
      norm.includes('tab-separated')
    );
  }

  async parse(filePath, options = {}) {
    const resolvedOptions =
      !options.delimiter && options.fileType === 'tsv'
        ? { ...options, delimiter: '\t' }
        : options;
    return parseCsv(filePath, resolvedOptions);
  }
}
