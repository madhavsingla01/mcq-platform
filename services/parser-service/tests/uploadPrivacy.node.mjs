import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

process.env.NODE_ENV = 'test';
process.env.PORT = '5003';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/unused-parser-privacy-test';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.JWT_SECRET = 'parser-privacy-test-secret-minimum-thirty-two-bytes';
process.env.MAX_FILE_SIZE_GUEST = '20480';
process.env.MAX_FILE_SIZE_AUTH = '52428800';
process.env.MAX_IMPORT_ROWS = '10000';
process.env.CACHE_DEFAULT_TTL_MS = '30000';

const { default: app } = await import('../src/server.js');

test('parser never serves uploaded source files as static resources', async t => {
  const filename = `${randomUUID()}.txt`;
  const source = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'uploads', 'temp', filename);
  await fs.writeFile(source, 'synthetic private upload');
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await fs.unlink(source);
  });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/uploads/temp/${filename}`);
  assert.equal(response.status, 404);
  assert.equal((await response.text()).includes('synthetic private upload'), false);
});
