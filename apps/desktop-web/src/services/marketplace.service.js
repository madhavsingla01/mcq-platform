import { MarketplaceCatalogResponse, MarketplaceDetailsResponse, MarketplaceEntitlementsResponse,
  MarketplaceOrderResponse, MarketplaceCheckoutResponse, MarketplaceReviewDecisionResponse } from '../../../../contracts/v1/marketplace';

function validated(schema, payload) {
  const result = schema.safeParse(payload);
  if (result.success) return result.data;
  const error = new Error('Marketplace returned an invalid response. Try again.');
  error.code = 'INVALID_RESPONSE';
  throw error;
}

/**
 * Marketplace Service — Typed client adapter for QuizFocus Marketplace endpoints
 * Conforms to contracts/marketplace-api.v1.json
 */

export class MarketplaceService {
  constructor(apiClient = null) {
    this.client = apiClient;
  }

  async getClient() {
    if (this.client) return this.client;
    try {
      const mod = await import('../api/axios');
      this.client = mod.default || mod;
      return this.client;
    } catch {
      return null;
    }
  }

  async fetchCatalog(query = {}, options = {}) {
    const params = new URLSearchParams();
    if (query.q) params.set('q', query.q);
    if (query.category && query.category !== 'All') params.set('category', query.category);
    if (query.tags) params.set('tags', query.tags);
    if (query.priceMin !== undefined) params.set('priceMin', String(query.priceMin));
    if (query.priceMax !== undefined) params.set('priceMax', String(query.priceMax));
    if (query.currency) params.set('currency', query.currency);
    if (query.page) params.set('page', String(query.page));
    if (query.limit) params.set('limit', String(query.limit));
    if (query.sortBy) params.set('sortBy', query.sortBy);
    if (query.sortOrder) params.set('sortOrder', query.sortOrder);
    if (query.contentType) params.set('contentType', query.contentType);
    if (query.priceType) params.set('priceType', query.priceType);
    if (query.subject) params.set('subject', query.subject);
    if (query.difficulty) params.set('difficulty', query.difficulty);
    if (query.creator) params.set('creator', query.creator);
    if (query.sellerId) params.set('sellerId', query.sellerId);

    if (options.signal && options.signal.aborted) {
      const err = new Error('Request aborted');
      err.name = 'AbortError';
      throw err;
    }

    try {
      const client = await this.getClient();
      if (!client) throw new Error('Marketplace client is unavailable');
      const response = await client.get('/marketplace/catalog', {
        params,
        signal: options.signal,
      });
      return {
        ...validated(MarketplaceCatalogResponse, response.data),
        queryString: params.toString(),
      };
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw this.normalizeError(error);
    }
  }

  async myListings(query = {}) {
    const client = await this.getClient();
    return (await client.get('/marketplace/creator/listings', { params: query })).data.data.items;
  }

  async myListingsPage(query = {}, options = {}) {
    const client = await this.getClient();
    return (await client.get('/marketplace/creator/listings', { params: query, signal: options.signal })).data.data;
  }

  async getOwnedListing(id, options = {}) {
    const client = await this.getClient();
    return validated(MarketplaceReviewDecisionResponse, (await client.get(`/marketplace/creator/listings/${encodeURIComponent(id)}`,
      { signal: options.signal })).data).data.listing;
  }

  async deleteDraft(id, expectedVersion) {
    const client = await this.getClient();
    return (await client.delete(`/marketplace/listings/${id}`, { data: { expectedVersion } })).data.data;
  }

  async sellerIdentity() {
    const client = await this.getClient();
    return (await client.get('/marketplace/seller/profile')).data.data.profile;
  }

  async updateSellerIdentity(payload) {
    const client = await this.getClient();
    return (await client.put('/marketplace/seller/profile', payload)).data.data.profile;
  }

  async getListingAccess(id, options = {}) {
    const client = await this.getClient();
    return (await client.get(`/marketplace/listings/${id}/access`, { signal: options.signal })).data.data;
  }

  async claimFreeListing(id, options = {}) {
    const client = await this.getClient();
    return (await client.post(`/marketplace/listings/${id}/claim`, undefined, { signal: options.signal })).data.data;
  }

