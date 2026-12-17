import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SellerStoreFields, SellerStoreUpdateRequest, PublicSellerStoreResponse, SellerCenterResponse } from '../v1/seller-store.js';

const fields = { name: 'Learning store', description: '', logoAssetId: null, bannerAssetId: null, categories: [], featuredListingIds: [],
  supportEmail: null, supportUrl: null, policies: { about: '', refunds: '', support: '' }, isPublished: false };
test('store update contracts reject approval, URL and private identity injection and bound featured products', () => {
  assert.equal(SellerStoreUpdateRequest.safeParse({ expectedVersion: 0, fields }).success, true);
  for (const key of ['slug', 'userId', 'sellerAccountId', 'approvedSeller', 'bankAccount', 'legalName', 'logoUrl']) {
    assert.equal(SellerStoreFields.safeParse({ ...fields, [key]: 'injected' }).success, false);
  }
  assert.equal(SellerStoreFields.safeParse({ ...fields, categories: ['Math', 'math'] }).success, false);
  assert.equal(SellerStoreFields.safeParse({ ...fields, featuredListingIds: Array(13).fill('111111111111111111111111') }).success, false);
  assert.equal(SellerStoreFields.safeParse({ ...fields, supportUrl: 'javascript:alert(1)' }).success, false);
  assert.equal(SellerStoreFields.safeParse({ ...fields, supportUrl: 'https://secret@example.com' }).success, false);
});
test('public store contracts reject legal and payment metadata and overview never invents a payout balance', () => {
  const store = { storeId: '111111111111111111111111', sellerId: '222222222222222222222222', name: fields.name, slug: 'learning-store',
    description: '', logoUrl: null, bannerUrl: null, categories: [], featuredListingIds: [], supportEmail: null, supportUrl: null, policies: fields.policies, approvedSeller: true };
  assert.equal(PublicSellerStoreResponse.safeParse({ success: true, data: { store } }).success, true);
  assert.equal(PublicSellerStoreResponse.safeParse({ success: true, data: { store: { ...store, legalName: 'private' } } }).success, false);
  const finance = SellerCenterResponse.shape.data.shape.finance;
  const pending = { mode: 'test', currencies: [{ currency: 'INR', grossSalesMinor: 10000, fullRefundsMinor: 0 }], netEarningsMinor: null, pendingPayoutsMinor: null, status: 'ledger_pending' };
  assert.equal(finance.safeParse(pending).success, true);
  assert.equal(finance.safeParse({ ...pending, pendingPayoutsMinor: 10000 }).success, false);
});
