import { z } from 'zod';
import { wireDate } from '@quizfocus/contracts';

// Legacy producers used numeric strings and aliases. Narrow them without coercing
// objects, arrays or booleans, or accepting non-finite/unsafe metric values.
const numeric = (range: z.ZodNumber) => z.union([
  z.number(), z.string().refine(value => Number.isFinite(Number(value)), 'Expected a finite numeric value'),
]).transform(Number).pipe(range);
const amount = numeric(z.number().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER));
// A projection work bound, above the capacity of the current full per-question
// BSON projection. Do not impose the separate 1,000-question source-release limit
// on legacy live quizzes, whose authoring API has no such limit.
export const MAX_PROJECTION_ITEMS = 100_000;
const count = numeric(z.int().min(0).max(MAX_PROJECTION_ITEMS));
const milliseconds = numeric(z.number().min(0).max(Number.MAX_SAFE_INTEGER));
const seconds = numeric(z.number().min(0).max(Number.MAX_SAFE_INTEGER / 1000));
const text = z.string().nullish();
const metadata = { title: text, quizTitle: text, category: text, difficulty: text };
const quizIdentity = { quizId: text, creatorId: text, userId: text };
const challengeIdentity = { challengeId: text, creatorId: text, userId: text };
const marketIdentity = { listingId: text, sellerId: text, creatorId: text, buyerId: text, listingTitle: text, title: text };

export const ProjectionAnswerSchema = z.object({
  questionId: text,
  questionIndex: count.nullish(), questionNumber: count.nullish(),
  correct: z.boolean().nullish(), isCorrect: z.boolean().nullish(),
  timeSpentMs: milliseconds.nullish(), timeSpentSeconds: seconds.nullish(),
});
const answers = z.array(ProjectionAnswerSchema).max(MAX_PROJECTION_ITEMS).nullish();

export const QuizStartedProjectionSchema = z.object({
  ...quizIdentity, ...metadata, totalQuestions: count.nullish(),
});
export const QuizCompletedProjectionSchema = QuizStartedProjectionSchema.extend({
  score: amount.nullish(), maxScore: amount.nullish(), totalMarks: amount.nullish(),
  countsOnly: z.boolean().nullish(), answeredCount: count.nullish(), questionsAnswered: count.nullish(),
  correctCount: count.nullish(), totalTimeSeconds: seconds.nullish(), totalTimeMs: milliseconds.nullish(), answers,
});
export const QuizAbandonedProjectionSchema = z.object({
  ...quizIdentity, answers, reason: text, totalQuestions: count.nullish(),
  lastQuestionNumber: count.nullish(), lastQuestionIndex: count.nullish(), questionsAnswered: count.nullish(),
});
export const QuestionAnsweredProjectionSchema = z.object({
  quizId: text, questionId: text, isCorrect: z.boolean().nullish(), correct: z.boolean().nullish(),
  timeTakenMs: milliseconds.nullish(), questionIndex: count.nullish(), questionNumber: count.nullish(),
});
export const ChallengeCreatedProjectionSchema = z.object({
  ...challengeIdentity, ...metadata, status: text, deadlineAt: wireDate.nullish(),
  durationMinutes: seconds.nullish(), totalQuestions: count.nullish(),
});
export const ChallengeParticipatedProjectionSchema = z.object(challengeIdentity);
export const ChallengeSubmittedProjectionSchema = z.object({
  ...challengeIdentity, ...metadata, countsOnly: z.boolean().nullish(),
  score: amount.nullish(), maxScore: amount.nullish(), totalMarks: amount.nullish(),
  percentage: numeric(z.number().min(0).max(100)).nullish(), totalTimeMs: milliseconds.nullish(),
  timeTakenSeconds: seconds.nullish(), submittedAt: wireDate.nullish(),
});
export const ListingViewedProjectionSchema = z.object(marketIdentity);
export const ListingPurchasedProjectionSchema = z.object({
  ...marketIdentity, amount: amount.nullish(), platformFee: amount.nullish(), creatorEarnings: amount.nullish(),
  amountCents: amount.nullish(), platformFeeCents: amount.nullish(), netEarningsCents: amount.nullish(),
});
export const RefundProjectionSchema = z.object({
  ...marketIdentity, amount: amount.nullish(), platformFeeRefunded: amount.nullish(), creatorDeduction: amount.nullish(),
  refundAmountCents: amount.nullish(), platformFeeRefundCents: amount.nullish(), netEarningsDeductionCents: amount.nullish(),
});
export const FollowProjectionSchema = z.object({ creatorId: text, action: text });
export const DiscoveryProjectionSchema = z.object({
  creatorId: text, searchQuery: text, searchTerm: text, source: text, referrer: text,
  referrerUrl: text, sourceType: text, device: text,
});

const projectionSchemas: Readonly<Record<string, z.ZodType>> = {
  'quiz.started.v1': QuizStartedProjectionSchema, 'quiz.attempt.started.v1': QuizStartedProjectionSchema,
  'quiz.completed.v1': QuizCompletedProjectionSchema, 'quiz.attempt.completed.v1': QuizCompletedProjectionSchema,
  'quiz.abandoned.v1': QuizAbandonedProjectionSchema, 'quiz.attempt.abandoned.v1': QuizAbandonedProjectionSchema,
  'quiz.question_answered.v1': QuestionAnsweredProjectionSchema,
  'challenge.created.v1': ChallengeCreatedProjectionSchema,
  'challenge.participated.v1': ChallengeParticipatedProjectionSchema,
  'challenge.submitted.v1': ChallengeSubmittedProjectionSchema,
  'marketplace.listing_viewed.v1': ListingViewedProjectionSchema,
  'marketplace.listing_purchased.v1': ListingPurchasedProjectionSchema,
  'marketplace.purchase.completed.v1': ListingPurchasedProjectionSchema,
  'marketplace.refund_processed.v1': RefundProjectionSchema,
  'marketplace.refund.processed.v1': RefundProjectionSchema,
  'audience.user_followed.v1': FollowProjectionSchema, 'creator.followed.v1': FollowProjectionSchema,
  'audience.discovery_source_logged.v1': DiscoveryProjectionSchema, 'search.query.executed.v1': DiscoveryProjectionSchema,
};

/** Projection DTOs preserve the legacy envelope; canonical event contracts remain separate. */
export function projectionSchemaForEvent(eventType: string): z.ZodType | undefined {
  return Object.hasOwn(projectionSchemas, eventType) ? projectionSchemas[eventType] : undefined;
}
