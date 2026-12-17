import { z } from 'zod';
import { ObjectId } from './domain.js';
import { successResponse } from './http.js';

export const AdminThemePreset = z.enum(['black', 'light', 'midnight', 'high-contrast', 'system']);
/** Versioned local import/export format; this does not grant administrative authority. */
export const AdminThemeConfigSchema = z.preprocess(value =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.hasOwn(value, 'tokens') ? value : undefined,
  z.object({
    name: z.string().refine(value => value.trim().length > 0).catch('Custom Theme'),
    version: z.number().int().positive().catch(1),
    theme: AdminThemePreset.catch('black'),
    tokens: z.record(z.string().startsWith('--'), z.string()),
  }),
);
export type AdminThemeConfig = z.infer<typeof AdminThemeConfigSchema>;

export const AdminSessionResponse = successResponse(z.object({
  actorId: ObjectId,
  permissions: z.array(z.string().min(1).max(80)).max(128),
}));
export type AdminSession = z.infer<typeof AdminSessionResponse>['data'];

const probeDetails = z.object({
  service: z.string().optional(),
  status: z.string().optional(),
  timestamp: z.string().optional(),
  memoryUsageMb: z.int().nonnegative().optional(),
});

export const SystemHealthResponse = successResponse(z.object({
  overallStatus: z.enum(['healthy', 'degraded']),
  services: z.array(z.object({
    name: z.string(),
    port: z.union([z.string(), z.int()]).nullable(),
    url: z.string().optional(),
    status: z.enum(['healthy', 'degraded', 'offline']),
    statusCode: z.int().optional(),
    latencyMs: z.int().nonnegative().nullable(),
    self: z.boolean().optional(),
    details: probeDetails.optional(),
    error: z.string().optional(),
  })),
  databases: z.array(z.object({
    name: z.string(),
    state: z.enum(['disconnected', 'connected', 'connecting', 'disconnecting', 'unknown']),
  })),
  timestamp: z.iso.datetime(),
  uptimeSeconds: z.int().nonnegative(),
}));

export type SystemHealth = z.infer<typeof SystemHealthResponse>['data'];

export const ModerationTargetType = z.enum([
  'quiz', 'challenge', 'user', 'comment', 'question', 'feedback', 'marketplace_listing',
]);
export const ModerationCategory = z.enum([
  'spam', 'harassment', 'inappropriate', 'impersonation', 'cheating',
  'copyright', 'misinformation', 'other',
]);
export const ReportSubmitInput = z.object({
  // Marketplace uses its bounded, versioned case endpoint instead of the legacy report writer.
  targetType: ModerationTargetType.exclude(['marketplace_listing']),
  targetId: z.string().trim().min(1, 'Target ID is required'),
  targetTitle: z.string().trim().default(''),
  category: ModerationCategory.default('other'),
  reason: z.string().trim().min(1, 'Reason is required'),
  description: z.string().trim().default(''),
  details: z.string().trim().optional(),
});
export const ReportSubmitResponse = z.object({
  success: z.literal(true),
  message: z.string(),
  reportId: z.string(),
  data: z.object({
    report: z.looseObject({
      _id: z.union([ObjectId, z.string()]),
      targetType: ModerationTargetType,
      targetId: z.string(),
      category: ModerationCategory,
      reason: z.string(),
      status: z.string(),
    }),
  }),
});
