import { z } from 'zod';
import { ObjectId } from './domain.js';
import { QuestionType } from './quiz.js';
import { successResponse } from './http.js';

// Bank entries may be unfinished; publication/scoring rules remain in Quiz Core.
const answer = z.unknown().superRefine((value, context) => {
  const pending = [{ value, depth: 0 }];
  const seen = new WeakSet<object>();
  let nodes = 0;
  while (pending.length) {
    const entry = pending.pop();
    if (!entry) break;
    const current: unknown = entry.value;
    if (++nodes > 2048 || entry.depth > 12) {
      context.addIssue({ code: 'custom', message: 'Answer structure exceeds the supported size' }); return;
    }
    if (current === null || typeof current === 'boolean' || (typeof current === 'number' && Number.isFinite(current))) continue;
    if (typeof current === 'string' && current.length <= 32768) continue;
    if (typeof current !== 'object' || seen.has(current)) {
      context.addIssue({ code: 'custom', message: 'Use a bounded JSON answer' }); return;
    }
    seen.add(current);
    if (!Array.isArray(current) && Object.getPrototypeOf(current) !== Object.prototype && Object.getPrototypeOf(current) !== null) {
      context.addIssue({ code: 'custom', message: 'Use a JSON answer' }); return;
    }
    for (const [key, child] of Object.entries(current)) {
      if (key.length > 120 || ['__proto__', 'constructor', 'prototype'].includes(key)) {
        context.addIssue({ code: 'custom', message: 'Invalid answer key' }); return;
      }
      pending.push({ value: child, depth: entry.depth + 1 });
    }
  }
  if (JSON.stringify(value).length > 65536) context.addIssue({ code: 'custom', message: 'Answer exceeds the supported size' });
});

const media = z.array(z.unknown()).max(3).default([]);
const difficulty = z.enum(['Beginner', 'Intermediate', 'Advanced', 'All Levels']);
export const BankQuestionFields = z.object({
  questionText: z.string().trim().min(1).max(20000),
  questionType: QuestionType.exclude(['true_false']).default('multiple_choice'),
  options: z.array(z.object({
    optionId: z.string().regex(/^[a-z\d_-]{8,100}$/i).optional(),
    label: z.string().trim().min(1).max(40).optional(),
    text: z.string().trim().max(20000).default(''), isCorrect: z.boolean().default(false), accessibilityMedia: media,
  }).strict()).max(100).default([]),
  correctAnswer: answer.optional(), explanation: z.string().trim().max(32000).default(''),
  category: z.string().trim().max(120).default('General'), difficulty: difficulty.default('All Levels'),
  tags: z.array(z.string().trim().min(1).max(100)).max(50).default([]), accessibilityMedia: media,
}).strict();
export type BankQuestionFields = z.infer<typeof BankQuestionFields>;
// Local recovery accepts unfinished text without relaxing the API's save contract.
export const BankQuestionDraftFields = BankQuestionFields.extend({
  questionText: z.string().max(20000),
  options: z.array(BankQuestionFields.shape.options.removeDefault().element.extend({
    label: z.string().max(40).optional(), text: z.string().max(20000),
  })).max(100),
  explanation: z.string().max(32000).default(''), category: z.string().max(120).default('General'),
  tags: z.array(z.string().max(5050)).max(5051).default([]),
});
export const BankQuestionCreateRequest = BankQuestionFields.extend({ force: z.boolean().optional() });
// Remove create defaults before making fields optional: absent fields must never clear stored values.
export const BankQuestionUpdateRequest = z.object({
  questionText: BankQuestionFields.shape.questionText.optional(),
  questionType: BankQuestionFields.shape.questionType.removeDefault().optional(),
  options: BankQuestionFields.shape.options.removeDefault().optional(), correctAnswer: answer.optional(),
  explanation: BankQuestionFields.shape.explanation.removeDefault().optional(),
  category: BankQuestionFields.shape.category.removeDefault().optional(), difficulty: difficulty.optional(),
  tags: BankQuestionFields.shape.tags.removeDefault().optional(), accessibilityMedia: media.removeDefault().optional(),
  version: z.int().min(1).max(Number.MAX_SAFE_INTEGER - 1).optional(),
}).strict()
  .refine(input => Object.keys(input).some(key => key !== 'version'), 'Provide at least one field to update');
export const BankQuestionCopyRequest = z.object({ targetQuizId: ObjectId }).strict();
export const BankQuestionDeleteRequest = z.object({ version: z.int().min(1).max(Number.MAX_SAFE_INTEGER - 1).optional() }).strict();
export const BankQuestionListQuery = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(200).optional(), category: z.string().trim().max(120).optional(),
  difficulty: difficulty.optional(), tag: z.string().trim().max(100).optional(),
}).strict();
export const BankQuestionCreateQuery = z.object({ force: z.enum(['true', 'false']).optional() }).strict();

// Existing envelopes remain compatible; clients expose only validated fields.
export const BankQuestionRecord = BankQuestionFields.extend({
  _id: ObjectId, userId: ObjectId, version: z.int().positive().default(1),
  sourceQuizId: ObjectId.nullish(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}).strip();
export type BankQuestionRecord = z.infer<typeof BankQuestionRecord>;
export const BankQuestionResponse = successResponse(BankQuestionRecord);
export const BankQuestionCreateResponse = BankQuestionResponse.extend({ isDuplicate: z.boolean().default(false) });
export const BankQuestionListResponse = successResponse(z.object({ items: z.array(BankQuestionRecord).max(100),
  total: z.int().nonnegative(), page: z.int().positive(), limit: z.int().min(1).max(100), totalPages: z.int().positive(),
}));
export const BankQuestionDeleteResponse = z.object({ success: z.literal(true), message: z.string().optional() });
export const BankQuestionImportResponse = z.union([
  successResponse(z.object({ addedCount: z.int().nonnegative(), duplicateCount: z.int().nonnegative(), totalExamined: z.int().nonnegative() })),
  z.object({ success: z.literal(true), addedCount: z.literal(0), duplicateCount: z.literal(0) })
    .transform(() => ({ success: true as const, data: { addedCount: 0, duplicateCount: 0, totalExamined: 0 } })),
]);
export const BankQuestionCopyResponse = successResponse(z.object({ _id: ObjectId, quizId: ObjectId }));
export const BankQuizPickerResponse = successResponse(z.object({ quizzes: z.array(z.object({ _id: ObjectId, title: z.string().max(1000),
  uploader: z.union([ObjectId, z.object({ _id: ObjectId })]), isChallenge: z.boolean().optional(),
})).max(100), pagination: z.object({ page: z.int().positive(), pages: z.int().positive() }) }));
