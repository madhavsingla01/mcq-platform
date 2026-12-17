import api from '../api/axios';
import { MarketplaceDuplicateRequest, MarketplaceDuplicateResponse, MarketplaceReviewDecisionResponse } from '../../../../contracts/v1/marketplace';

export const listingActions = {
  async duplicate(listingId: string, expectedVersion: number, key: string, signal: AbortSignal) {
    const input = MarketplaceDuplicateRequest.parse({ expectedVersion });
    return MarketplaceDuplicateResponse.parse((await api.post<unknown>(`/marketplace/listings/${encodeURIComponent(listingId)}/duplicate`, input,
      { signal, skipAuthRefresh: true, headers: { 'Idempotency-Key': key } })).data).data;
  },
  async archive(listingId: string, expectedVersion: number, signal: AbortSignal) {
    const input = MarketplaceDuplicateRequest.parse({ expectedVersion });
    const value = MarketplaceReviewDecisionResponse.parse((await api.post<unknown>(`/marketplace/listings/${encodeURIComponent(listingId)}/transition`,
      { ...input, status: 'archived' }, { signal, skipAuthRefresh: true })).data).data.listing;
    if (value.listingId !== listingId || value.status !== 'archived') throw new Error('Unexpected listing update');
    return value;
  },
};
