import type { UploadFields } from '../../models/Upload.model.js';
import { AppError } from '../../middleware/error.middleware.js';
import { isRecord } from '../../utils/requestValues.js';
import { extractOptions } from './optionExtractor.js';
import { normalizeAnswer } from './answerDetector.js';
import { ParserRegistry } from './strategies/ParserRegistry.js';
import { normalizeDifficulty } from '../quiz/authoringInput.js';

function readMappedCell(row: Record<string, unknown>, column: unknown) {
  return typeof column === 'string' ? row[column] : undefined;
}

interface ImportedOption {
  label: string;
  text: string;
}

function isImportedOption(value: unknown): value is ImportedOption {
  return isRecord(value) && typeof value.label === 'string' && typeof value.text === 'string';
}

export async function readMappedQuestions(upload: Pick<UploadFields, 'columnMapping' | 'fileType' | 'filePath'>) {
  const columnMapping: Record<string, unknown> = isRecord(upload.columnMapping) ? upload.columnMapping : {};
  const parsed: unknown = await ParserRegistry.parse(upload.fileType, upload.filePath);
  if (!isRecord(parsed) || !Array.isArray(parsed.rows)) throw new AppError('Could not read mapped questions', 400);
  const rows: readonly unknown[] = parsed.rows;
  const questions = [];
  let skipped = 0;

  for (const row of rows) {
    const questionText = isRecord(row) ? readMappedCell(row, columnMapping.question) : undefined;
    if (!isRecord(row) || !questionText || !String(questionText).trim()) {
      skipped += 1;
      continue;
    }

    const optionCols = Array.isArray(columnMapping.options)
      ? columnMapping.options.filter((c): c is string => typeof c === 'string')
      : [];
    const options: unknown = extractOptions(row, optionCols);

    if (!Array.isArray(options) || options.length < 2 || !options.every(isImportedOption)) {
      skipped += 1;
      continue;
    }

    const correctAnswer: unknown = columnMapping.answer
      ? normalizeAnswer(readMappedCell(row, columnMapping.answer), options)
      : '';

    if (typeof correctAnswer !== 'string' || !correctAnswer || !options.some((option) => option.label === correctAnswer)) {
      skipped += 1;
      continue;
    }

    let explanation = '';

    if (columnMapping.explanation) {
      explanation = String(readMappedCell(row, columnMapping.explanation) || '').trim();
    }

    questions.push({
      questionNumber: questions.length + 1,
      questionText: String(questionText).trim(),
      options: options.map((option) => ({
        ...option,
        isCorrect: option.label === correctAnswer,
      })),
      correctAnswer,
      explanation,
      difficulty: normalizeDifficulty(readMappedCell(row, columnMapping.difficulty)),
      category: String(readMappedCell(row, columnMapping.category) || 'General').trim() || 'General',
      marks: Math.max(Number(readMappedCell(row, columnMapping.marks) ?? 1) || 1, 0),
      negativeMarks: Math.max(Number(readMappedCell(row, columnMapping.negativeMarks) ?? 0) || 0, 0),
      orderIndex: questions.length,
      metadata: columnMapping.serial ? { serial: readMappedCell(row, columnMapping.serial) } : {},
    });
  }

  return { questions, skipped };
}
