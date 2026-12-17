import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';
process.env.PORT = '5015';
process.env.CLIENT_URL = 'http://localhost:5173,http://localhost:3000';
process.env.JWT_SECRET = 'quizfocus-local-development-secret-minimum-32-bytes-long';

const { app } = await import('../dist/server.js');

const VALID_TOKEN = jwt.sign(
  {
    id: '507f1f77bcf86cd799439011',
    role: 'creator',
    exp: Math.floor(Date.now() / 1000) + 3600,
  },
  process.env.JWT_SECRET,
  { algorithm: 'HS256' }
);

describe('Analytics Service — Health Probes and Server Lifecycle', () => {
  let testServer;
  let baseUrl;

  before(async () => {
    testServer = http.createServer(app);
    await new Promise((resolve) => testServer.listen(0, resolve));
    const { port } = testServer.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (testServer) {
      await new Promise((resolve) => testServer.close(resolve));
    }
  });

  it('GET / returns HTTP 200 with service descriptor and health path', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.service, 'analytics-service');
    assert.equal(data.health, '/api/v1/health');
    assert.match(data.message, /QuizFocus Analytics Service/);
  });

  it('reports process liveness and unavailable database readiness separately', async () => {
    const live = await fetch(`${baseUrl}/livez`);
    assert.equal(live.status, 200);
    assert.equal((await live.json()).service, 'analytics-service');

    for (const path of [
      '/health', '/ready', '/readyz', '/api/v1/health', '/api/v1/ready',
      '/api/v1/readyz', '/api/v1/analytics/health', '/api/v1/analytics/ready',
    ]) {
      const response = await fetch(baseUrl + path);
      assert.equal(response.status, 503, path);
      const body = await response.json();
      assert.equal(body.service, 'analytics-service');
      assert.equal(body.status, 'unavailable');
      assert.equal(body.ready, false);
    }
  });

  it('unauthenticated GET /api/v1/analytics/overview returns HTTP 401 (T1-ANA-05 compliance)', async () => {
    const res = await fetch(`${baseUrl}/api/v1/analytics/overview`);
    assert.equal(res.status, 401);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.message, /Not authenticated/);
  });

  it('GET /unknown-route returns 404 via notFoundHandler', async () => {
    const res = await fetch(`${baseUrl}/nonexistent-path-for-testing`);
    assert.equal(res.status, 404);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.equal(data.message, 'Route not found');
  });

  it('rejects JSON payloads larger than 1MB with HTTP 413 (T2-BND-18 compliance)', async () => {
    const largePayload = JSON.stringify({ data: 'a'.repeat(1024 * 1024 + 100) });
    const res = await fetch(`${baseUrl}/api/v1/analytics/events/ingest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authorization: `Bearer ${VALID_TOKEN}`,
      },
      body: largePayload,
    });
    assert.equal(res.status, 413);
  });
});
