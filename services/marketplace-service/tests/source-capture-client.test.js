import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { captureListingSource, mediaPreparationKey } from '../dist/services/source-capture-client.js';

test('source capture client bounds responses and credentials to the exact owner/source/version and fixed service origin', async t => {
  const ownerId = 'a'.repeat(24), contentId = 'b'.repeat(24), hash = 'c'.repeat(64), at = '2026-11-30T00:00:00.000Z';
  const source = { contentType: 'quiz', contentId, expectedUpdatedAt: at }, token = 'opaque-first-party-session';
  const manifest = { schemaVersion: 1, id: hash.slice(0, 24), hash, ownerId, quizId: contentId,
    sourceUpdatedAt: at, createdAt: at, questionCount: 1, mediaBinding: 'live_media_references' };
  let reply = { success: true, data: manifest }, status = 201, raw, calls = 0, redirectHits = 0;
  const redirect = http.createServer((_req, res) => { redirectHits++; res.end('{}'); });
  await new Promise(resolve => redirect.listen(0, '127.0.0.1', resolve));
  const server = http.createServer(async (req, res) => {
    calls++; assert.equal(req.headers.authorization, `Bearer ${token}`); assert.equal(req.headers.cookie, undefined);
    assert.equal(req.url, `/api/v1/quiz/${contentId}/source-releases`);
    let data = ''; for await (const chunk of req) data += chunk;
    assert.deepEqual(JSON.parse(data), { schemaVersion: 1, expectedUpdatedAt: at });
    res.statusCode = status;
    if (status === 302) res.setHeader('location', `http://127.0.0.1:${redirect.address().port}/stolen`);
    res.setHeader('content-type', 'application/json'); res.end(raw ?? JSON.stringify(reply));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const previous = process.env.QUIZ_SERVICE_URL, origin = `http://127.0.0.1:${server.address().port}`;
  process.env.QUIZ_SERVICE_URL = origin;
  t.after(async () => { previous === undefined ? delete process.env.QUIZ_SERVICE_URL : process.env.QUIZ_SERVICE_URL = previous;
    await new Promise(resolve => server.close(resolve)); await new Promise(resolve => redirect.close(resolve)); });
  assert.deepEqual(await captureListingSource(source, ownerId, token, contentId), { contentType: 'quiz', contentId, release: manifest });
  for (const changed of [{ ownerId: 'd'.repeat(24) }, { quizId: 'd'.repeat(24) }, { sourceUpdatedAt: '2020-01-01T00:00:00.000Z' }, { id: 'd'.repeat(24) }]) {
    reply = { success: true, data: { ...manifest, ...changed } };
    await assert.rejects(captureListingSource(source, ownerId, token, contentId), error => error.statusCode === 502);
  }
  raw = '{'; await assert.rejects(captureListingSource(source, ownerId, token, contentId), error => error.statusCode === 502);
  raw = 'x'.repeat(33000); await assert.rejects(captureListingSource(source, ownerId, token, contentId), error => error.statusCode === 502);
  raw = undefined; status = 302; await assert.rejects(captureListingSource(source, ownerId, token, contentId), error => error.statusCode === 503);
  assert.equal(redirectHits, 0);
  for (const code of [401, 403, 404, 409, 429, 500]) {
    status = code; await assert.rejects(captureListingSource(source, ownerId, token, contentId), error => error.statusCode === (code === 404 ? 403 : code === 500 ? 503 : code));
  }
  const before = calls;
  for (const invalid of [`http://user:secret@127.0.0.1:${server.address().port}`, origin + '/path', origin + '#fragment', 'file:///private']) {
    process.env.QUIZ_SERVICE_URL = invalid;
    await assert.rejects(captureListingSource(source, ownerId, token, contentId), error => error.statusCode === 503);
  }
  assert.equal(calls, before);
  await assert.rejects(captureListingSource({ ...source, contentId: '../private' }, ownerId, token, contentId), error => error.statusCode === 400);
  const media = { contentType: 'educational_resource', contentId: 'fa3b8027-4270-4ee7-b698-3c0cb899e3af', expectedUpdatedAt: at };
  const key = mediaPreparationKey(contentId, media);
  assert.match(key, /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-a[a-f\d]{3}-[a-f\d]{12}$/);
  assert.equal(mediaPreparationKey(contentId, media), key); assert.notEqual(mediaPreparationKey(ownerId, media), key);
});
