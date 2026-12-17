import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const socialRequire = createRequire(new URL('../../packages/social-core/package.json', import.meta.url));
const authRequire = createRequire(new URL('../../services/auth-service/package.json', import.meta.url));
const socialMongo = socialRequire('mongoose');
const authMongo = authRequire('mongoose');
const express = socialRequire('express');
const jwt = socialRequire('jsonwebtoken');
assert.notEqual(socialMongo, authMongo);
assert.equal(process.env.QUIZFOCUS_DISPOSABLE_VERIFICATION, '1');
process.env.PORT = '5010';
delete process.env.ANALYTICS_INGEST_KEY;

const { default: socialRoutes } = await import('../../services/social-feed-service/src/routes/social.routes.js');
const { default: authRoutes } = await import('../../services/auth-service/dist/routes/auth.routes.js');
const { errorHandler } = await import('../../packages/social-core/src/middleware/error.middleware.js');
const { errorHandler: authErrorHandler } = await import('../../services/auth-service/dist/middleware/error.middleware.js');
const { default: Follow } = await import('../../packages/social-core/src/models/Follow.model.js');
const { default: Block } = await import('../../packages/social-core/src/models/Block.model.js');
const { default: SocialUser } = await import('../../packages/social-core/src/models/User.model.js');
const { default: AuthUser } = await import('../../services/auth-service/dist/models/User.model.js');
const { MongoAccountCleanupStore, runAccountCleanup } = await import('../../services/auth-service/dist/services/account-cleanup.service.js');

