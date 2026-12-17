import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MarketplaceSourcePreparationRequest, MarketplaceSourcePreparationSnapshot } from '../v1/marketplace-source-preparation.js';
test('source preparation contracts require exact ordered versions and reject unowned/mismatched copied content', () => {
  const id = 'a'.repeat(24), sourceId = 'b'.repeat(24), hash = 'c'.repeat(64), at = '2026-11-30T00:00:00.000Z';
  const source = { contentType: 'quiz', contentId: sourceId, expectedUpdatedAt: at };
  const request = { schemaVersion: 1, expectedVersion: 0, sources: [source] };
  assert.equal(MarketplaceSourcePreparationRequest.safeParse(request).success, true);
  for (const change of [{ sources: [source, source] }, { expectedVersion: -1 }, { sellerId: id }, { sources: [{ ...source, sourcePath: '/private' }] }])
    assert.equal(MarketplaceSourcePreparationRequest.safeParse({ ...request, ...change }).success, false);
  const release = { schemaVersion: 1, id: hash.slice(0, 24), hash, ownerId: id, quizId: sourceId,
    sourceUpdatedAt: at, createdAt: at, questionCount: 1, mediaBinding: 'live_media_references' };
  const snapshot = { schemaVersion: 1, scope: 'review_preparation', listingId: id, sellerId: id, listingVersion: 0,
    listingRevision: 1, listingFingerprint: hash, sources: [{ contentType: 'quiz', contentId: sourceId, release }] };
  assert.equal(MarketplaceSourcePreparationSnapshot.safeParse(snapshot).success, true);
  for (const value of [{ ...snapshot, questions: [] }, { ...snapshot, scope: 'purchase_license' },
    { ...snapshot, sources: [{ contentType: 'quiz', contentId: sourceId, release: { ...release, ownerId: sourceId } }] }])
    assert.equal(MarketplaceSourcePreparationSnapshot.safeParse(value).success, false);
});
