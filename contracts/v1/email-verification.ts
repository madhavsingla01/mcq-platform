import { z } from 'zod';
import { successResponse } from './http.js';
import { ObjectId } from './domain.js';
export const EmailVerificationStart = z.object({}).strict();
export const EmailVerificationConfirm = z.object({ challengeId: z.uuid(), code: z.string().regex(/^\d{6}$/) }).strict();
export const EmailVerificationStatus = successResponse(z.object({ actorId: ObjectId, verified: z.boolean(), deliveryConfigured: z.boolean(),
  challengeId: z.uuid().nullable(), expiresAt: z.iso.datetime().nullable(), resendAfter: z.iso.datetime().nullable() }).strict());
export type EmailVerificationData = z.infer<typeof EmailVerificationStatus>['data'];
