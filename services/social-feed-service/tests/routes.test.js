import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.PORT = '5010';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/social-route-tests';
process.env.JWT_SECRET = 'social-route-tests-secret-value-at-least-32-bytes';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.MAX_FILE_SIZE_GUEST = '20480';
process.env.MAX_FILE_SIZE_AUTH = '10485760';
process.env.MAX_IMPORT_ROWS = '10000';
process.env.CACHE_DEFAULT_TTL_MS = '30000';

const { default: router } = await import('../src/routes/social.routes.js');
const paths = router.stack
  .filter((layer) => layer.route)
  .map((layer) => layer.route.path);

test('feed/profile service owns feed, profile, relationship, report, and notification routes', () => {
  assert.deepEqual(paths, [
    '/challenges-overview',
    '/feed',
    '/explore',
    '/profile/:username',
    '/users/:username/access',
    '/users/:username/quizzes',
    '/users/:username/activity',
    '/users/:username/followers',
    '/users/:username/following',
    '/users/:username/follow',
    '/users/:username/follow',
    '/users/:username/block',
    '/users/:username/block',
    '/blocks',
    '/reports',
    '/notifications',
    '/notifications/unread-count',
    '/notifications/read-all',
    '/notifications/:id/read',
  ]);
  const blockRoutes = router.stack.filter(layer => layer.route?.path === '/users/:username/block');
  assert.deepEqual(blockRoutes.flatMap(layer => Object.keys(layer.route.methods)), ['post', 'delete']);
  const listBlocks = router.stack.find(layer => layer.route?.path === '/blocks');
  assert.equal(listBlocks.route.methods.get, true);
});
