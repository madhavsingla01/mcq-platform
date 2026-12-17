import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { once } from 'node:events';
import { assertMarketplacePermission, assertMarketplaceCaseNotice } from '../dist/services/reviewer-permissions.service.js';
import { errorHandler } from '../dist/middleware/error.middleware.js';

test('review permission delegation rejects mismatched identities, redirects and malformed responses', async t => {
  const actorId = '0123456789abcdef01234567';
  let mode = 'allow', calls = 0;
  const authority = http.createServer((req, res) => {
    calls++;
    assert.equal(req.url, '/api/v1/admin/session');
    assert.equal(req.headers.authorization, 'Bearer test-session');
    if (mode === 'redirect') { res.writeHead(302, { Location: 'http://127.0.0.1:1/' }); return res.end(); }
    if (mode === 'denied' || mode === 'expired' || mode === 'unavailable') {
      res.writeHead(mode === 'denied' ? 403 : mode === 'expired' ? 401 : 503); return res.end('{}');
    }
    if (mode === 'oversized') return res.end(' '.repeat(17000));
    if (mode === 'malformed') return res.end('<html>Not JSON</html>');
    res.end(JSON.stringify({ success: true, data: {
      actorId: mode === 'other_actor' ? 'abcdef0123456789abcdef01' : actorId,
      permissions: mode === 'wrong_scope' ? ['manage_users'] : mode === 'wildcard' ? ['*'] : ['manage_content'],
    } }));
  });
  authority.listen(0, '127.0.0.1'); await once(authority, 'listening');
  const original = process.env.ADMIN_SERVICE_URL;
  process.env.ADMIN_SERVICE_URL = `http://127.0.0.1:${authority.address().port}`;
  const app = express();
  app.use((req, _res, next) => { req.user = { id: actorId, role: 'user' }; next(); });
  app.get('/review', (req, res, next) => { void assertMarketplacePermission(req, 'manage_content').then(() => res.sendStatus(204), next); });
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => {
    if (original === undefined) delete process.env.ADMIN_SERVICE_URL; else process.env.ADMIN_SERVICE_URL = original;
    await Promise.all([new Promise(resolve => server.close(resolve)), new Promise(resolve => authority.close(resolve))]);
  });
  for (const [state, status] of [['allow',204], ['wrong_scope',403], ['wildcard',403], ['other_actor',502],
    ['denied',403], ['expired',401], ['unavailable',503], ['redirect',503], ['oversized',502], ['malformed',503]]) {
    mode = state;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/review`, { headers: { Authorization: 'Bearer test-session' } });
    await response.text(); assert.equal(response.status, status, state);
  }
  const previousCalls = calls;
  process.env.ADMIN_SERVICE_URL += '/unexpected-path';
  const invalid = await fetch(`http://127.0.0.1:${server.address().port}/review`, { headers: { Authorization: 'Bearer test-session' } });
  await invalid.text(); assert.equal(invalid.status, 503); assert.equal(calls, previousCalls);
});

test('case notices require a matching saved Admin handoff even for a global administrator', async t => {
  const listingId = '0123456789abcdef01234567', caseId = 'abcdef0123456789abcdef01';
  const notice = { eventId: '01234567-89ab-4def-8123-456789abcdef', caseId, decision: 'appeal_accepted', notes: 'Evidence accepted' };
  let mode = 'match';
  const authority = http.createServer((req, res) => {
    assert.equal(req.url, `/api/v1/admin/marketplace/reports/${caseId}/notice-proof`);
    if (mode === 'missing') { res.writeHead(404); res.end('{}'); return; }
    if (mode === 'unavailable') { res.writeHead(503); res.end('{}'); return; }
    res.end(JSON.stringify({ success: true, data: { listingId: mode === 'other_listing' ? caseId : listingId,
      notice: { ...notice, ...(mode === 'other_notes' ? { notes: 'Invented outcome' } : {}) } } }));
  });
  authority.listen(0, '127.0.0.1'); await once(authority, 'listening');
  process.env.ADMIN_SERVICE_URL = `http://127.0.0.1:${authority.address().port}`;
  const app = express(); app.use((req, _res, next) => { req.user = { id: listingId, role: 'admin' }; next(); });
  app.get('/notice', (req, res, next) => { void assertMarketplaceCaseNotice(req, listingId, notice).then(() => res.sendStatus(204), next); }); app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => Promise.all([new Promise(resolve => server.close(resolve)), new Promise(resolve => authority.close(resolve))]));
  for (const [state, status] of [['match', 204], ['missing', 403], ['other_listing', 403], ['other_notes', 403], ['unavailable', 503]]) {
    mode = state; const response = await fetch(`http://127.0.0.1:${server.address().port}/notice`, { headers: { Authorization: 'Bearer test-session' } });
    await response.text(); assert.equal(response.status, status, state);
  }
});
