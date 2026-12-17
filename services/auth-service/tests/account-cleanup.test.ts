import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import { fixtureMongoUri, openFixtureDatabase, record } from './fixtures.js';
import type { CleanupClaim } from '../src/services/account-cleanup.service.js';

const mongoUri = fixtureMongoUri('account_cleanup');

Object.assign(process.env, {
  NODE_ENV: 'test', PORT: '5001', CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: 'account-cleanup-access-secret-for-isolated-tests', JWT_REFRESH_SECRET: 'account-cleanup-refresh-secret-for-isolated-tests',
  JWT_EXPIRES_IN: '15m', JWT_REFRESH_EXPIRES_IN: '7d',
  MONGO_URI: mongoUri,
});
const { default: User } = await import('../src/models/User.model.js');
const { default: Follow } = await import('../src/models/Follow.model.js');
const { MongoAccountCleanupStore, runAccountCleanup } = await import('../src/services/account-cleanup.service.js');

interface FixtureAccount {
  _id: Types.ObjectId;
  name: string;
  email: string;
  username: string;
  userCode: string;
  password: string;
  isDeleted: boolean;
  isActive: boolean;
  followersCount: number;
  followingCount: number;
  deletionCleanup?: CleanupClaim['state'];
}

test('durable account cleanup survives interrupted batches, restart and lease changes without repeated decrements', async t => {
  const db = await openFixtureDatabase(t, mongoUri);
  await Promise.all([User.init(), Follow.init(), new MongoAccountCleanupStore().initialize()]);
  const users = db.collection<FixtureAccount>('users');
  const follows = db.collection<{ follower: Types.ObjectId; following: Types.ObjectId }>('follows');
  const now = new Date();
  const clock = () => new Date(now);
  async function account(deleted = false, counts: Partial<Pick<FixtureAccount, 'followersCount' | 'followingCount'>> = {}) {
    const id = new mongoose.Types.ObjectId();
    const suffix = id.toHexString();
    await users.insertOne({ _id: id, name: 'Cleanup fixture', email: suffix + '@example.invalid', username: 'fixture_' + suffix,
      userCode: 'TEST_' + suffix, password: 'not-a-login-fixture', isDeleted: deleted, isActive: !deleted,
      followersCount: 0, followingCount: 0, ...counts,
      ...(deleted ? { deletionCleanup: { requestedAt: now, nextAttemptAt: now, attempts: 0 } } : {}),
    });
    return id;
  }
  async function accountRecord(id: Types.ObjectId) {
    const result = await users.findOne({ _id: id });
    assert.ok(result);
    return result;
  }
  async function finish(id: Types.ObjectId, store = new MongoAccountCleanupStore(), at = now) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const result = await runAccountCleanup(store, id, () => new Date(at));
      if (!result.pending) return;
    }
    assert.fail('Cleanup did not complete bounded fixture work');
  }

  await t.test('the affected batch remains durable after edge deletion fails to reach counter repair', async () => {
    const deleted = await account(true), first = await account(false, { followersCount: 99, followingCount: 99 });
    const second = await account(false, { followersCount: 99, followingCount: 99 });
    const unrelated = await account();
    await follows.insertMany([
      { follower: deleted, following: first }, { follower: second, following: deleted },
      { follower: first, following: second }, { follower: unrelated, following: first },
    ]);
    for (const name of ['authemailverifications', 'authemailverificationproofs', 'authpasswordresets'])
      await db.collection(name).insertMany([{ _id: deleted, privateProof: 'removed' }, { _id: unrelated, privateProof: 'retained' }]);
    class InterruptedStore extends MongoAccountCleanupStore {
      override async reconcileNeighbors() { throw new Error('Injected storage interruption'); }
    }
    assert.equal((await runAccountCleanup(new InterruptedStore(), deleted, clock)).pending, true);
    const pending = (await accountRecord(deleted)).deletionCleanup;
    assert.ok(pending?.batch);
    assert.equal(pending.attempts, 1); assert.equal(pending.batch.edgeIds.length, 2);
    assert.equal(pending.leaseToken, undefined);
    assert.equal(await follows.countDocuments({ $or: [{ follower: deleted }, { following: deleted }] }), 0);
    assert.equal(await follows.countDocuments({ follower: first, following: second }), 1);
    for (const name of ['authemailverifications', 'authemailverificationproofs', 'authpasswordresets']) {
      assert.equal(await db.collection(name).countDocuments({ _id: deleted }), 0);
      assert.equal(await db.collection(name).countDocuments({ _id: unrelated }), 1);
    }
    assert.equal((await runAccountCleanup(new MongoAccountCleanupStore(), deleted, clock)).claimed, false, 'backoff is persisted');
    await finish(deleted, new MongoAccountCleanupStore(), new Date(now.getTime() + 5000));
    assert.equal((await accountRecord(deleted)).deletionCleanup, undefined);
    const [a, b] = await Promise.all([accountRecord(first), accountRecord(second)]);
    assert.deepEqual([a.followersCount, a.followingCount, b.followersCount, b.followingCount], [1, 1, 1, 0]);
    assert.equal(await follows.countDocuments({ follower: unrelated, following: first }), 1);
  });

  await t.test('retry after completed counter repair cannot decrement a neighbor twice', async () => {
    const deleted = await account(true), neighbor = await account(false, { followersCount: 1 });
    await follows.insertOne({ follower: deleted, following: neighbor });
    class InterruptedFinish extends MongoAccountCleanupStore {
      override async finishBatch() { throw new Error('Injected completion interruption'); }
    }
    await runAccountCleanup(new InterruptedFinish(), deleted, clock);
    assert.equal((await accountRecord(neighbor)).followersCount, 0);
    await finish(deleted, new MongoAccountCleanupStore(), new Date(now.getTime() + 5000));
    assert.equal((await accountRecord(neighbor)).followersCount, 0);
  });

  await t.test('existing follow-only jobs resume and remove only their own incoming and outgoing blocks in bounded batches', async () => {
    const deleted = await account(true), neighbor = await account(), unrelated = await account();
    const { insertedId } = await follows.insertOne({ follower: deleted, following: neighbor });
    await users.updateOne({ _id: deleted }, { $set: { 'deletionCleanup.batch': { edgeIds: [insertedId], neighborIds: [neighbor] } } });
    const blocks = new MongoAccountCleanupStore().blocks();
    const outgoing = Array.from({ length: 100 }, () => ({
      _id: new mongoose.Types.ObjectId(), blocker: deleted, blocked: new mongoose.Types.ObjectId(),
    }));
    await blocks.insertMany([...outgoing,
      { _id: new mongoose.Types.ObjectId(), blocker: neighbor, blocked: deleted },
      { _id: new mongoose.Types.ObjectId(), blocker: neighbor, blocked: unrelated },
    ]);

    await runAccountCleanup(new MongoAccountCleanupStore(), deleted, clock);
    assert.equal(await follows.countDocuments({ follower: deleted }), 0);
    assert.equal(await blocks.countDocuments({ blocker: deleted }), 100);

    class InterruptedBlockBatch extends MongoAccountCleanupStore {
      override async finishBatch() { throw new Error('Injected interruption after block removal'); }
    }
    assert.equal((await runAccountCleanup(new InterruptedBlockBatch(), deleted, clock)).pending, true);
    assert.equal((await accountRecord(deleted)).deletionCleanup?.batch?.blockIds?.length, 100);
    assert.equal(await blocks.countDocuments({ $or: [{ blocker: deleted }, { blocked: deleted }] }), 1);

    await finish(deleted, new MongoAccountCleanupStore(), new Date(now.getTime() + 5000));
    assert.equal((await accountRecord(deleted)).deletionCleanup, undefined);
    assert.equal(await blocks.countDocuments({ $or: [{ blocker: deleted }, { blocked: deleted }] }), 0);
    assert.equal(await blocks.countDocuments({ blocker: neighbor, blocked: unrelated }), 1);
  });

  await t.test('an active lease excludes another worker and expired leases fence stale completion', async () => {
    const deleted = await account(true);
    const store = new MongoAccountCleanupStore();
    const old = await store.claim(now, deleted); assert.ok(old);
    assert.equal(await new MongoAccountCleanupStore().claim(now, deleted), null);
    const replacement = await new MongoAccountCleanupStore().claim(new Date(now.getTime() + 60001), deleted); assert.ok(replacement);
    assert.notEqual(old.leaseToken, replacement.leaseToken);
    await assert.rejects(store.complete(old), /lease changed/);
    assert.equal((await accountRecord(deleted)).deletionCleanup?.leaseToken, replacement.leaseToken);
    await store.complete(replacement);
    const alive = await account(false);
    await users.updateOne({ _id: alive }, { $set: { deletionCleanup: { requestedAt: now, nextAttemptAt: now, attempts: 0 } } });
    assert.equal(await store.claim(now, alive), null, 'live accounts can never be claimed for erasure');
    const publicAccount = await User.findById(alive);
    const privateAccount = await User.findById(alive).select('+deletionCleanup');
    assert.ok(publicAccount && privateAccount);
    assert.equal(record(publicAccount.toJSON()).deletionCleanup, undefined);
    assert.equal(record(privateAccount.toJSON()).deletionCleanup, undefined);
  });

  await t.test('completion auditing is persisted before task removal and stays single after a failed completion write', async () => {
    const deleted = await account(true);
    class InterruptedCompletion extends MongoAccountCleanupStore {
      override async complete() { throw new Error('Injected completion write interruption'); }
    }
    await runAccountCleanup(new InterruptedCompletion(), deleted, clock);
    assert.ok((await accountRecord(deleted)).deletionCleanup);
    assert.equal(await db.collection('authsecurityaudits').countDocuments({ event: 'account_cleanup', actorId: String(deleted) }), 1);
    await finish(deleted, new MongoAccountCleanupStore(), new Date(now.getTime() + 5000));
    assert.equal(await db.collection('authsecurityaudits').countDocuments({ event: 'account_cleanup', actorId: String(deleted) }), 1);
    assert.equal((await accountRecord(deleted)).deletionCleanup, undefined);
  });

  await t.test('large relationship sets use bounded persisted batches and preserve unrelated edges', async () => {
    const deleted = await account(true);
    const neighbors: Types.ObjectId[] = [];
    for (let index = 0; index < 205; index++) neighbors.push(await account());
    await follows.insertMany(neighbors.map(following => ({ follower: deleted, following })));
    const [first, second] = neighbors;
    assert.ok(first && second);
    await follows.insertOne({ follower: first, following: second });
    const sizes: number[] = [];
    class RecordingStore extends MongoAccountCleanupStore {
      override async removeEdges(...args: Parameters<InstanceType<typeof MongoAccountCleanupStore>['removeEdges']>) {
        sizes.push(args[1].edgeIds.length);
        return super.removeEdges(...args);
      }
    }
    await finish(deleted, new RecordingStore());
    assert.deepEqual(sizes, [100, 100, 5]);
    assert.equal(await follows.countDocuments({ follower: deleted }), 0);
    assert.equal(await follows.countDocuments({ follower: first, following: second }), 1);
    assert.equal((await accountRecord(first)).followingCount, 1);
    assert.equal((await accountRecord(second)).followersCount, 1);
  });
});
