import { z } from 'zod';

/** Validate only the Auth-owned projection used by existing Marketplace checks. */
export const AccountProjection = z.object({
  isActive: z.boolean().nullish(), isDeleted: z.boolean().nullish(), isSuspended: z.boolean().nullish(),
  tokenVersion: z.int().nonnegative().nullish(), role: z.string().nullish(), email: z.string().nullish(),
  sessions: z.array(z.object({ sessionId: z.string(), expiresAt: z.union([z.date(), z.string()]) })).nullish(),
});
