import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MediaReleaseSnapshot, MediaReleaseRequest, MediaReleaseCaptureStatus, MediaReleaseStorage } from '../v1/media-source-release.js';

test('media releases bind exact supported source metadata and exclude private paths or invented file bindings', () => {
  const snapshot = { schemaVersion: 1, ownerId: 'a'.repeat(24), assetId: 'c0e1e3e5-0067-4cad-b098-201299f3486c',
    sourceUpdatedAt: '2026-11-25T00:00:00.000Z', kind: 'document', filename: 'practice.pdf', mimeType: 'application/pdf',
    contentHash: 'b'.repeat(64), bytes: 42, byteBinding: 'sealed_original' };
  assert.equal(MediaReleaseSnapshot.safeParse(snapshot).success, true);
  for (const extra of [{ sourcePath: '/private/source.pdf' }, { bytes: 0 }, { bytes: 4.5 }, { filename: '../source.pdf' },
    { kind: 'spreadsheet' }, { mimeType: 'text/html' }, { filename: 'notes.docx' }, { byteBinding: 'live_source' }])
    assert.equal(MediaReleaseSnapshot.safeParse({ ...snapshot, ...extra }).success, false);
  const request = { schemaVersion: 1, expectedUpdatedAt: snapshot.sourceUpdatedAt };
  assert.equal(MediaReleaseRequest.safeParse(request).success, true);
  assert.equal(MediaReleaseRequest.safeParse({ ...request, sourcePath: '/private/file' }).success, false);
  assert.equal(MediaReleaseRequest.safeParse({ ...request, ownerId: snapshot.ownerId }).success, false);
});
test('capture status and preservation allowances cannot claim a missing ready release or invalid storage balance', () => {
  const value = { captureId: 'a'.repeat(24), releaseId: 'b'.repeat(24), state: 'pending', attempts: 0,
    lastFailureCode: '', createdAt: '2026-11-25T00:00:00.000Z', release: null };
  assert.equal(MediaReleaseCaptureStatus.safeParse(value).success, true);
  assert.equal(MediaReleaseCaptureStatus.safeParse({ ...value, state: 'ready' }).success, false);
  assert.equal(MediaReleaseCaptureStatus.safeParse({ ...value, lastFailureCode: '/private/path' }).success, false);
  const storage = { allocatedBytes: 100, allocatedReleases: 2, readyBytes: 50, readyReleases: 1, maximumBytes: 1000, maximumReleases: 10 };
  assert.equal(MediaReleaseStorage.safeParse(storage).success, true);
  assert.equal(MediaReleaseStorage.safeParse({ ...storage, readyBytes: 101 }).success, false);
  assert.equal(MediaReleaseStorage.safeParse({ ...storage, allocatedBytes: -1 }).success, false);
});
