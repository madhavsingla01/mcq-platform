import { z } from 'zod';
import { ObjectId } from './domain.js';
import { QuizSettingsInput, QuestionType } from './quiz.js';
import { successResponse } from './http.js';

// This is a Quiz Core payload, never a public marketplace/buyer response.
// JSON fields retain supported answer/grid/settings shapes, bounded again by the capture service.
const jsonObject = z.record(z.string().max(200), z.json());
const media = z.array(jsonObject).max(20);
export const QuizReleaseQuestion = z.object({
  sourceQuestionId: ObjectId, questionNumber: z.int().positive(), orderIndex: z.int().nonnegative(),
  questionText: z.string().max(100000), questionType: QuestionType,
  options: z.array(z.object({ optionId: z.string().min(1).max(100), label: z.string().max(100),
    text: z.string().max(100000), isCorrect: z.boolean(), accessibilityMedia: media }).strict()).max(200),
  correctAnswer: z.json().optional(), explanation: z.string().max(100000),
  difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced', 'All Levels']), category: z.string().max(200),
  marks: z.number().finite().nonnegative(), negativeMarks: z.number().finite().nonnegative(),
  accessibilityMedia: media, media: z.object({ type: z.enum(['image', 'audio', 'video', '']).optional(),
    url: z.string().max(4000).optional() }).strict().optional(),
  grid: z.object({ rows: z.array(z.object({ id: z.string(), text: z.string() }).strict()).max(200),
    columns: z.array(z.object({ id: z.string(), text: z.string() }).strict()).max(200) }).strict().optional(),
  settings: jsonObject,
}).strict();
export const QuizSourcePayload = z.object({
  schemaVersion: z.literal(1), quizId: ObjectId, ownerId: ObjectId, sourceUpdatedAt: z.iso.datetime(),
  title: z.string().min(1).max(120), description: z.string().max(1000), category: z.string().max(200),
  difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced', 'All Levels']),
  contentKind: z.enum(['quiz', 'form', 'coding', 'upload', 'rating', 'survey', 'universal']),
  builderMode: z.string().max(100), quickModeEnabled: z.boolean(), settings: QuizSettingsInput.strict(),
  questionCount: z.int().min(1).max(1000), totalMarks: z.number().finite().nonnegative(),
  questions: z.array(QuizReleaseQuestion).min(1).max(1000),
}).strict().superRefine((value, context) => {
  if (value.questions.length !== value.questionCount) context.addIssue({ code: 'custom', message: 'Question count mismatch' });
  if (new Set(value.questions.map(question => question.sourceQuestionId)).size !== value.questions.length ||
      new Set(value.questions.map(question => question.questionNumber)).size !== value.questions.length)
    context.addIssue({ code: 'custom', message: 'Duplicate question identity or number' });
});
export type QuizSourcePayload = z.infer<typeof QuizSourcePayload>;
export const QuizSourceReleaseRequest = z.object({ schemaVersion: z.literal(1), expectedUpdatedAt: z.iso.datetime() }).strict();
export const QuizSourceReleaseManifest = z.object({
  schemaVersion: z.literal(1), id: ObjectId, quizId: ObjectId, ownerId: ObjectId,
  hash: z.string().regex(/^[a-f\d]{64}$/), sourceUpdatedAt: z.iso.datetime(), createdAt: z.iso.datetime(),
  questionCount: z.int().min(1).max(1000), mediaBinding: z.literal('live_media_references'),
}).strict();
export type QuizSourceReleaseManifest = z.infer<typeof QuizSourceReleaseManifest>;
export const QuizSourceReleaseResponse = successResponse(QuizSourceReleaseManifest);
