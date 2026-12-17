import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { limitAssetAccess } from '../src/middleware/assetAccessLimit.middleware.js';
import { errorHandler } from '../src/middleware/error.middleware.js';
import { closeServer, listenLoopback } from './fixtures.js';

test('asset access is limited per user and asset', async t => {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: req.get('x-test-user') || 'fixture' };
    next();
  });
  app.get('/assets/:id/access', limitAssetAccess, (_req, res) => res.sendStatus(204));
  app.use(errorHandler);
  const server = http.createServer(app);
  const origin = await listenLoopback(server);
  t.after(() => closeServer(server));
  const userId = randomUUID(), assetId = randomUUID();
  const access = (user: string, asset: string) =>
    fetch(`${origin}/assets/${asset}/access`, { headers: { 'x-test-user': user } });
  for (let index = 0; index < 120; index++) assert.equal((await access(userId, assetId)).status, 204);
  const response = await access(userId, assetId);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('RateLimit-Remaining'), '0');
  assert.ok(Number(response.headers.get('Retry-After')) > 0);
  await response.body?.cancel();
  assert.equal((await access(randomUUID(), assetId)).status, 204);
  assert.equal((await access(userId, randomUUID())).status, 204);
});
