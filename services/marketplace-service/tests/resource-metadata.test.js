import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MarketplaceDetailsResponse } from '@quizfocus/contracts/v1/marketplace.js';
import { publicResourceCounts } from '../dist/services/resource-metadata.service.js';

test('nullable media metadata produces a valid public PDF details response', () => {
  const counts = publicResourceCounts({ pageCount: 1, sheetCount: null, rowCount: null, columnCount: null,
    questionCount: null, availableMedia: 0 });
  assert.deepEqual(counts, { pageCount: 1, availableMedia: 0 });
  const payload = { success: true, data: { listing: { listingId: '111111111111111111111111', title: 'PDF', price: 0, currency: 'USD',
    contents: [{ contentType: 'educational_resource', title: 'guide.pdf', ...counts }],
    previews: [{ contentType: 'educational_resource', metadata: counts, preview: { pdf: { pages: [
      { pageNumber: 1, textSnippet: 'Study notes', watermark: 'Preview' },
    ] } } }],
  } } };
  assert.equal(MarketplaceDetailsResponse.safeParse(payload).success, true);
});

test('resource counts retain zero, support legacy question totals and reject invalid values', () => {
  assert.deepEqual(publicResourceCounts({ questionCount: 0, totalQuestions: 3 }), { questionCount: 0 });
  assert.deepEqual(publicResourceCounts({ questionCount: null, totalQuestions: 3, rowCount: -1,
    columnCount: 1.5, pageCount: '1', sheetCount: Infinity, sourcePath: 'private' }), { questionCount: 3 });
  for (const value of [null, undefined, [], 'invalid']) assert.deepEqual(publicResourceCounts(value), {});
});
