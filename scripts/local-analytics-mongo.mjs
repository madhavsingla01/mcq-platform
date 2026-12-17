import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const require = createRequire(new URL('../services/analytics-service/package.json', import.meta.url));
const { MongoClient } = require('mongoose').mongo;
export const defaultAnalyticsUri = 'mongodb://127.0.0.1:27018/quizfocus_analytics?directConnection=true';

function mongoBinary(env) {
  if (env.MONGOD_BINARY) return env.MONGOD_BINARY;
  if (process.platform === 'win32') {
    const directory = path.join(env.ProgramFiles || 'C:/Program Files', 'MongoDB', 'Server');
    if (existsSync(directory)) {
      const versions = readdirSync(directory).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const version of versions) {
        const binary = path.join(directory, version, 'bin', 'mongod.exe');
        if (existsSync(binary)) return binary;
      }
    }
  }
  return 'mongod';
}

async function occupied(port) {
  return new Promise(resolve => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const done = value => { socket.destroy(); resolve(value); };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(1000, () => done(false));
  });
}

/** Starts only a loopback development database. Never resets existing data or replica configuration. */
export async function ensureLocalReplicaSet({ port, directory, binary, replicaSet = 'quizfocusAnalytics' }) {
  const alreadyRunning = await occupied(port);
  let child;
  let startupError;
  if (!alreadyRunning) {
    await mkdir(directory, { recursive: true });
    child = spawn(binary, ['--dbpath', directory, '--bind_ip', '127.0.0.1', '--port', String(port),
      '--replSet', replicaSet, '--logpath', path.join(directory, 'mongod.log'), '--logappend', '--quiet'],
    { windowsHide: true, stdio: 'ignore' });
    child.once('error', error => { startupError = error; });
  }
  const uri = `mongodb://127.0.0.1:${port}/admin?directConnection=true`;
  try {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      if (startupError || (child && child.exitCode !== null)) {
        throw new Error('Local Analytics database could not start. Install MongoDB or set MONGOD_BINARY; inspect mongod.log in its data directory.');
      }
      const client = new MongoClient(uri, { serverSelectionTimeoutMS: 300, connectTimeoutMS: 300 });
      try {
        await client.connect();
        const admin = client.db('admin');
        const hello = await admin.command({ hello: 1 });
        if (hello.setName && hello.setName !== replicaSet) {
          throw new Error('Analytics database port belongs to a different replica set. Its configuration was left unchanged.');
        }
        if (hello.setName === replicaSet && hello.isWritablePrimary) return child;
        if (!hello.setName) {
          // Only a process started here may be initialized. Never convert an existing standalone server.
          if (!child) throw new Error('Analytics requires a writable replica set; the existing database was left unchanged.');
          try {
            await admin.command({ replSetInitiate: { _id: replicaSet, members: [{ _id: 0, host: `127.0.0.1:${port}` }] } });
          } catch (error) {
            if (error.codeName !== 'AlreadyInitialized') throw error;
          }
        }
      } catch (error) {
        if (!['MongoServerSelectionError', 'MongoNetworkError', 'MongoNetworkTimeoutError'].includes(error.name)) throw error;
      } finally {
        await client.close();
      }
      await delay(250);
    }
    throw new Error('Analytics database did not become writable. Check its local mongod.log before restarting.');
  } catch (error) {
    child?.kill();
    throw error;
  }
}

export async function ensureLocalAnalyticsDatabase(env, root) {
  // Explicit production, remote and custom database settings remain operator-managed.
  if (env.NODE_ENV !== 'development' || env.MONGO_URI !== defaultAnalyticsUri) return undefined;
  return ensureLocalReplicaSet({ port: 27018, directory: path.join(root, '.runtime', 'studio-history-mongo'),
    binary: mongoBinary(env) });
}
