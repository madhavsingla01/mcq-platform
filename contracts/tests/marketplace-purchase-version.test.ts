import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MarketplacePurchaseSnapshot, MarketplaceLicenseBinding } from '../v1/marketplace-version.js';

const snapshot = { schemaVersion: 1, listingId: '111111111111111111111111', sellerId: '222222222222222222222222', listingRevision: 2,
  title: 'Practice resource', description: '', amountMinor: 0, currency: 'INR', licenseType: 'team', allowDownload: true, allowReuse: false,
  sourceBinding: 'live_source_references', contents: [{ contentType: 'quiz', contentId: '333333333333333333333333' }] };
test('purchase records strictly bind terms and references without claiming frozen source content or accepting copied questions', () => {
  assert.equal(MarketplacePurchaseSnapshot.safeParse(snapshot).success, true);
  for (const value of [{ ...snapshot, questions: [] }, { ...snapshot, sourceBinding: 'immutable_quiz_release' }, { ...snapshot, amountMinor: 1.5 },
    { ...snapshot, contents: [...snapshot.contents, ...snapshot.contents] }, { ...snapshot, contents: [{ contentType: 'educational_resource', contentId: snapshot.listingId }] }]) {
    assert.equal(MarketplacePurchaseSnapshot.safeParse(value).success, false);
  }
  const binding = { versionId: snapshot.listingId, hash: 'a'.repeat(64), allowDownload: true, allowReuse: false, contents: snapshot.contents };
  assert.equal(MarketplaceLicenseBinding.safeParse(binding).success, true);
  assert.equal(MarketplaceLicenseBinding.safeParse({ ...binding, hash: '' }).success, false);
  assert.equal(MarketplaceLicenseBinding.safeParse({ ...binding, allowDownload: 'true' }).success, false);
});
