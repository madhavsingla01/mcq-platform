import { z } from 'zod';
import { ObjectId } from './domain.js';
import { successResponse } from './http.js';
import { QuizSourceReleaseManifest } from './quiz-source-release.js';
import { MediaReleaseManifest } from './media-source-release.js';

export const MarketplaceSourceVersion = z.discriminatedUnion('contentType', [
  z.object({ contentType: z.literal('quiz'), contentId: ObjectId, expectedUpdatedAt: z.iso.datetime() }).strict(),
  z.object({ contentType: z.literal('educational_resource'), contentId: z.uuid(), expectedUpdatedAt: z.iso.datetime() }).strict(),
]);
export type MarketplaceSourceVersion = z.infer<typeof MarketplaceSourceVersion>;
export const MarketplaceSourcePreparationRequest = z.object({ schemaVersion: z.literal(1), expectedVersion: z.int().nonnegative(),
  sources: z.array(MarketplaceSourceVersion).min(1).max(20) }).strict().refine(value =>
  new Set(value.sources.map(source => `${source.contentType}:${source.contentId.toLowerCase()}`)).size === value.sources.length, 'Duplicate source');
export type MarketplaceSourcePreparationRequest = z.infer<typeof MarketplaceSourcePreparationRequest>;
export const MarketplacePreparedSource = z.discriminatedUnion('contentType', [
  z.object({ contentType: z.literal('quiz'), contentId: ObjectId, release: QuizSourceReleaseManifest }).strict(),
  z.object({ contentType: z.literal('educational_resource'), contentId: z.uuid(), release: MediaReleaseManifest }).strict(),
]);
export type MarketplacePreparedSource = z.infer<typeof MarketplacePreparedSource>;
export const MarketplaceSourcePreparationSnapshot = z.object({ schemaVersion: z.literal(1), scope: z.literal('review_preparation'),
  listingId: ObjectId, sellerId: ObjectId, listingVersion: z.int().nonnegative(), listingRevision: z.int().positive(),
  listingFingerprint: z.string().regex(/^[a-f\d]{64}$/), sources: z.array(MarketplacePreparedSource).min(1).max(20),
}).strict().superRefine((value, context) => {
  const seen = new Set<string>();
  for (const source of value.sources) {
    const key = `${source.contentType}:${source.contentId.toLowerCase()}`;
    const ownerId = source.contentType === 'quiz' ? source.release.ownerId : source.release.snapshot.ownerId;
    const contentId = source.contentType === 'quiz' ? source.release.quizId : source.release.snapshot.assetId;
    const releaseId = source.release.id;
    if (seen.has(key) || ownerId.toLowerCase() !== value.sellerId.toLowerCase() || contentId.toLowerCase() !== source.contentId.toLowerCase() ||
      releaseId !== source.release.hash.slice(0, 24)) context.addIssue({ code: 'custom', message: 'Invalid prepared source binding' });
    seen.add(key);
  }
});
export type MarketplaceSourcePreparationSnapshot = z.infer<typeof MarketplaceSourcePreparationSnapshot>;
export const MarketplaceSourcePreparation = z.object({ preparationId: ObjectId, hash: z.string().regex(/^[a-f\d]{64}$/),
  createdAt: z.iso.datetime(), snapshot: MarketplaceSourcePreparationSnapshot }).strict();
export type MarketplaceSourcePreparation = z.infer<typeof MarketplaceSourcePreparation>;
export const MarketplaceSourcePreparationResponse = successResponse(MarketplaceSourcePreparation);
