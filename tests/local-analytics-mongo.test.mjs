import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { ensureLocalAnalyticsDatabase, ensureLocalReplicaSet } from '../scripts/local-analytics-mongo.mjs';

test('custom and production databases remain operator-managed', async () => {
  for (const env of [
    { NODE_ENV: 'production', MONGO_URI: 'mongodb://127.0.0.1:27018/quizfocus_analytics?directConnection=true' },
    { NODE_ENV: 'development', MONGO_URI: 'mongodb://example.com/analytics' },
    { NODE_ENV: 'development', MONGO_URI: 'mongodb://127.0.0.1:27017/existing' },
  ]) assert.equal(await ensureLocalAnalyticsDatabase(env, 'unused'), undefined);
});

test('development replica startup, reuse and restart preserve existing records', {
  skip: process.env.MONGOD_BINARY ? false : 'Set MONGOD_BINARY to run the real local database lifecycle check',
}, async t => {
  const require = createRequire(new URL('../services/analytics-service/package.json', import.meta.url));
  const { MongoClient } = require('mongoose').mongo;
  const directory = await mkdtemp(path.join(os.tmpdir(), 'quizfocus-local-analytics-'));
  const listener = net.createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  let child;
  const stop = async () => {
    if (!child || child.exitCode !== null) return;
    const exit = once(child, 'exit');
    child.kill();
    await exit;
    child = undefined;
  };
  t.after(async () => {
    await stop();
    assert.ok(path.resolve(directory).startsWith(path.join(os.tmpdir(), 'quizfocus-local-analytics-')));
    await rm(directory, { recursive: true, force: true });
  });
  const config = { port, directory, binary: process.env.MONGOD_BINARY };
  child = await ensureLocalReplicaSet(config);
  assert.ok(child?.pid);
  const uri = `mongodb://127.0.0.1:${port}/startup_verification?directConnection=true`;
  const client = new MongoClient(uri);
  await client.connect();
  try { await client.db().collection('sentinel').insertOne({ value: 'preserve me' }); }
  finally { await client.close(); }
  assert.equal(await ensureLocalReplicaSet(config), undefined, 'does not own or stop an already running database');
  await assert.rejects(ensureLocalReplicaSet({ ...config, replicaSet: 'different' }), /different replica set/);
  await stop();
  child = await ensureLocalReplicaSet(config);
  const restored = new MongoClient(uri);
  await restored.connect();
  try { assert.equal((await restored.db().collection('sentinel').findOne()).value, 'preserve me'); }
  finally { await restored.close(); }
});
