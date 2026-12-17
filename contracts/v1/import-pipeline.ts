import { z } from 'zod';
import { ObjectId, QuizVisibility } from './domain.js';
import { successResponse } from './http.js';

export const ImportFileFormat = z.enum([
  'csv',
  'tsv',
  'xlsx',
  'xls',
  'json',
  'txt',
  'pdf',
  'docx',
  'zip',
  'bundle',
]);
export type ImportFileFormat = z.infer<typeof ImportFileFormat>;

export const ImportJobStatus = z.enum([
  'uploaded',
  'queued',
  'processing',
  'awaiting_review',
  'committing',
  'completed',
  'failed',
  'cancelled',
]);
export type ImportJobStatus = z.infer<typeof ImportJobStatus>;

export const ImportRowClassification = z.enum([
  'valid',
  'invalid',
  'duplicate_candidate',
  'excluded',
]);
export type ImportRowClassification = z.infer<typeof ImportRowClassification>;

export const ParsingOptionsContract = z.object({
  delimiter: z.enum(['auto', ',', '\t', ';', '|']).default('auto'),
  encoding: z.enum(['utf-8', 'latin1', 'utf-16le']).default('utf-8'),
  hasHeader: z.boolean().default(true),
  sheetName: z.string().trim().max(120).optional(),
  sheetIndex: z.number().int().nonnegative().max(100).optional(),
});
export type ParsingOptionsContract = z.infer<typeof ParsingOptionsContract>;

export const ImportColumnMappingContract = z.object({
  question: z.string().trim().min(1),
  options: z.array(z.string().trim().min(1)).default([]),
  answer: z.string().trim().min(1),
  explanation: z.string().trim().nullish(),
  serial: z.string().trim().nullish(),
  media: z.string().trim().nullish(),
  topic: z.string().trim().nullish(),
  difficulty: z.string().trim().nullish(),
  marks: z.string().trim().nullish(),
  negativeMarks: z.string().trim().nullish(),
  questionType: z.string().trim().nullish(),
  section: z.string().trim().nullish(),
});
export type ImportColumnMappingContract = z.infer<typeof ImportColumnMappingContract>;

export const SourceFileContract = z.object({
  id: z.string().trim().min(1),
  originalName: z.string().trim().min(1).max(255),
  fileType: ImportFileFormat,
  mimeType: z.string().trim().min(1),
  fileSize: z.number().int().nonnegative(),
  fileHash: z.string().trim().min(16).nullish(),
  status: z.string().trim().min(1),
  rowCount: z.number().int().nonnegative().optional(),
  sheetNames: z.array(z.string()).default([]),
  createdAt: z.string().optional(),
});
export type SourceFileContract = z.infer<typeof SourceFileContract>;

export const ImportFieldErrorContract = z.object({
  field: z.string().trim().min(1),
  message: z.string().trim().min(1).max(500),
});
export type ImportFieldErrorContract = z.infer<typeof ImportFieldErrorContract>;

export const ImportDuplicateMatchContract = z.object({
  scope: z.enum(['self', 'quiz', 'bank']),
  quizId: z.string().trim().optional(),
  title: z.string().trim().max(140).optional(),
  rowNumber: z.number().int().positive().optional(),
});
export type ImportDuplicateMatchContract = z.infer<typeof ImportDuplicateMatchContract>;

export const ImportRowContract = z.object({
  _id: z.string().trim().optional(),
  jobId: z.string().trim().min(1),
  rowNumber: z.number().int().positive(),
  classification: ImportRowClassification,
  fieldErrors: z.array(ImportFieldErrorContract).default([]),
  questionFingerprint: z.string().trim().optional(),
  duplicateMatch: ImportDuplicateMatchContract.nullish(),
  editedByUser: z.boolean().default(false),
  normalized: z.object({
    questionText: z.string().default(''),
    questionType: z.enum(['multiple_choice', 'checkboxes', 'true_false', 'dropdown', 'short_answer']).default('multiple_choice'),
    options: z.array(z.object({
      label: z.string(),
      text: z.string(),
      isCorrect: z.boolean(),
    })).default([]),
    correctAnswer: z.unknown().optional(),
    explanation: z.string().default(''),
    topic: z.string().default(''),
    difficulty: z.string().default('All Levels'),
    marks: z.number().nonnegative().default(1),
    negativeMarks: z.number().nonnegative().default(0),
    section: z.string().default(''),
  }),
});
export type ImportRowContract = z.infer<typeof ImportRowContract>;

export const ImportErrorContract = z.object({
  rowNumber: z.number().int().positive(),
  classification: ImportRowClassification,
  errors: z.array(ImportFieldErrorContract),
  questionPreview: z.string().max(240),
});
export type ImportErrorContract = z.infer<typeof ImportErrorContract>;

export const MappingTemplateContract = z.object({
  _id: ObjectId.optional(),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).default(''),
  fileTypes: z.array(ImportFileFormat).default([]),
  columnMapping: ImportColumnMappingContract,
  parsingOptions: ParsingOptionsContract.optional(),
  usageCount: z.number().int().nonnegative().default(0),
});
export type MappingTemplateContract = z.infer<typeof MappingTemplateContract>;

export const ImportJobContract = z.object({
  _id: z.string().trim().min(1),
  uploadId: z.string().trim().min(1),
  status: ImportJobStatus,
  progress: z.number().min(0).max(100),
  attempts: z.number().int().nonnegative().default(1),
  maxAttempts: z.number().int().positive().default(3),
  contentFingerprint: z.string().trim().nullish(),
  targetDraftId: ObjectId.nullish(),
  error: z.string().nullish(),
  summary: z.object({
    totalRows: z.number().int().nonnegative().default(0),
    validCount: z.number().int().nonnegative().default(0),
    invalidCount: z.number().int().nonnegative().default(0),
    duplicateCount: z.number().int().nonnegative().default(0),
    excludedCount: z.number().int().nonnegative().default(0),
  }),
  checkpoint: z.object({
    processedRows: z.number().int().nonnegative().default(0),
    lastRowNumber: z.number().int().nonnegative().default(0),
    phase: z.string().default('queued'),
  }).optional(),
});
export type ImportJobContract = z.infer<typeof ImportJobContract>;

export const ImportCommitRequestContract = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  targetDraftId: ObjectId.nullish(),
  expectedDraftVersion: z.number().int().positive().nullish(),
  confirmPartialImport: z.boolean().default(false),
  excludeRowNumbers: z.array(z.number().int().positive()).max(10000).default([]),
  title: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(1000).default(''),
  category: z.string().trim().max(100).default('General'),
  difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced', 'All Levels']).default('All Levels'),
  visibility: QuizVisibility.default('private'),
  tags: z.array(z.string().trim().max(40)).max(20).default([]),
});
export type ImportCommitRequestContract = z.infer<typeof ImportCommitRequestContract>;

export const ImportCommitResultContract = successResponse(z.object({
  draftId: ObjectId,
  quizId: ObjectId,
  insertedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  excludedCount: z.number().int().nonnegative(),
  idempotentReplay: z.boolean().default(false),
  version: z.number().int().positive().default(1),
}));
export type ImportCommitResultContract = z.infer<typeof ImportCommitResultContract>;