  async personalizedPreview(id, options = {}) {
    const client = await this.getClient();
    return (await client.get(`/marketplace/listings/${id}/preview`, { signal: options.signal })).data.data.previews;
  }

  async recordPreviewOpened(id) {
    const client = await this.getClient();
    await client.post(`/marketplace/listings/${encodeURIComponent(id)}/preview-opened`);
  }

  async assetAccess(id, download = false, listingId, options = {}) {
    const client = await this.getClient();
    return (await client.get(`/media/assets/${id}/access`, {
      params: { ...(download ? { download: '1' } : {}), ...(listingId ? { listingId } : {}) },
      signal: options.signal,
    })).data.data;
  }

  async commerceConfig(options = {}) {
    const client = await this.getClient();
    return (await client.get('/marketplace/config', { signal: options.signal })).data.data;
  }

  async reconcileMyOrder(orderId, listingId, options = {}) {
    const client = await this.getClient();
    return validated(MarketplaceOrderResponse, (await client.post(`/marketplace/orders/${encodeURIComponent(orderId)}/reconcile`, { listingId },
      { signal: options.signal })).data).data.order;
  }

  async startCheckout(listingId, options = {}) {
    const client = await this.getClient();
    const key = globalThis.crypto?.randomUUID?.();
    if (!key) throw new Error('Secure checkout requires a modern browser');
    const order = validated(MarketplaceOrderResponse, (await client.post('/marketplace/orders', { listingId }, { headers: { 'Idempotency-Key': key }, signal: options.signal })).data).data.order;
    options.signal?.throwIfAborted();
    return validated(MarketplaceCheckoutResponse, (await client.post('/marketplace/checkout', { orderId: order.orderId }, { signal: options.signal })).data).data;
  }

  async purchaseHistory(options = {}) {
    const client = await this.getClient();
    return (await client.get('/marketplace/orders/my', { signal: options.signal })).data.data.orders;
  }

  async receipt(orderId, options = {}) {
    const client = await this.getClient();
    return (await client.get(`/marketplace/orders/${orderId}/receipt`, { signal: options.signal })).data.data.receipt;
  }

  async sellerEarnings() {
    const client = await this.getClient();
    return (await client.get('/marketplace/seller/earnings')).data.data;
  }

  async sellerPayouts() {
    const client = await this.getClient();
    return (await client.get('/marketplace/seller/payouts')).data.data.payouts;
  }

  async sellerOnboarding() {
    const client = await this.getClient();
    return (await client.post('/marketplace/seller/onboarding')).data.data;
  }

  async getRelatedListings(id, options = {}) {
    const client = await this.getClient();
    return (await client.get(`/marketplace/listings/${id}/related`, { signal: options.signal })).data.data.items;
  }

  async createListing(payload) {
    const client = await this.getClient();
    return (await client.post('/marketplace/listings', payload)).data.data.listing;
  }

  async updateListing(id, payload) {
    const client = await this.getClient();
    return (await client.patch(`/marketplace/listings/${id}`, payload)).data.data.listing;
  }

  async transitionListing(id, status, expectedVersion) {
    const client = await this.getClient();
    return (await client.post(`/marketplace/listings/${id}/transition`, { status, expectedVersion })).data.data.listing;
  }

  async myAssets() {
    const client = await this.getClient();
    return (await client.get('/media/educational-assets')).data.data.items;
  }

  async assetStatus(id) {
    const client = await this.getClient();
    return (await client.get(`/media/assets/${id}/status`)).data.data.asset;
  }

  async setResourceLibraryMembership(id, hidden) {
    const client = await this.getClient();
    const result = hidden ? await client.delete(`/media/educational-assets/${encodeURIComponent(id)}/library-entry`)
      : await client.post(`/media/educational-assets/${encodeURIComponent(id)}/library-entry/restore`);
    const data = result.data?.data;
    if (result.data?.success !== true || data?.assetId !== id || data.hidden !== hidden || data.sourcePreserved !== true) throw new Error('Invalid resource library response');
    return data;
  }

  async retryAsset(id) {
    const client = await this.getClient();
    return (await client.post(`/media/assets/${id}/retry`)).data.data;
  }

