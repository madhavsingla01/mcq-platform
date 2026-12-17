import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import express from 'express';
import mongoose from 'mongoose';

const database = 'mcq_admin_cases_' + randomUUID().replaceAll('-', '');
Object.assign(process.env, { NODE_ENV: 'test', PORT: '5008', MONGO_URI: `mongodb://127.0.0.1:27017/${database}`,
  AUTH_MONGO_URI: `mongodb://127.0.0.1:27017/${database}`, QUIZ_MONGO_URI: `mongodb://127.0.0.1:27017/${database}`, ATTEMPT_MONGO_URI: `mongodb://127.0.0.1:27017/${database}`,
  JWT_SECRET: 'marketplace-case-unit-session-secret-at-least-32-bytes', CLIENT_URL: 'http://localhost:5173', ADMIN_EMAIL: 'admin@example.com', HEALTH_CHECK_TIMEOUT_MS: '1000' });
for (const [name, port] of Object.entries({ GATEWAY_URL: 5000, AUTH_SERVICE_URL: 5001, QUIZ_SERVICE_URL: 5002, PARSER_SERVICE_URL: 5003,
  ATTEMPT_SERVICE_URL: 5004, MESSAGE_SERVICE_URL: 5006, MEDIA_SERVICE_URL: 5007, CHALLENGE_SERVICE_URL: 5009 })) process.env[name] = `http://127.0.0.1:${port}`;
const handlers = await import('../src/controllers/marketplace-reports.controller.js');
const { errorHandler } = await import('../src/middleware/error.middleware.js');
const { default: Reports } = await import('../src/models/ModerationReport.model.js');
const { reserveReportQuota } = await import('../src/services/marketplace-report-quota.js');

test('case notifications retain a retryable receipt on bad acknowledgement and quota reservation is atomic', async t => {
  await mongoose.connect(process.env.MONGO_URI || '', { serverSelectionTimeoutMS: 2500 });
  assert.equal(mongoose.connection.name, database); assert.match(database, /^mcq_admin_cases_[a-f0-9]{32}$/);
  t.after(async () => { await mongoose.connection.db?.dropDatabase(); await mongoose.disconnect(); });
  await Reports.init();
  const actorId = new mongoose.Types.ObjectId(), listingId = new mongoose.Types.ObjectId(), notifications: unknown[] = [];
  let mode = 'bad-ack';
  const marketplace = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (mode === 'redirect') { res.writeHead(302, { Location: 'http://127.0.0.1:1/untrusted' }); res.end(); return; }
    if (mode === 'oversized') { res.end('x'.repeat(131073)); return; }
    if (req.method === 'POST') { const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8')); notifications.push(data);
      res.end(JSON.stringify(mode === 'bad-ack' ? { success: false } : { success: true, data: { queued: true } })); return; }
    const listing = { listingId: String(listingId), title: 'Private case material', price: 0, currency: 'USD', status: 'published', version: 3, contents: [], previews: [],
      restriction: { state: 'taken_down', category: 'copyright', reason: 'Rights investigation', changedAt: new Date().toISOString() } };
    res.end(JSON.stringify({ success: true, data: { listing: req.url?.endsWith('/context') ? {
      listingId: listing.listingId, title: listing.title, status: listing.status, version: listing.version, restriction: listing.restriction,
    } : listing } }));
  });
  marketplace.listen(0, '127.0.0.1'); await once(marketplace, 'listening'); const address = marketplace.address(); assert.ok(address && typeof address !== 'string');
  process.env.MARKETPLACE_SERVICE_URL = `http://127.0.0.1:${address.port}`;
  t.after(() => new Promise<void>(resolve => marketplace.close(() => resolve())));
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.user = { _id: actorId, username: 'case_participant' }; req.adminUser = { _id: actorId, permissions: ['manage_reports'] }; next(); });
  app.post('/reports', handlers.submitMarketplaceReport); app.post('/reports/:id/decision', handlers.decideMarketplaceReport); app.post('/reports/:id/notify', handlers.retryMarketplaceNotice); app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); const at = server.address(); assert.ok(at && typeof at !== 'string');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const send = async (path: string, body: unknown) => { const response = await fetch(`http://127.0.0.1:${at.port}` + path, { method: 'POST',
    headers: { Authorization: 'Bearer isolated-test-session', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data: unknown = await response.json(); return { status: response.status, data }; };
  const { MarketplaceCaseResponse } = await import('@quizfocus/contracts/v1/marketplace.js');
  const complaint = { listingId: String(listingId), category: 'copyright', reason: 'Investigate original work', description: 'Private supporting evidence' };
  const created = await send('/reports', complaint); assert.equal(created.status, 201);
  const initial = MarketplaceCaseResponse.parse(created.data).data.report;
  const saved = await send('/reports/' + initial.caseId + '/decision', { decision: 'resolve', expectedVersion: initial.version, notes: 'Restrict during investigation' });
  assert.equal(saved.status, 200); const pending = MarketplaceCaseResponse.parse(saved.data).data.report;
  assert.equal(pending.status, 'action_taken'); assert.equal(pending.notificationPending, true);
  assert.equal((await Reports.findById(initial.caseId))?.marketplaceNotice?.decision, 'report_resolved');
  assert.equal((await send('/reports/' + initial.caseId + '/decision', { decision: 'resolve', expectedVersion: pending.version, notes: 'Duplicate decision' })).status, 409);
  mode = 'normal';
  const retried = await send('/reports/' + initial.caseId + '/notify', {});
  assert.equal(retried.status, 200); assert.equal(MarketplaceCaseResponse.parse(retried.data).data.report.notificationPending, false);
  assert.equal((await Reports.findById(initial.caseId))?.marketplaceNotice, null);
  assert.equal(notifications.length, 2); assert.deepEqual(notifications[0], notifications[1]);
  assert.equal((await Reports.findById(initial.caseId))?.marketplaceHistory.length, 2, 'notification retries never create another decision');
  for (const failureMode of ['redirect', 'oversized']) { mode = failureMode; assert.equal((await send('/reports', { ...complaint, category: 'spam' })).status, 503); }
  assert.equal(await Reports.countDocuments({}), 1, 'invalid service responses cannot create another report');
  mode = 'normal';
  const second = MarketplaceCaseResponse.parse((await send('/reports', { ...complaint, category: 'spam' })).data).data.report;
  const racing = await Promise.all(['investigate', 'dismiss'].map(decision => send('/reports/' + second.caseId + '/decision', { decision, expectedVersion: second.version, notes: 'Concurrent case decision' })));
  assert.deepEqual(racing.map(result => result.status).sort(), [200, 409]);
  assert.equal((await Reports.findById(second.caseId))?.marketplaceHistory.length, 2);
  const quotaActor = String(new mongoose.Types.ObjectId());
  const reservations = await Promise.allSettled(Array.from({ length: 20 }, () => reserveReportQuota(quotaActor)));
  assert.equal(reservations.filter(result => result.status === 'fulfilled').length, 10);
  for (const result of reservations) if (result.status === 'rejected') assert.equal(result.reason.statusCode, 429);
});
