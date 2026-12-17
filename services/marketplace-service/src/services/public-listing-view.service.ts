import { MarketplaceCatalogItem } from '@quizfocus/contracts/v1/marketplace.js';

const fields = ['title', 'description', 'summary', 'category', 'tags', 'subject', 'difficulty', 'contentType', 'assetKind',
  'price', 'currency', 'isFree', 'thumbnailUrl', 'rating', 'reviewCount', 'licenseType', 'allowDownload', 'allowReuse', 'salesCount'] as const;
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
/** One public serializer for catalog, details and storefront cards; never forward persistence documents. */
export function publicListingView(doc: unknown) {
  if (!record(doc) || !('_id' in doc)) throw new Error('Public listing is unavailable');
  const data = Object.fromEntries(fields.map(field => [field, field in doc ? doc[field] : undefined]));
  const publishedAt = 'publishedAt' in doc ? doc.publishedAt : undefined;
  return MarketplaceCatalogItem.parse({ ...data, listingId: String(doc._id), allowDownload: doc.allowDownload === true, allowReuse: doc.allowReuse === true,
    publishedAt: publishedAt instanceof Date ? publishedAt.toISOString() : publishedAt });
}
