import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { SpreadsheetViewJob, SpreadsheetPageResponse } from '@quizfocus/contracts/v1/media.js';
import env from '../config/env.js';
import ParserRegistry from '../services/parser/strategies/ParserRegistry.js';

const root = path.resolve(process.env.MEDIA_EDUCATIONAL_STORAGE_PATH || path.join(process.cwd(), '../media-service/media-storage'));
const text = (value, limit) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, limit);
const invalid = message => Object.assign(new Error(message), { statusCode: 400 });
let activeJobs = 0;

export async function readSpreadsheetPage(input) {
  const job = SpreadsheetViewJob.parse(input);
  const ext = path.extname(job.filename).toLowerCase();
  if (!['.xlsx', '.csv'].includes(ext)) throw invalid('This resource is not a spreadsheet');
  const [storage, file] = await Promise.all([fs.realpath(root), fs.realpath(path.join(root, job.assetId, 'source' + ext))]);
  if (path.relative(storage, file) !== path.join(job.assetId, 'source' + ext)) throw invalid('Invalid resource path');
  const stat = await fs.stat(file);
  if (!stat.isFile() || stat.size < 1 || stat.size > 52428800) throw invalid('Invalid resource size');
  // Media signs the hash of a previously scanned immutable source. Changed bytes are never rendered.
  if (createHash('sha256').update(await fs.readFile(file)).digest('hex') !== job.fileHash) throw invalid('Resource checksum changed');
  const parsed = await ParserRegistry.parse(ext.slice(1), file, { maxRows: 10000, maxSheets: 50 });
  const sheets = parsed.allSheets?.length ? parsed.allSheets : [{ sheetName: parsed.sheetNames?.[0] || 'Sheet1',
    headers: parsed.headers || [], rows: parsed.rows || [] }];
  if (job.sheet >= sheets.length) throw invalid('Worksheet is unavailable');
  const selected = sheets[job.sheet];
  const totalRows = selected.rows.length, totalColumns = selected.headers.length;
  if ((totalRows > 0 && job.page * 50 >= totalRows) || (totalColumns > 0 && job.columnPage * 20 >= totalColumns)) {
    throw invalid('Spreadsheet page is unavailable');
  }
  const columns = selected.headers.slice(job.columnPage * 20, (job.columnPage + 1) * 20);
  let limited = totalRows >= 10000 || (parsed.sheetNames?.length || 0) > 50;
  const rows = selected.rows.slice(job.page * 50, (job.page + 1) * 50).map(row => columns.map(column => {
    const cell = String(row[column] ?? '');
    if (cell.length > 512) limited = true;
    return text(cell, 512);
  }));
  return SpreadsheetPageResponse.parse({ success: true, data: {
    assetId: job.assetId, name: text(path.basename(job.filename), 255), sheet: job.sheet, page: job.page, columnPage: job.columnPage,
    sheets: sheets.slice(0, 50).map((sheet, index) => ({ index, name: text(sheet.sheetName, 200),
      rows: sheet.rows.length, columns: sheet.headers.length })),
    totalRows, totalColumns, headers: columns.map(column => text(column, 200)), rows,
    rowLimit: 50, columnLimit: 20, rowCap: 10000, cellLimit: 512, limited,
  } });
}

export async function createSpreadsheetView(req, res) {
  const result = SpreadsheetViewJob.safeParse(req.body);
  try {
    const claims = jwt.verify(req.get('x-parser-job-token') || '', env.JWT_SECRET, {
      algorithms: ['HS256'], issuer: 'quizfocus-media-service', audience: 'quizfocus-parser-job', maxAge: '60s',
    });
    if (!claims || typeof claims !== 'object' || claims.scope !== 'educational-spreadsheet-view' ||
        claims.assetId !== req.body?.assetId || claims.requestHash !== createHash('sha256').update(JSON.stringify(req.body)).digest('hex')) {
      throw new Error('Invalid job scope');
    }
  } catch { return res.status(401).json({ success: false, message: 'Invalid parser job authorization' }); }
  if (!result.success) return res.status(400).json({ success: false, message: 'Invalid spreadsheet view request' });
  if (activeJobs >= 2) return res.status(429).set('Retry-After', '2').json({ success: false, message: 'Spreadsheet viewer is busy. Try again.' });
  activeJobs++;
  try {
    return res.set('Cache-Control', 'private, no-store').json(await readSpreadsheetPage(result.data));
  } catch (error) {
    return res.status(error.statusCode === 400 ? 400 : 503).json({ success: false,
      message: error.statusCode === 400 ? error.message : 'Spreadsheet view is unavailable' });
  } finally { activeJobs--; }
}
