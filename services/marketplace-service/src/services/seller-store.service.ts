import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { SellerStoreResponse, PublicSellerStoreResponse, SellerStoreImageResponse, SellerFeaturedOptionsResponse, PublicStoreFeaturedResponse, type StoreFields } from '@quizfocus/contracts/v1/seller-store.js';
import SellerStore from '../models/SellerStore.model.js';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import { approvedSellerAccount, assertApprovedActiveSeller, sellerCapabilities } from './seller-capability.service.js';
import { readSellerApplication } from './seller-registration.service.js';
import { discoverableSellerAccount } from './seller-visibility.service.js';
import { discoverableListingFilter } from './listing-restriction.service.js';
import { marketplaceMediaDb } from './marketplace-media-db.js';
import { AppError } from '../middleware/error.middleware.js';
import { publicListingView } from './public-listing-view.service.js';

type Store = mongoose.HydratedDocument<mongoose.InferSchemaType<typeof SellerStore.schema>>;
function storeView(store: Store) {
  return { storeId: String(store._id), slug: store.slug, version: store.__v, updatedAt: store.updatedAt.toISOString(), fields: {
    name: store.name, description: store.description, logoAssetId: store.logoAssetId, bannerAssetId: store.bannerAssetId,
    categories: store.categories, featuredListingIds: store.featuredListingIds.map(String), supportEmail: store.supportEmail,
    supportUrl: store.supportUrl, policies: { about: store.policies.about, refunds: store.policies.refunds, support: store.policies.support }, isPublished: store.isPublished,
  } };
}
export async function readSellerStore(ownerId: string) {
  const account = await approvedSellerAccount(ownerId), application = await readSellerApplication(ownerId);
  if (!application?.fields.storeSlug || !application.fields.storeName) throw new AppError('Approved store reservation is unavailable', 409);
  const store = await SellerStore.findOne({ userId: ownerId, sellerAccountId: account._id });
  const capabilities = await sellerCapabilities(ownerId);
  return SellerStoreResponse.parse({ success: true, data: { store: store ? storeView(store) : null,
    reservation: { slug: application.fields.storeSlug, name: application.fields.storeName }, accountState: account.state, canManage: capabilities.data.canCreateListing } });
}
async function validateStoreAssets(ownerId: string, fields: StoreFields) {
  const ids = [...new Set([fields.logoAssetId, fields.bannerAssetId].filter((id): id is string => Boolean(id)))];
  if (!ids.length) return;
  const rows = await marketplaceMediaDb().collection<{ _id: string }>('mediaassets').find({ _id: { $in: ids }, ownerId,
    purpose: 'marketplace-cover', kind: 'image', status: 'ready', sanitized: true, deletedAt: null }, { projection: { _id: 1 } }).toArray();
  if (rows.length !== ids.length) throw new AppError('Use ready store images uploaded by your account', 403);
}
async function currentFeatured(ownerId: string, ids: readonly string[]) {
  const rows = await MarketplaceListing.find({ _id: { $in: ids }, sellerId: ownerId, status: 'published', ...discoverableListingFilter }).select('_id').lean();
  const ready = new Set(rows.map(row => String(row._id)));
  return ids.filter(id => ready.has(id));
}
export async function sellerFeaturedOptions(ownerId: string, page: number) {
  await approvedSellerAccount(ownerId);
  const rows = await MarketplaceListing.find({ sellerId: ownerId, status: 'published', ...discoverableListingFilter })
    .select('_id title').sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * 25).limit(26).lean();
  return SellerFeaturedOptionsResponse.parse({ success: true, data: { items: rows.slice(0, 25).map(row => ({ listingId: String(row._id), title: row.title })), hasNext: rows.length > 25 } });
}
export async function saveSellerStore(ownerId: string, expectedVersion: number, fields: StoreFields) {
  const account = await assertApprovedActiveSeller(ownerId), application = await readSellerApplication(ownerId);
  if (!application?.fields.storeSlug) throw new AppError('Approved store reservation is unavailable', 409);
  if (fields.isPublished && (!fields.description.trim() || !fields.policies.refunds.trim() || !fields.policies.support.trim())) {
    throw new AppError('Add a description, refund policy and support policy before publishing your store', 422);
  }
  await validateStoreAssets(ownerId, fields);
  if ((await currentFeatured(ownerId, fields.featuredListingIds)).length !== fields.featuredListingIds.length) throw new AppError('Featured products must be your published, unrestricted listings', 403);
  let store = await SellerStore.findOne({ userId: ownerId }).select('+history');
  const created = !store;
  if (!store) {
    if (expectedVersion !== 0) throw new AppError('Store changed. Reload before saving.', 409);
    store = new SellerStore({ userId: ownerId, sellerAccountId: account._id, slug: application.fields.storeSlug });
  } else if (String(store.sellerAccountId) !== String(account._id) || store.slug !== application.fields.storeSlug) {
    throw new AppError('Store reservation does not match the approved seller account', 409);
  }
  if (!created && store.__v !== expectedVersion) throw new AppError('Store changed. Reload before saving.', 409);
  const previouslyPublished = store.isPublished;
  store.set({ ...fields, featuredListingIds: fields.featuredListingIds.map(id => new mongoose.Types.ObjectId(id)) });
  store.history.push({ eventId: randomUUID(), actorId: account.userId, at: new Date(),
    action: fields.isPublished && !previouslyPublished ? 'PUBLISHED' : !fields.isPublished && previouslyPublished ? 'UNPUBLISHED' : created ? 'CREATED' : 'UPDATED' });
  try { await store.save(); } catch (error: unknown) {
    if (error && typeof error === 'object' && ('code' in error && error.code === 11000 || 'name' in error && error.name === 'VersionError')) throw new AppError('Store changed or its URL is unavailable. Reload before saving.', 409);
    throw error;
  }
  return readSellerStore(ownerId);
}
async function assertPublicStore(store: Store) {
  try {
    const account = await discoverableSellerAccount(store.userId);
    if (!account || String(account._id) !== String(store.sellerAccountId)) throw new AppError('Store not found', 404);
  } catch (error: unknown) {
    if (error instanceof AppError && [403, 404].includes(error.statusCode)) throw new AppError('Store not found', 404);
    throw error;
  }
}
export async function publicStoreImage(assetId: string) {
  const store = await SellerStore.findOne({ isPublished: true, $or: [{ logoAssetId: assetId }, { bannerAssetId: assetId }] });
  if (!store) throw new AppError('Store image not found', 404);
  await assertPublicStore(store);
  return SellerStoreImageResponse.parse({ success: true, data: { assetId, ownerId: String(store.userId), public: true } });
}
export async function publicSellerStore(slug: string) {
  const store = await SellerStore.findOne({ slug, isPublished: true });
  if (!store) throw new AppError('Store not found', 404);
  await assertPublicStore(store);
  return PublicSellerStoreResponse.parse({ success: true, data: { store: {
    storeId: String(store._id), sellerId: String(store.userId), slug: store.slug, name: store.name, description: store.description,
    logoUrl: store.logoAssetId ? `/api/v1/media/assets/${store.logoAssetId}/thumbnail` : null,
    bannerUrl: store.bannerAssetId ? `/api/v1/media/assets/${store.bannerAssetId}/image` : null,
    categories: store.categories, featuredListingIds: await currentFeatured(String(store.userId), store.featuredListingIds.map(String)),
    supportEmail: store.supportEmail, supportUrl: store.supportUrl, policies: { about: store.policies.about, refunds: store.policies.refunds, support: store.policies.support }, approvedSeller: true,
  } } });
}
export async function publicStoreFeatured(slug: string) {
  const store = await SellerStore.findOne({ slug, isPublished: true });
  if (!store) throw new AppError('Store not found', 404);
  await assertPublicStore(store);
  const rows = await MarketplaceListing.find({ _id: { $in: store.featuredListingIds }, sellerId: store.userId,
    status: 'published', ...discoverableListingFilter }).limit(12).lean();
  const byId = new Map(rows.map(row => [String(row._id), publicListingView(row)]));
  return PublicStoreFeaturedResponse.parse({ success: true, data: { items: store.featuredListingIds.flatMap(id => { const row = byId.get(String(id)); return row ? [row] : []; }) } });
}
