import { MarketplaceImageVisibilityResponse } from '@quizfocus/contracts/v1/media.js';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import { discoverableListingFilter } from './listing-restriction.service.js';
import { sellerIsDiscoverable } from './seller-visibility.service.js';
import { publicStoreImage } from './seller-store.service.js';

/** Public marketing assets follow the same live seller gate as their listing/store. */
export async function publicMarketingImage(assetId: string) {
  const listing = await MarketplaceListing.findOne({ coverAssetId: assetId, status: 'published', ...discoverableListingFilter }).select('sellerId').lean();
  if (listing && await sellerIsDiscoverable(listing.sellerId)) return MarketplaceImageVisibilityResponse.parse({ success: true, data: { assetId, ownerId: String(listing.sellerId), public: true } });
  return publicStoreImage(assetId);
}
