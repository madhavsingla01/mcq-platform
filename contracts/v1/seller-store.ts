import { z } from 'zod';
import { ObjectId } from './domain.js';
import { successResponse } from './http.js';
import { SellerAccountState, SellerStoreSlug } from './seller.js';
import { MarketplaceCatalogItem } from './marketplace.js';
import { MarketplaceImageVisibilityResponse } from './media.js';

const plain = (max: number) => z.string().trim().max(max).refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value), 'Control characters are not allowed');
const https = z.url().max(500).refine(value => { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }, 'Use a public HTTPS support URL');
export const SellerStoreFields = z.object({ name: plain(80).min(2), description: plain(2000),
  logoAssetId: z.uuid().nullable(), bannerAssetId: z.uuid().nullable(),
  categories: z.array(plain(50).min(1)).max(10).refine(values => new Set(values.map(value => value.toLowerCase())).size === values.length, 'Use distinct categories'),
  featuredListingIds: z.array(ObjectId).max(12).refine(values => new Set(values).size === values.length, 'Use distinct featured products'),
  supportEmail: z.email().max(254).nullable(), supportUrl: https.nullable(),
  policies: z.object({ about: plain(2000), refunds: plain(2000), support: plain(2000) }).strict(),
  isPublished: z.boolean(),
}).strict();
export type StoreFields = z.infer<typeof SellerStoreFields>;
export const SellerStoreUpdateRequest = z.object({ expectedVersion: z.int().nonnegative(), fields: SellerStoreFields }).strict();
export const SellerStoreOwnerView = z.object({ storeId: ObjectId, slug: SellerStoreSlug, version: z.int().nonnegative(),
  fields: SellerStoreFields, updatedAt: z.iso.datetime() }).strict();
export const SellerStoreResponse = successResponse(z.object({ store: SellerStoreOwnerView.nullable(),
  reservation: z.object({ slug: SellerStoreSlug, name: z.string().max(80) }).strict(),
  accountState: SellerAccountState, canManage: z.boolean(),
}).strict());
export type SellerStoreData = z.infer<typeof SellerStoreResponse>['data'];
export const PublicSellerStoreResponse = successResponse(z.object({ store: z.object({
  storeId: ObjectId, sellerId: ObjectId, slug: SellerStoreSlug, name: z.string().min(2).max(80), description: z.string().max(2000),
  logoUrl: z.string().nullable(), bannerUrl: z.string().nullable(), categories: z.array(z.string()).max(10),
  featuredListingIds: z.array(ObjectId).max(12), supportEmail: z.email().nullable(), supportUrl: https.nullable(),
  policies: SellerStoreFields.shape.policies, approvedSeller: z.literal(true),
}).strict() }).strict());
export type PublicSellerStoreData = z.infer<typeof PublicSellerStoreResponse>['data']['store'];
export const SellerStoreImageResponse = MarketplaceImageVisibilityResponse;
export const SellerFeaturedOptionsResponse = successResponse(z.object({ items: z.array(z.object({ listingId: ObjectId, title: z.string().max(200) }).strict()).max(25),
  hasNext: z.boolean() }).strict());
export const PublicStoreFeaturedResponse = successResponse(z.object({ items: z.array(MarketplaceCatalogItem).max(12) }).strict());
const count = z.int().nonnegative();
export const SellerCenterResponse = successResponse(z.object({ accountState: SellerAccountState, canSell: z.boolean(),
  store: z.object({ name: z.string(), slug: SellerStoreSlug, isPublished: z.boolean() }).strict().nullable(),
  range: z.object({ from: z.iso.date(), to: z.iso.date() }).strict(),
  listings: z.object({ draft: count, pending_review: count, published: count, rejected: count, archived: count }).strict(),
  orders: z.object({ total: count, completed: count, refunded: count, disputed: count, chargeback: count }).strict(),
  conversion: z.object({ visits: count, previews: count, freeClaims: count, paidPurchases: count, converted: count }).strict(),
  finance: z.object({ mode: z.literal('test'), currencies: z.array(z.object({ currency: z.string().regex(/^[A-Z]{3}$/),
    grossSalesMinor: count, fullRefundsMinor: count }).strict()).max(20),
    netEarningsMinor: z.null(), pendingPayoutsMinor: z.null(), status: z.literal('ledger_pending'),
  }).strict(),
  ratings: z.object({ average: z.null(), count: z.null(), status: z.literal('verified_reviews_pending') }).strict(),
  requiredActions: z.array(z.enum(['ACCOUNT_RESTRICTED', 'ORGANIZATION_VERIFICATION_REQUIRED', 'CREATE_STORE', 'STORE_UNPUBLISHED', 'LISTINGS_NEED_CHANGES', 'PAYOUT_CONNECTION_REQUIRED'])).max(6),
}).strict());
export type SellerCenterData = z.infer<typeof SellerCenterResponse>['data'];
