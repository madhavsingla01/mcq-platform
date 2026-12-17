import { BaseParserStrategy } from './BaseParserStrategy.js';
import { parseTextDocument } from '../textParser.js';

/**
 * TextParserStrategy: handles .txt Q&A and delimited plain-text documents.
 */
export class TextParserStrategy extends BaseParserStrategy {
  supports(fileType) {
    const norm = String(fileType || '').toLowerCase();
    return norm === 'txt' || norm === 'text/plain';
  }

  async parse(filePath, options = {}) {
    return parseTextDocument(filePath, options);
  }
}

export default TextParserStrategy;