for (const [topology, port] of [
  ['standalone', process.env.QUIZ_RELEASE_TEST_STANDALONE_PORT],
  ['replica set', process.env.QUIZ_RELEASE_TEST_REPLICA_PORT],
]) {
  test(`account relationships on ${topology}`, { timeout: 45000 }, async t => {
    assert.match(port ?? '', /^\d{1,5}$/);
    assert.ok(Number(port) > 0 && Number(port) <= 65535);
    const name = `qf_account_relationships_${randomUUID().replaceAll('-', '')}`;
    const uri = `mongodb://127.0.0.1:${port}/${name}?directConnection=true`;
    await socialMongo.connect(uri);
    t.after(async () => {
      try {
        assert.equal(socialMongo.connection.db.databaseName, name);
        await socialMongo.connection.db.dropDatabase();
      } finally {
        await Promise.all([socialMongo.disconnect(), authMongo.disconnect()]);
      }
    });
    await authMongo.connect(uri);
    await Promise.all([Follow.init(), Block.init()]);
    const db = socialMongo.connection.db;
    const app = express();
    app.use(express.json());
    app.use('/social', socialRoutes, errorHandler);
    app.use('/auth', authRoutes, authErrorHandler);
    const server = await new Promise(resolve => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    async function account() {
      const _id = new socialMongo.Types.ObjectId();
      const username = `u_${_id}`;
      await db.collection('users').insertOne({ _id, username, name: 'Relationship fixture', email: `${username}@example.invalid`,
        isActive: true, role: 'user', tokenVersion: 0, followersCount: 0, followingCount: 0 });
      return _id;
    }
    async function request(actor, path, method = 'POST') {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
        method, headers: {
          authorization: 'Bearer ' + jwt.sign({ id: String(actor), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h', algorithm: 'HS256' }),
          'content-type': 'application/json',
        },
        ...(method === 'POST' ? { body: '{}' } : {}), signal: AbortSignal.timeout(12000),
      });
      return { status: response.status, data: await response.json() };
    }
    function pausedFollow(t) {
      const entered = Promise.withResolvers();
      const release = Promise.withResolvers();
      const original = Follow.collection.updateOne;
      let paused = false;
      t.mock.method(Follow.collection, 'updateOne', async function (...args) {
        if (!paused) {
          paused = true;
          entered.resolve();
          await release.promise;
        }
        return original.apply(this, args);
      });
      return { entered: entered.promise, release: release.resolve };
    }
    async function counters(id) {
      const { followersCount, followingCount } = await db.collection('users').findOne({ _id: id });
      return [followersCount, followingCount];
    }

    await t.test('a block racing a follow leaves no reciprocal edges or stale counters', async t => {
      const [actor, target] = await Promise.all([account(), account()]);
      assert.equal((await request(target, `/social/users/${actor}/follow`)).status, 200);
      const pause = pausedFollow(t);
      const follow = request(actor, `/social/users/${target}/follow`);
      await pause.entered;
      const fenceStarted = Promise.withResolvers();
      if (topology === 'replica set') {
        const original = SocialUser.collection.updateOne;
        t.mock.method(SocialUser.collection, 'updateOne', function (...args) {
          fenceStarted.resolve();
          return original.apply(this, args);
        });
      }
      const block = request(target, `/social/users/${actor}/block`);
      try {
        if (topology === 'standalone') assert.equal((await block).status, 200);
        else await fenceStarted.promise;
      } finally { pause.release(); }
      const [followReply, blockReply] = await Promise.all([follow, block]);
      assert.equal(blockReply.status, 200, JSON.stringify(blockReply.data));
      assert.ok((topology === 'standalone' ? [403] : [200, 403]).includes(followReply.status), JSON.stringify(followReply.data));
      assert.equal(await Follow.countDocuments({ follower: { $in: [actor, target] } }), 0);
      assert.deepEqual(await counters(actor), [0, 0]);
      assert.deepEqual(await counters(target), [0, 0]);
      assert.equal((await request(actor, `/social/users/${target}/follow`)).status, 403);
      assert.equal((await request(target, `/social/users/${actor}/block`, 'DELETE')).status, 200);
      assert.equal((await request(actor, `/social/users/${target}/follow`)).status, 200);
      assert.equal((await request(actor, `/social/users/${target}/follow`, 'DELETE')).status, 200);
      assert.deepEqual(await counters(actor), [0, 0]);
      assert.deepEqual(await counters(target), [0, 0]);
    });

    await t.test('a racing Auth deletion leaves no relationship or follow count', async t => {
      const [actor, target] = await Promise.all([account(), account()]);
      const pause = pausedFollow(t);
      const follow = request(actor, `/social/users/${target}/follow`);
      await pause.entered;
      const deleteStarted = Promise.withResolvers();
      const original = AuthUser.collection.findOneAndUpdate;
      t.mock.method(AuthUser.collection, 'findOneAndUpdate', function (...args) {
        deleteStarted.resolve();
        return original.apply(this, args);
      });
      const deletion = request(target, '/auth/me', 'DELETE');
      try {
        if (topology === 'standalone') {
          const deleted = await deletion;
          assert.equal(deleted.status, 200, JSON.stringify(deleted.data));
          assert.equal(deleted.data.data.cleanupPending, false);
        } else {
          await deleteStarted.promise;
        }
      } finally { pause.release(); }
      const [followReply, deleteReply] = await Promise.all([follow, deletion]);
      assert.equal(deleteReply.status, 200, JSON.stringify(deleteReply.data));
      assert.ok((topology === 'standalone' ? [404] : [200, 404]).includes(followReply.status), JSON.stringify(followReply.data));
      const store = new MongoAccountCleanupStore();
      let accountState = await db.collection('users').findOne({ _id: target });
      assert.equal(accountState.isDeleted, true);
      for (let attempt = 0; attempt < 20 && accountState.deletionCleanup; attempt++) {
        const result = await runAccountCleanup(store, target);
        if (!result.claimed) await delay(100);
        accountState = await db.collection('users').findOne({ _id: target });
      }
      assert.equal(accountState.deletionCleanup, undefined, 'the durable cleanup task must finish');
      assert.equal(await Follow.countDocuments({ following: target }), 0);
      assert.deepEqual(await counters(actor), [0, 0]);
      assert.deepEqual(await counters(target), [0, 0]);
    });

    await t.test('a replica-set block rolls back if reciprocal follow removal fails', { skip: topology !== 'replica set' }, async t => {
      const [actor, target] = await Promise.all([account(), account()]);
      assert.equal((await request(actor, `/social/users/${target}/follow`)).status, 200);
      const original = Follow.collection.deleteOne;
      t.mock.method(Follow.collection, 'deleteOne', async function (filter, ...args) {
        if (String(filter.follower) === String(target)) throw new Error('Fixture storage failure');
        return original.call(this, filter, ...args);
      });
      assert.equal((await request(actor, `/social/users/${target}/block`)).status, 500);
      assert.equal(await Block.countDocuments({ blocker: actor, blocked: target }), 0);
      assert.equal(await Follow.countDocuments({ follower: actor, following: target }), 1);
      assert.deepEqual(await counters(actor), [0, 1]);
      assert.deepEqual(await counters(target), [1, 0]);
    });

    await t.test('replica-set cleanup recomputes neighbor counts after a concurrent follow', { skip: topology !== 'replica set' }, async () => {
      const [deleted, neighbor, newcomer] = await Promise.all([account(), account(), account()]);
      assert.equal((await request(deleted, `/social/users/${neighbor}/follow`)).status, 200);
      const now = new Date();
      await db.collection('users').updateOne({ _id: deleted }, { $set: {
        isDeleted: true, isActive: false, deletionCleanup: { requestedAt: now, nextAttemptAt: now, attempts: 0 },
      } });
      const entered = Promise.withResolvers();
      const release = Promise.withResolvers();
      let visits = 0;
      class PausedCleanup extends MongoAccountCleanupStore {
        async reconcileNeighbors(...args) {
          if (++visits === 1) {
            entered.resolve();
            await release.promise;
          }
          return super.reconcileNeighbors(...args);
        }
      }
      const cleanup = runAccountCleanup(new PausedCleanup(), deleted);
      try {
        await entered.promise;
        assert.equal((await request(newcomer, `/social/users/${neighbor}/follow`)).status, 200);
      } finally { release.resolve(); }
      assert.deepEqual(await cleanup, { claimed: true, pending: true });
      assert.ok(visits > 1, 'the cleanup must retry after the neighbor write');
      assert.equal(await Follow.countDocuments({ follower: deleted }), 0);
      assert.equal(await Follow.countDocuments({ follower: newcomer, following: neighbor }), 1);
      assert.deepEqual(await counters(neighbor), [1, 0]);
    });
  });
}