  async uploadAsset(file, onProgress, signal) {
    const client = await this.getClient();
    const mime = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      csv: 'text/csv', json: 'application/json' }[file.name.split('.').pop().toLowerCase()];
    if (!mime || !file.size || file.size > 52428800) throw new Error('Choose a PDF, XLSX, CSV, or JSON file up to 50 MB');
    const initiated = (await client.post('/media/assets/initiate', { filename: file.name, mimeType: mime,
      fileSize: file.size, purpose: 'educational-resource' }, { signal })).data.data;
    const url = initiated.uploadUrl.split('?')[0].replace(/^\/api\/v1/, '');
    const uploaded = (await client.post(url, file, { signal, headers: { 'Content-Type': mime,
      'x-upload-token': initiated.uploadToken }, onUploadProgress: onProgress })).data.data;
    return uploaded;
  }

  async getListingDetails(listingId, options = {}) {
    if (options.signal && options.signal.aborted) {
      const err = new Error('Request aborted');
      err.name = 'AbortError';
      throw err;
    }
    const client = await this.getClient();
    if (!client) throw new Error('Client not configured');
    try {
      const response = await client.get(`/marketplace/listings/${listingId}`, {
        signal: options.signal,
      });
      return validated(MarketplaceDetailsResponse, response.data);
    } catch (error) {
      throw this.normalizeError(error);
    }
  }

  async createOrder(orderPayload, options = {}) {
    if (options.signal && options.signal.aborted) {
      const err = new Error('Request aborted');
      err.name = 'AbortError';
      throw err;
    }
    const client = await this.getClient();
    if (!client) throw new Error('Client not configured');
    try {
      const response = await client.post('/marketplace/orders', orderPayload, {
        signal: options.signal,
        headers: options.headers,
      });
      return validated(MarketplaceOrderResponse, response.data);
    } catch (error) {
      throw this.normalizeError(error);
    }
  }

  async checkout(checkoutPayload, options = {}) {
    if (options.signal && options.signal.aborted) {
      const err = new Error('Request aborted');
      err.name = 'AbortError';
      throw err;
    }
    const client = await this.getClient();
    if (!client) throw new Error('Client not configured');
    try {
      const response = await client.post('/marketplace/checkout', checkoutPayload, {
        signal: options.signal,
        headers: options.headers,
      });
      return validated(MarketplaceCheckoutResponse, response.data);
    } catch (error) {
      throw this.normalizeError(error);
    }
  }

  async getUserEntitlements(query = {}, options = {}) {
    if (options.signal && options.signal.aborted) {
      const err = new Error('Request aborted');
      err.name = 'AbortError';
      throw err;
    }
    const params = new URLSearchParams();
    if (query.status) params.set('status', query.status);
    if (query.page) params.set('page', String(query.page));
    if (query.limit) params.set('limit', String(query.limit));

    try {
      const client = await this.getClient();
      if (!client) {
        throw new Error('Marketplace client is unavailable');
      }
      const response = await client.get('/marketplace/entitlements', {
        params,
        signal: options.signal,
      });
      return validated(MarketplaceEntitlementsResponse, response.data);
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw this.normalizeError(error);
    }
  }

  normalizeError(error) {
    if (error.name === 'AbortError') return error;
    if (error.status === 0 || error.code === 'ECONNREFUSED' || error.message?.includes('timeout')) {
      const netErr = new Error('Network timeout connecting to marketplace service');
      netErr.code = 'NETWORK_ERROR';
      netErr.status = 0;
      return netErr;
    }
    if (error.response?.status === 429 || error.status === 429) {
      const rlErr = new Error('Too Many Requests');
      rlErr.code = 'RATE_LIMITED';
      rlErr.status = 429;
      rlErr.retryAfter = Number(error.response?.headers?.['retry-after'] || error.retryAfter || 60);
      return rlErr;
    }
    if (error.response?.status === 500 || error.status === 500) {
      const srvErr = new Error('Internal Server Error');
      srvErr.code = 'SERVER_ERROR';
      srvErr.status = 500;
      return srvErr;
    }
    if (error.response?.status === 404 || error.status === 404) {
      const notFoundErr = new Error(error.response?.data?.message || 'Listing not found');
      notFoundErr.code = 'NOT_FOUND';
      notFoundErr.status = 404;
      return notFoundErr;
    }
    return error;
  }
}

export const marketplaceService = new MarketplaceService();
export default marketplaceService;
