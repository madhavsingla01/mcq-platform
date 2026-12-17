import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MarketplaceDuplicateRequest, MarketplaceDuplicateKey, MarketplaceDuplicateResponse } from '../v1/marketplace.js';

test('listing duplication accepts only a current revision, UUID operation key and safe result pointer', () => {
  assert.equal(MarketplaceDuplicateRequest.safeParse({ expectedVersion: 7 }).success, true);
  for (const value of [{}, { expectedVersion: -1 }, { expectedVersion: '7' }, { expectedVersion: 7, status: 'published' }, { expectedVersion: 7, sellerId: 'spoof' }]) {
    assert.equal(MarketplaceDuplicateRequest.safeParse(value).success, false);
  }
  assert.equal(MarketplaceDuplicateKey.safeParse('a419b378-8ff5-4ca7-8ab9-03e45fd1165e').success, true);
  assert.equal(MarketplaceDuplicateKey.safeParse('shared-unsafe-key').success, false);
  const result = { listingId: '111111111111111111111111', created: false };
  assert.equal(MarketplaceDuplicateResponse.safeParse({ success: true, data: result }).success, true);
  assert.equal(MarketplaceDuplicateResponse.safeParse({ success: true, data: { ...result, providerAccount: 'private' } }).success, false);
});
