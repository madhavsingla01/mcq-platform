import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { once } from 'node:events';

test('seller verification and listing action routes preserve private context, operation keys and exact callback bytes through Gateway', async t => {
  const seen = [];
  const upstream = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    seen.push({ url: req.url, headers: req.headers, raw: Buffer.concat(chunks) });
    res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"success":true}');
  });
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening');
  const portProbe = http.createServer().listen(0, '127.0.0.1'); await once(portProbe, 'listening');
  const port = portProbe.address().port; await new Promise(resolve => portProbe.close(resolve));
  const keys = ['NODE_ENV', 'PORT', 'CLIENT_URL', 'AUTH_SERVICE_URL', 'QUIZ_SERVICE_URL', 'PARSER_SERVICE_URL', 'ATTEMPT_SERVICE_URL',
    'SOCIAL_FEED_SERVICE_URL', 'SOCIAL_INTERACTIONS_SERVICE_URL', 'SOCIAL_COMMENTS_SERVICE_URL', 'MESSAGE_SERVICE_URL',
    'MEDIA_SERVICE_URL', 'ADMIN_SERVICE_URL', 'CHALLENGE_SERVICE_URL', 'AI_INTEGRATION_SERVICE_URL', 'MARKETPLACE_SERVICE_URL', 'ANALYTICS_SERVICE_URL'];
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  for (const key of keys.filter(key => key.endsWith('_SERVICE_URL'))) process.env[key] = `http://127.0.0.1:${upstream.address().port}`;
  process.env.NODE_ENV = 'test'; process.env.PORT = String(port); process.env.CLIENT_URL = 'http://localhost:5173';
  let gateway;
  t.after(async () => {
    if (gateway) await new Promise(resolve => gateway.close(resolve));
    await new Promise(resolve => upstream.close(resolve));
    for (const [key, value] of previous) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });
  ({ server: gateway } = await import('../dist/server.js?seller-verification-routing'));
  if (!gateway.listening) await once(gateway, 'listening');
  const base = `http://127.0.0.1:${port}/api/v1/marketplace`;
  const raw = Buffer.from('{\n  "event": "verification.updated", "label": "प्रमाण"\n}\r\n');
  let response = await fetch(base + '/webhooks/seller-verification/razorpay', { method: 'POST', body: raw,
    headers: { 'content-type': 'application/json', 'x-provider-signature': 'test-exact-byte-signature' } });
  assert.equal(response.status, 200); await response.text();
  assert.equal(seen[0].url, '/api/v1/marketplace/webhooks/seller-verification/razorpay');
  assert.deepEqual(seen[0].raw, raw); assert.equal(seen[0].headers['x-provider-signature'], 'test-exact-byte-signature');
  const body = JSON.stringify({ expectedVersion: 4, provider: 'razorpay', kind: 'identity' });
  response = await fetch(base + '/seller/verification/sessions', { method: 'POST', body,
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-session', cookie: 'accessToken=test-cookie; csrfToken=test-csrf',
      'x-csrf-token': 'test-csrf', 'idempotency-key': 'test-session-request', origin: 'http://localhost:5173' } });
  assert.equal(response.status, 200); await response.text();
  assert.equal(seen[1].url, '/api/v1/marketplace/seller/verification/sessions'); assert.equal(seen[1].raw.toString(), body);
  assert.equal(seen[1].headers.authorization, 'Bearer test-session'); assert.match(seen[1].headers.cookie, /accessToken=test-cookie/);
  assert.equal(seen[1].headers['x-csrf-token'], 'test-csrf'); assert.equal(seen[1].headers['idempotency-key'], 'test-session-request');
  assert.ok(seen[1].headers['x-request-id']);
  const duplicateBody = JSON.stringify({ expectedVersion: 7 }), operationKey = 'a419b378-8ff5-4ca7-8ab9-03e45fd1165e';
  response = await fetch(base + '/listings/111111111111111111111111/duplicate', { method: 'POST', body: duplicateBody,
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-session', cookie: 'accessToken=test-cookie; csrfToken=test-csrf',
      'x-csrf-token': 'test-csrf', 'idempotency-key': operationKey, origin: 'http://localhost:5173' } });
  assert.equal(response.status, 200); await response.text();
  assert.equal(seen[2].url, '/api/v1/marketplace/listings/111111111111111111111111/duplicate');
  assert.equal(seen[2].raw.toString(), duplicateBody); assert.equal(seen[2].headers['idempotency-key'], operationKey);
  assert.equal(seen[2].headers.authorization, 'Bearer test-session'); assert.equal(seen[2].headers['x-csrf-token'], 'test-csrf');
});
