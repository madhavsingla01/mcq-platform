import assert from 'node:assert/strict';
import { once } from 'node:events';
import net from 'node:net';
import test from 'node:test';

process.env.NODE_ENV = 'test';
process.env.PORT = '5010';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.CORS_ALLOWED_ORIGINS = process.env.CLIENT_URL;
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/social-routing-test';
process.env.JWT_SECRET = 'social-routing-test-secret-at-least-32-bytes';
process.env.MAX_FILE_SIZE_GUEST = '20480';
process.env.MAX_FILE_SIZE_AUTH = '10485760';
process.env.MAX_IMPORT_ROWS = '10000';
process.env.CACHE_DEFAULT_TTL_MS = '30000';

const { createSocialServiceApp } = await import('../packages/social-core/src/serviceApp.js');
const [feedRoutes, interactionRoutes, commentRoutes] = await Promise.all([
  import('../services/social-feed-service/src/routes/social.routes.js'),
  import('../services/social-interactions-service/src/routes/social.routes.js'),
  import('../services/social-comments-service/src/routes/social.routes.js'),
]);

async function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

function origin(server) {
  return `http://127.0.0.1:${server.address().port}`;
}

async function unusedPort() {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('gateway dispatches to all three Social apps and rejects unknown Social paths', async t => {
  const feed = await listen(createSocialServiceApp('social-feed-service', feedRoutes.default));
  const interactions = await listen(createSocialServiceApp('social-interactions-service', interactionRoutes.default));
  const comments = await listen(createSocialServiceApp('social-comments-service', commentRoutes.default));
  for (const server of [feed, interactions, comments]) {
    t.after(() => new Promise(resolve => server.close(resolve)));
  }

  const stub = origin(feed);
  for (const key of [
    'AUTH_SERVICE_URL', 'QUIZ_SERVICE_URL', 'PARSER_SERVICE_URL', 'ATTEMPT_SERVICE_URL',
    'MESSAGE_SERVICE_URL', 'MEDIA_SERVICE_URL', 'ADMIN_SERVICE_URL', 'CHALLENGE_SERVICE_URL',
    'MARKETPLACE_SERVICE_URL', 'AI_INTEGRATION_SERVICE_URL', 'ANALYTICS_SERVICE_URL',
  ]) process.env[key] = stub;
  process.env.SOCIAL_FEED_SERVICE_URL = origin(feed);
  process.env.SOCIAL_INTERACTIONS_SERVICE_URL = origin(interactions);
  process.env.SOCIAL_COMMENTS_SERVICE_URL = origin(comments);
  process.env.PORT = String(await unusedPort());

  const { server: gateway } = await import('../services/api-gateway/dist/server.js?social-split-http');
  t.after(() => new Promise(resolve => gateway.close(resolve)));
  if (!gateway.listening) await once(gateway, 'listening');
  const base = origin(gateway);

  for (const [path, expected, method = 'GET'] of [
    ['/api/v1/social/notifications', 401],
    ['/api/v1/social/blocks', 401],
    ['/api/v1/social/users/alex/block', 401, 'POST'],
    ['/api/v1/social/users/alex/block', 401, 'DELETE'],
    ['/api/v1/social/bookmarks', 401],
    ['/api/v1/social/quizzes/not-an-id/comments', 400],
    ['/api/v1/social/no-such-route', 404],
  ]) {
    const response = await fetch(base + path, { method });
    assert.equal(response.status, expected, path);
    assert.equal((await response.json()).success, false, path);
  }
});
