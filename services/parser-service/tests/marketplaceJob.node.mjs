import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import XLSX from 'xlsx';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quizfocus-parser-job-'));
process.env.MEDIA_EDUCATIONAL_STORAGE_PATH = root;
process.env.PORT = '5003';
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/marketplace-parser-test';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.JWT_SECRET = 'parser-workflow-test-secret-minimum-thirty-two-bytes';
process.env.MAX_FILE_SIZE_GUEST = '20480';
process.env.MAX_FILE_SIZE_AUTH = '52428800';
process.env.MAX_IMPORT_ROWS = '10000';
process.env.CACHE_DEFAULT_TTL_MS = '30000';

const { inspectEducationalAsset, scanEducationalAsset } = await import('../src/controllers/job.controller.js');
const clean = async () => ({ clean: true });

test('marketplace parser extracts bounded safe previews across supported formats', async t => {
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const save = async (extension, bytes) => {
    const assetId = randomUUID();
    await fs.mkdir(path.join(root, assetId));
    await fs.writeFile(path.join(root, assetId, `source.${extension}`), bytes);
    return assetId;
  };
  const pdf = await save('pdf', Buffer.from('%PDF-1.4\n1 0 obj << /Count 4 /Type /Pages >> endobj\n2 0 obj << /Type /Page >> endobj\ntrailer <<>>\n%%EOF'));
  const pdfResult = await inspectEducationalAsset({ assetId: pdf, filename: 'notes.pdf', mimeType: 'application/pdf' }, clean);
  assert.equal(pdfResult.success, true, JSON.stringify(pdfResult));
  assert.equal(pdfResult.metadata.pageCount, 4);
  assert.equal(pdfResult.preview.pdf.pages.length, 3);
  assert.equal(JSON.stringify(pdfResult.preview).includes('correctAnswer'), false);

  const csv = await save('csv', Buffer.from('question,answer\nWhat is 2+2,4\n=HYPERLINK(1),bad\n'));
  const csvResult = await inspectEducationalAsset({ assetId: csv, filename: 'questions.csv', mimeType: 'text/csv' }, clean);
  assert.equal(csvResult.success, true, JSON.stringify(csvResult));
  assert.equal(csvResult.metadata.rowCount, 2);
  assert.deepEqual(csvResult.metadata.columns, ['question', 'answer']);
  assert.equal(csvResult.preview.spreadsheet.sampleRows.length, 2);
  assert.ok(!csvResult.preview.spreadsheet.sampleRows.some(row => Object.values(row).some(value => String(value).startsWith('='))));
  const answerCsv = await save('csv', Buffer.from('question,answer,explanation\nTwo plus two?,Four,secret key\n'));
  const answerPreview = await inspectEducationalAsset({ assetId: answerCsv, filename: 'answer.csv', mimeType: 'text/csv' }, clean);
  assert.equal(JSON.stringify(answerPreview.preview).includes('secret key'), false);
  assert.deepEqual(answerPreview.preview.spreadsheet.headers, ['question']);

  const questions = Array.from({ length: 8 }, (_, index) => ({ prompt: `Question ${index}`, options: ['A', 'B'], correctAnswer: 0, explanation: 'private key' }));
  const json = await save('json', Buffer.from(JSON.stringify({ questions })));
  const jsonResult = await inspectEducationalAsset({ assetId: json, filename: 'bank.json', mimeType: 'application/json' }, clean);
  assert.equal(jsonResult.success, true, JSON.stringify(jsonResult));
  assert.equal(jsonResult.metadata.questionCount, 8);
  assert.equal(jsonResult.preview.mcq.sampleQuestions.length, 3);
  assert.equal(JSON.stringify(jsonResult).includes('private key'), false);
  assert.equal(JSON.stringify(jsonResult).includes('correctAnswer'), false);

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Prompt', 'Answer'], ['Two plus two?', 'Four']]), 'Practice');
  const xlsx = await save('xlsx', XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  const xlsxResult = await inspectEducationalAsset({ assetId: xlsx, filename: 'workbook.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, clean);
  assert.equal(xlsxResult.success, true, JSON.stringify(xlsxResult));
  assert.equal(xlsxResult.metadata.sheetCount, 1);
  assert.equal(xlsxResult.metadata.rowCount, 1);
  assert.deepEqual(xlsxResult.metadata.sheets[0].columns, ['Prompt', 'Answer']);

  const bad = await save('pdf', Buffer.from('not really a pdf'));
  const badResult = await inspectEducationalAsset({ assetId: bad, filename: 'bad.pdf', mimeType: 'application/pdf' }, clean);
  assert.equal(badResult.success, false);
  assert.equal(badResult.status, 'rejected');
  const malware = await inspectEducationalAsset({ assetId: pdf, filename: 'notes.pdf', mimeType: 'application/pdf' }, async () => ({ clean: false, failureCode: 'MALWARE_DETECTED' }));
  assert.equal(malware.status, 'quarantined');
  process.env.CLAMSCAN_PATH = path.join(root, 'missing-scanner');
  const unavailable = await scanEducationalAsset(path.join(root, pdf, 'source.pdf'));
  assert.deepEqual(unavailable, { clean: false, failureCode: 'MALWARE_SCAN_UNAVAILABLE' });
  delete process.env.CLAMSCAN_PATH;
  await assert.rejects(() => inspectEducationalAsset({ assetId: '../secret', filename: 'notes.pdf' }, clean));
});
