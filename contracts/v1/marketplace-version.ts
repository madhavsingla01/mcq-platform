import { z } from 'zod';
import { ObjectId } from './domain.js';
import { successResponse } from './http.js';

const source = z.object({ contentType: z.enum(['quiz', 'educational_resource']), contentId: z.string() }).strict()
  .refine(value => (value.contentType === 'quiz' ? ObjectId : z.uuid()).safeParse(value.contentId).success, 'Invalid source reference');
export const MarketplacePurchaseSnapshot = z.object({ schemaVersion: z.literal(1), listingId: ObjectId, sellerId: ObjectId,
  listingRevision: z.int().positive(), title: z.string().min(3).max(200), description: z.string().max(2000),
  amountMinor: z.int().nonnegative(), currency: z.string().regex(/^[A-Z]{3}$/),
  licenseType: z.enum(['single_user', 'team', 'institutional', 'subscription']), allowDownload: z.boolean(), allowReuse: z.boolean(),
  contents: z.array(source).min(1).max(20).refine(values => new Set(values.map(item => `${item.contentType}:${item.contentId}`)).size === values.length, 'Duplicate sources'),
  // This first migration records terms and IDs, not an immutable Quiz/Media source release.
  sourceBinding: z.literal('live_source_references'),
}).strict();
export type MarketplacePurchaseSnapshot = z.infer<typeof MarketplacePurchaseSnapshot>;
export const MarketplacePurchaseVersion = z.object({ versionId: ObjectId, hash: z.string().regex(/^[a-f\d]{64}$/),
  createdAt: z.iso.datetime(), snapshot: MarketplacePurchaseSnapshot }).strict();
export type MarketplacePurchaseVersion = z.infer<typeof MarketplacePurchaseVersion>;
export const MarketplaceLicenseBinding = z.object({ versionId: ObjectId, hash: z.string().regex(/^[a-f\d]{64}$/),
  allowDownload: z.boolean(), allowReuse: z.boolean(), contents: MarketplacePurchaseSnapshot.shape.contents }).strict();
export const MarketplacePurchaseVersionResponse = successResponse(z.object({ version: MarketplacePurchaseVersion }).strict());
