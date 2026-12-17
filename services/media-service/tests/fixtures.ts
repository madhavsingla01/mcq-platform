import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import mongoose from 'mongoose';

export function localTestMongoPort() {
  const value = process.env.MEDIA_TEST_MONGO_PORT ?? '27017';
  if (!/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    throw new Error('Invalid loopback test database port');
  }
  return Number(value);
}

export function setMediaTestEnvironment(fixture: 'educational' | 'image' | 'access') {
  const suffix = randomUUID().replaceAll('-', '');
  const database = `mongodb://127.0.0.1:${localTestMongoPort()}/mcq_media_${fixture}_${suffix}`;
  Object.assign(process.env, {
    NODE_ENV: 'test',
    PORT: '5099',
    JWT_SECRET: 'media-package-tests-use-this-isolated-signing-key',
    CLIENT_URL: 'http://localhost:5173',
    MONGO_URI: database,
    MEDIA_CONTENT_MONGO_URI: database,
    MEDIA_STORAGE_PATH: `./media-storage-test-${suffix}`,
    MEDIA_MAX_FILE_SIZE: String(12 * 1024 * 1024),
  });
}

export function connectedDatabase() {
  const database = mongoose.connection.db;
  assert.ok(database, 'The disposable test database must be connected');
  return database;
}

export function serverPort(server: Server) {
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return address.port;
}

export async function listenLoopback(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${serverPort(server)}`;
}

export async function closeServer(server: Server) {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
