import { BaseParserStrategy } from './BaseParserStrategy.js';
import { parseDocxDocument } from '../docxParser.js';

/**
 * DocxParserStrategy: handles .docx OOXML word processing documents securely.
 */
export class DocxParserStrategy extends BaseParserStrategy {
  supports(fileType) {
    const norm = String(fileType || '').toLowerCase();
    return (
      norm === 'docx' ||
      norm === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  }

  async parse(filePath, options = {}) {
    return parseDocxDocument(filePath, options);
  }
}

export default DocxParserStrategy;
