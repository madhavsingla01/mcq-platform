import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import XLSX from 'xlsx';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quizfocus-sheet-view-'));
Object.assign(process.env, { MEDIA_EDUCATIONAL_STORAGE_PATH: root, PORT: '5003', NODE_ENV: 'test',
  MONGO_URI: 'mongodb://127.0.0.1:27017/unused_sheet_view_test', CLIENT_URL: 'http://localhost:5173',
  JWT_SECRET: 'sheet-view-job-test-signing-secret-minimum-32-bytes', MAX_FILE_SIZE_GUEST: '20480',
  MAX_FILE_SIZE_AUTH: '52428800', MAX_IMPORT_ROWS: '10000', CACHE_DEFAULT_TTL_MS: '30000' });
const { readSpreadsheetPage, createSpreadsheetView } = await import('../src/controllers/spreadsheet.controller.js');

test('licensed spreadsheet pages reuse parsers and enforce signed jobs and immutable bytes', async t => {
  const assetId = randomUUID();
  const folder = path.join(root, assetId);
  await fs.mkdir(folder);
  const workbook = XLSX.utils.book_new();
  const headers = Array.from({ length: 25 }, (_, i) => 'Column ' + i);
  const rows = Array.from({ length: 75 }, (_, row) => headers.map((_, column) => `Row ${row} cell ${column}`));
  rows[0][1] = 'x'.repeat(700);
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([headers, ...rows]), 'Practice');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Prompt','Answer'], ['Two plus two?','Four']]), 'Answer sheet');
  const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  await fs.writeFile(path.join(folder, 'source.xlsx'), bytes);
  const job = { assetId, filename: 'practice.xlsx', fileHash: createHash('sha256').update(bytes).digest('hex'), sheet: 0, page: 0, columnPage: 0 };
  const app = express().use(express.json()).post('/view', createSpreadsheetView);
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    assert.ok(path.resolve(root).startsWith(path.join(os.tmpdir(), 'quizfocus-sheet-view-')));
    await fs.rm(root, { recursive: true, force: true });
  });
  const first = (await readSpreadsheetPage(job)).data;
  assert.equal(first.rows.length, 50); assert.equal(first.headers.length, 20);
  assert.equal(first.rows[0][1].length, 512); assert.equal(first.limited, true);
  assert.equal(first.totalRows, 75); assert.equal(first.sheets.length, 2);
  const last = (await readSpreadsheetPage({ ...job, page: 1, columnPage: 1 })).data;
  assert.equal(last.rows.length, 25); assert.equal(last.headers.length, 5);
  assert.equal(last.rows[0][0], 'Row 50 cell 20');
  assert.equal((await readSpreadsheetPage({ ...job, sheet: 1 })).data.rows[0][1], 'Four');
  await assert.rejects(readSpreadsheetPage({ ...job, sheet: 2 }), /Worksheet/);
  await assert.rejects(readSpreadsheetPage({ ...job, fileHash: '0'.repeat(64) }), /checksum/);
  await assert.rejects(readSpreadsheetPage({ ...job, assetId: '../secret' }));
  const authorize = (body, scope = 'educational-spreadsheet-view') => jwt.sign({ scope, assetId: body.assetId,
    requestHash: createHash('sha256').update(JSON.stringify(body)).digest('hex') }, process.env.JWT_SECRET,
  { algorithm: 'HS256', audience: 'quizfocus-parser-job', issuer: 'quizfocus-media-service', expiresIn: '60s' });
  const request = (body, token) => fetch(`http://127.0.0.1:${server.address().port}/view`, { method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-parser-job-token': token } : {}) }, body: JSON.stringify(body) });
  assert.equal((await request(job)).status, 401);
  assert.equal((await request(job, authorize(job, 'educational-parse'))).status, 401);
  assert.equal((await request({ ...job, page: 1 }, authorize(job))).status, 401);
  const valid = await request(job, authorize(job));
  assert.equal(valid.status, 200); assert.match(valid.headers.get('cache-control'), /no-store/);
  assert.equal((await valid.json()).data.assetId, assetId);
});
