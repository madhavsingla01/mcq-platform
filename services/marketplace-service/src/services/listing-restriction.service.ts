import { AppError } from '../middleware/error.middleware.js';

type RestrictedListing = { restriction?: { state?: string } | null };
/** Missing fields on legacy listings retain their existing availability. */
export const discoverableListingFilter = { 'restriction.state': { $nin: ['suspended', 'taken_down'] }, deletedAt: null };
export function isListingRestricted(listing: RestrictedListing): boolean {
  return listing.restriction?.state === 'suspended' || listing.restriction?.state === 'taken_down';
}
export function isListingTakenDown(listing: RestrictedListing): boolean { return listing.restriction?.state === 'taken_down'; }
export function assertListingUnrestricted(listing: RestrictedListing): void {
  if (isListingRestricted(listing)) throw new AppError('This listing is restricted by Marketplace moderation. Contact support to appeal.', 409);
}
