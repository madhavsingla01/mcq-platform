/** Exercise the running gateway without credentials, purchases or engagement writes. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { SAMPLE_BATCH } from './content.mjs';
import { MarketplaceCatalogResponse, MarketplaceDetailsResponse } from '../../contracts/dist/v1/marketplace.js';

const inventory = JSON.parse(await readFile(new URL(`../../.runtime/${SAMPLE_BATCH}/verification-report.json`, import.meta.url), 'utf8'));
assert.equal(inventory.batch, SAMPLE_BATCH);
assert.ok(Date.now() - Date.parse(inventory.verifiedAt) < 3600000, 'Run database verification first.');

const base = 'http://127.0.0.1:5000/api/v1/marketplace';
async function get(route) {
  const response = await fetch(`${base}${route}`, { signal: AbortSignal.timeout(10000) });
  assert.equal(response.status, 200, route);
  const body = await response.json();
  assert.equal(body.success, true);
  const schema = route.startsWith('/catalog?') ? MarketplaceCatalogResponse : MarketplaceDetailsResponse;
  const checked = schema.safeParse(body);
  assert.ok(checked.success, JSON.stringify(checked.error?.issues));
  return body.data;
}
function assertRedacted(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    assert.ok(!['correctAnswer', 'isCorrect', 'explanation', 'filePath', 'sourcePath', 'uploadToken'].includes(key), `Public preview leaked ${key}`);
    assertRedacted(child);
  }
}
const query = `tags=${encodeURIComponent(SAMPLE_BATCH)}&limit=48`;
const catalog = await get(`/catalog?${query}`);
const published = inventory.publishedListings;
assert.equal(catalog.pagination.total, published.length);
assert.equal(catalog.items.length, published.length);
assert.deepEqual(catalog.items.map(item => item.title).sort(), published.map(item => item.title).sort());
const filters = {};
for (const [format, expected] of Object.entries({
  mcq: published.filter(item => item.contentType === 'quiz' || item.assetKind === 'json').length,
  pdf: published.filter(item => item.assetKind === 'pdf').length,
  spreadsheet: published.filter(item => ['xlsx', 'csv'].includes(item.assetKind)).length,
  bundle: published.filter(item => item.contentType === 'bundle').length,
})) {
  const result = await get(`/catalog?${query}&contentType=${format}`);
  assert.equal(result.pagination.total, expected, format);
  assert.equal(result.items.length, expected);
  filters[format] = expected;
}
let previews = 0;
for (const item of catalog.items) {
  const { listing } = await get(`/listings/${item.listingId}`);
  assert.equal(listing.title, item.title);
  assert.equal(listing.shareable, true);
  assert.ok(listing.contents.length > 0);
  assert.equal(listing.previews.length, listing.contents.length);
  assertRedacted(listing.previews);
  for (const preview of listing.previews) {
    assert.ok(preview.preview);
    if (preview.contentType === 'quiz') {
      assert.equal(preview.preview.length, 3);
      assert.ok(preview.preview.every(question => question.answerRedacted === true));
    }
    previews++;
  }
}
for (const listing of inventory.privateListings) {
  const response = await fetch(`${base}/listings/${listing.listingId}`, { signal: AbortSignal.timeout(10000) });
  assert.equal(response.status, 404, `Anonymous access must hide ${listing.status} samples`);
}
const report = { batch: SAMPLE_BATCH, published: published.length, filters, verifiedPreviews: previews,
  privateStatusesHidden: inventory.privateListings.map(item => item.status), verifiedAt: new Date().toISOString() };
await writeFile(new URL(`../../.runtime/${SAMPLE_BATCH}/public-verification-report.json`, import.meta.url), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
