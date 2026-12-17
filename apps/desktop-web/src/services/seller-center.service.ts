import { isAxiosError } from 'axios';
import api from '../api/axios';
import { SellerCenterResponse, SellerStoreResponse, PublicSellerStoreResponse, SellerFeaturedOptionsResponse, PublicStoreFeaturedResponse, type StoreFields } from '../../../../contracts/v1/seller-store';

export function sellerFailure(error: unknown) {
  return isAxiosError(error) && typeof error.response?.data?.message === 'string' ? error.response.data.message : 'Seller workspace is unavailable. Try again.';
}
export const sellerCenterApi = {
  overview: async (from: string, to: string, signal: AbortSignal) => SellerCenterResponse.parse((await api.get<unknown>('/marketplace/seller/center', { params: { from, to }, signal })).data).data,
  store: async (signal: AbortSignal) => SellerStoreResponse.parse((await api.get<unknown>('/marketplace/seller/store', { signal })).data).data,
  saveStore: async (expectedVersion: number, fields: StoreFields, signal: AbortSignal) => SellerStoreResponse.parse((await api.put<unknown>('/marketplace/seller/store', { expectedVersion, fields }, { signal })).data).data,
  featuredOptions: async (page: number, signal: AbortSignal) => SellerFeaturedOptionsResponse.parse((await api.get<unknown>('/marketplace/seller/store/featured-options', { params: { page }, signal })).data).data,
  publicStore: async (slug: string, signal: AbortSignal) => PublicSellerStoreResponse.parse((await api.get<unknown>(`/marketplace/stores/${encodeURIComponent(slug)}`, { signal, skipAuthRefresh: true })).data).data.store,
  publicFeatured: async (slug: string, signal: AbortSignal) => PublicStoreFeaturedResponse.parse((await api.get<unknown>(`/marketplace/stores/${encodeURIComponent(slug)}/featured`, { signal, skipAuthRefresh: true })).data).data.items,
};
