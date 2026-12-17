import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import env from '../config/env.js';
import SecurityPipeline from '../services/security/securityPipeline.js';
import ParserRegistry from '../services/parser/strategies/ParserRegistry.js';
import { generateSafePreviewArtifact } from '../services/preview/safePreview.service.js';

const run = promisify(execFile);
const root = path.resolve(process.env.MEDIA_EDUCATIONAL_STORAGE_PATH || path.join(process.cwd(), '../media-service/media-storage'));

export async function scanEducationalAsset(filePath) {
  const scanner = process.env.CLAMSCAN_PATH || 'clamscan';
  const database = process.env.CLAMSCAN_DATABASE_PATH;
  const args = ['--no-summary', '--infected', ...(database ? ['--database=' + database] : []), filePath];
  try {
    await run(scanner, args, { timeout: 30000, maxBuffer: 4096 });
    return { clean: true };
  } catch (error) {
    return { clean: false, failureCode: error?.code === 1 ? 'MALWARE_DETECTED' : 'MALWARE_SCAN_UNAVAILABLE' };
  }
}

export async function inspectEducationalAsset({ assetId, filename, mimeType }, scan = scanEducationalAsset) {
  if (typeof assetId !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(assetId)) {
    throw new Error('Invalid asset ID');
  }
  const safeName = path.basename(String(filename || ''));
  const ext = path.extname(safeName).toLowerCase();
  if (!['.pdf', '.xlsx', '.csv', '.json'].includes(ext)) throw new Error('Unsupported educational file type');
  const filePath = path.join(root, assetId, `source${ext}`);
  if (path.dirname(filePath) !== path.join(root, assetId)) throw new Error('Invalid storage path');
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size < 1 || stat.size > 52428800) throw new Error('Invalid asset size');

  // An external scanner is required. Missing scanner configuration fails closed.
  const malware = await scan(filePath);
  if (!malware.clean) return { success: false, status: malware.failureCode === 'MALWARE_DETECTED' ? 'quarantined' : 'failed',
    failureCode: malware.failureCode };

  const inspection = await SecurityPipeline.inspectUpload({ filePath, filename: safeName, declaredMimeType: mimeType, cleanupOnTimeout: false });
  if (!inspection.ok) return { success: false, status: inspection.status === 'quarantined' ? 'quarantined' : 'rejected',
    failureCode: inspection.failureCode || 'FILE_REJECTED' };
  const expected = { '.pdf': 'pdf', '.xlsx': 'xlsx', '.csv': 'csv', '.json': 'json' }[ext];
  if (inspection.detectedType !== expected) return { success: false, status: 'rejected', failureCode: 'TYPE_MISMATCH' };
  try {
    const parsed = await ParserRegistry.parse(inspection.detectedType, filePath, { maxRows: 10000 });
    if (parsed.metadata?.isEncrypted) return { success: false, status: 'rejected', failureCode: 'ENCRYPTED_PDF' };
    let availableMedia = 0;
    if (inspection.detectedType === 'pdf' || inspection.detectedType === 'xlsx') {
      const source = await fs.readFile(filePath);
      availableMedia = (source.toString('latin1').match(inspection.detectedType === 'pdf' ? /\/Subtype\s*\/Image\b/g : /xl\/media\//g) || []).length;
    } else if (inspection.detectedType === 'json') {
      availableMedia = (parsed.metadata?.questions || []).filter(question => question.media || question.imageUrl || question.audioUrl).length;
    } else if (inspection.detectedType === 'csv') {
      availableMedia = (parsed.headers || []).filter(header => /image|audio|media|video/i.test(header)).length;
    }
    const safeColumn = value => String(value ?? '').replace(/[<>\u0000-\u001f]/g, '').slice(0, 80);
    const isSpreadsheet = inspection.detectedType === 'xlsx' || inspection.detectedType === 'csv';
    const metadata = { detectedType: inspection.detectedType, pageCount: parsed.metadata?.pageCount,
      sheetCount: parsed.metadata?.sheetCount, sheets: isSpreadsheet ? parsed.metadata?.sheets?.map(sheet => ({
        name: safeColumn(sheet.name), rowCount: sheet.rowCount, columnCount: sheet.columnCount,
        columns: (sheet.headers || []).slice(0, 100).map(safeColumn),
      })).slice(0, 50) : undefined, rowCount: parsed.metadata?.rowCount, columnCount: parsed.metadata?.columnCount,
      columns: isSpreadsheet ? (parsed.metadata?.headers || parsed.headers || []).slice(0, 100).map(safeColumn) : undefined,
      questionCount: parsed.metadata?.questionCount || parsed.metadata?.totalQuestions,
      availableMedia };
    const artifact = generateSafePreviewArtifact(assetId, inspection.detectedType, parsed);
    return { success: true, status: 'ready', metadata, preview: artifact.previewData };
  } catch {
    return { success: false, status: 'failed', failureCode: 'PARSING_FAILED' };
  }
}

export async function createParseJob(req, res) {
  let claims;
  try {
    const token = req.get('x-parser-job-token');
    claims = jwt.verify(token || '', env.JWT_SECRET, {
      algorithms: ['HS256'], issuer: 'quizfocus-media-service', audience: 'quizfocus-parser-job', maxAge: '60s',
    });
    if (claims.scope !== 'educational-parse' || claims.assetId !== req.body?.assetId) throw new Error('Invalid job scope');
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid parser job authorization' });
  }
  try {
    const result = await inspectEducationalAsset(req.body);
    return res.set('Cache-Control', 'no-store').json(result);
  } catch {
    return res.json({ success: false, status: 'failed', failureCode: 'FILE_UNAVAILABLE' });
  }
}
