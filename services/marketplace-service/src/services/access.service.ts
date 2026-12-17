import mongoose from 'mongoose';
import MarketplaceEntitlement from '../models/MarketplaceEntitlement.model.js';
import MarketplaceOrder from '../models/MarketplaceOrder.model.js';
import type MarketplaceListing from '../models/MarketplaceListing.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { findMarketplaceVisit } from './listing-visits.service.js';
import { isListingRestricted, isListingTakenDown } from './listing-restriction.service.js';
import { capturePurchaseVersion, boundPurchaseVersion } from './purchase-version.service.js';
import { isEffective } from './entitlement-policy.js';
export { isEffective } from './entitlement-policy.js';

type AccessListing = Pick<InstanceType<typeof MarketplaceListing>,
  '_id' | 'sellerId' | 'price' | 'licenseType' | 'allowDownload' | 'allowReuse' | 'restriction'>;
const Entitlements = MarketplaceEntitlement;

export async function entitlementFor(listingId: unknown, userId: string) {
  if (!/^[a-f\d]{24}$/i.test(userId) || !(listingId instanceof mongoose.Types.ObjectId ||
      typeof listingId === 'string' && /^[a-f\d]{24}$/i.test(listingId))) return null;
  return await Entitlements.findOne({ listingId, userId }).lean();
}

export async function accessFor(listing: AccessListing, userId?: string) {
  const owner = Boolean(userId && String(listing.sellerId) === userId);
  const entitlement = userId ? await entitlementFor(listing._id, userId) : null;
  const active = isEffective(entitlement);
  const version = entitlement ? await boundPurchaseVersion(entitlement) : null;
  if (isListingTakenDown(listing)) return { state: 'taken_down', canView: false, canDownload: false, canReuse: false,
    licenseType: entitlement?.licenseType || listing.licenseType || 'single_user', validUntil: entitlement?.validUntil || null };
  let state = owner ? 'owner' : active ? 'active' : entitlement?.status === 'revoked' ? 'revoked' :
    entitlement?.status === 'expired' || (entitlement?.validUntil && new Date(entitlement.validUntil) <= new Date()) ? 'expired' :
      isListingRestricted(listing) ? 'suspended' : listing.price === 0 ? 'claimable' : 'purchase_required';
  if (state === 'purchase_required' && userId) {
    const pending = await MarketplaceOrder.exists({ listingId: listing._id, buyerId: userId,
      status: { $in: ['pending', 'processing', 'checkout_open'] } });
    if (pending) state = 'payment_pending';
  }
  return { state, canView: owner || active, canDownload: owner || (active && (version ? version.snapshot.allowDownload : listing.allowDownload === true)),
    canReuse: owner || (active && (version ? version.snapshot.allowReuse : listing.allowReuse === true)), licenseType: version?.snapshot.licenseType || entitlement?.licenseType || listing.licenseType || 'single_user',
    ...(version ? { purchaseVersionId: version.versionId } : {}),
    validUntil: entitlement?.validUntil || null };
}

export async function claimFree(listing: AccessListing, userId: string) {
  const existing = await entitlementFor(listing._id, userId);
  if (existing) return { entitlement: existing, created: false };
  const visit = await findMarketplaceVisit(String(listing._id), String(listing.sellerId), userId);
  const version = await capturePurchaseVersion(listing);
  const first = version.snapshot.contents[0];
  if (!first) throw new AppError('Listing has no licensed content', 409);
  let created = false;
  try {
    await Entitlements.create({ userId, listingId: listing._id, source: 'free', licenseType: listing.licenseType,
      purchaseVersionId: version.versionId, purchaseVersionHash: version.hash, allowDownload: version.snapshot.allowDownload,
      allowReuse: version.snapshot.allowReuse, licensedContents: version.snapshot.contents,
      ...(visit ? { analyticsFreeVisitId: visit._id } : {}),
      contentRef: { type: first.contentType, contentType: first.contentType, contentId: first.contentId } });
    created = true;
  } catch (error: unknown) {
    if (!(error instanceof mongoose.mongo.MongoServerError) || error.code !== 11000) throw error;
  }
  const entitlement = await entitlementFor(listing._id, userId);
  if (!entitlement) throw new AppError('Acquired access is temporarily unavailable. Retry this claim.', 503);
  return { entitlement, created };
}
