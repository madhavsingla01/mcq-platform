import { z } from 'zod';
import { wireDate } from '@quizfocus/contracts';
import { QuizAbandonedPayloadSchema, QuizSocialEngagementPayloadSchema, StudioDeviceSchema, StudioFollowerStatusSchema, StudioTrafficSourceSchema } from '@quizfocus/contracts/v1/analytics.js';
import { projectionSchemaForEvent } from './projection-input.validator.js';

export { wireDate };

export const IngestionEnvelopeSchema = z
  .object({
    eventId: z.string().uuid({ message: 'eventId must be a valid UUID' }),
    eventType: z.string().min(1, { message: 'eventType is required' }),
    version: z.string().min(1).default('1.0.0'),
    timestamp: wireDate,
    producer: z.string().min(1),
    traceId: z.string().optional(),
    data: z.record(z.string(), z.unknown()),
  })
  .superRefine(({ eventType, data }, context) => {
    const schema = projectionSchemaForEvent(eventType);
    const parsed = schema?.safeParse(data);
    if (parsed && !parsed.success) for (const issue of parsed.error.issues) {
      context.addIssue({ code: 'custom', path: ['data', ...issue.path], message: issue.message });
    }
  })
  .refine(
    (envelope) => {
      const eventTime = new Date(envelope.timestamp).getTime();
      const maxFutureAllowed = Date.now() + 24 * 60 * 60 * 1000;
      return Number.isFinite(eventTime) && eventTime <= maxFutureAllowed;
    },
    {
      message: 'Event timestamp cannot be more than 24 hours in the future',
      path: ['timestamp'],
    }
  )
  .refine(({ data }) => data.deviceClass === undefined || StudioDeviceSchema.safeParse(data.deviceClass).success, {
    message: 'Invalid analytics device category',
    path: ['data', 'deviceClass'],
  })
  .refine(({ data }) => data.trafficSource === undefined || StudioTrafficSourceSchema.safeParse(data.trafficSource).success, {
    message: 'Invalid analytics traffic source',
    path: ['data', 'trafficSource'],
  })
  .refine(({ data }) => data.followerStatus === undefined || StudioFollowerStatusSchema.safeParse(data.followerStatus).success, {
    message: 'Invalid follower status',
    path: ['data', 'followerStatus'],
  })
  .refine(({ eventType, data }) => eventType !== 'quiz.social_engagement.v1' ||
    QuizSocialEngagementPayloadSchema.safeParse(data).success, {
    message: 'Invalid quiz engagement event',
    path: ['data'],
  })
  .refine(({ eventType, timestamp, data }) => {
    if (eventType !== 'quiz.abandoned.v1' || data.reason === undefined) return true;
    const restart = QuizAbandonedPayloadSchema.strict().safeParse(data);
    return restart.success && restart.data.isChallenge === false &&
      Date.parse(restart.data.abandonedAt) === Date.parse(timestamp);
  }, {
    message: 'Invalid quiz restart event',
    path: ['data'],
  })
  .refine(({ eventType, data }) => {
    if (eventType !== 'user.registered.v1' && eventType !== 'user.email_verified.v1') return true;
    return z.object({ userId: z.string().regex(/^[a-f\d]{24}$/i) }).strict().safeParse(data).success;
  }, {
    message: 'Invalid account lifecycle event',
    path: ['data'],
  });

export type IngestionEnvelope = z.infer<typeof IngestionEnvelopeSchema>;
