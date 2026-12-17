import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { SpreadsheetPageResponse, SpreadsheetViewJob, SpreadsheetViewQuery } from '@quizfocus/contracts/v1/media.js';
import env from '../config/env.js';
import MediaAsset from '../models/MediaAsset.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { assertMarketplaceAssetAccess } from './marketplaceAccess.service.js';

let inFlight = 0;
async function boundedJson(response: globalThis.Response): Promise<unknown> {
  if (!response.body) throw new AppError('Spreadsheet response is unavailable', 502);
  const reader = response.body.getReader();
  const buffers: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2097152) throw new AppError('Spreadsheet response exceeded the view limit', 502);
      buffers.push(chunk.value);
    }
    return JSON.parse(Buffer.concat(buffers).toString('utf8'));
  } finally { await reader.cancel(); }
}

export async function getLicensedSpreadsheetPage(assetId: unknown, viewer: unknown, parameters: unknown) {
  if (typeof assetId !== 'string' || !/^[a-f\d-]{36}$/i.test(assetId)) throw new AppError('Invalid asset ID', 400);
  if (!viewer || typeof viewer !== 'object' || !('id' in viewer) || typeof viewer.id !== 'string' ||
      !/^[a-f\d]{24}$/i.test(viewer.id)) throw new AppError('Authentication required', 401);
  const query = SpreadsheetViewQuery.safeParse(parameters);
  if (!query.success) throw new AppError('Invalid spreadsheet page selection', 400);
  const identity = { id: viewer.id };
  const asset = await MediaAsset.findOne({ _id: assetId, purpose: 'educational-resource', status: 'ready', deletedAt: null });
  if (!asset) throw new AppError('Resource is unavailable', 404);
  await assertMarketplaceAssetAccess(asset, identity, false, query.data.listingId);
  if (typeof asset.originalName !== 'string' || !/\.(xlsx|csv)$/i.test(asset.originalName) || typeof asset.fileHash !== 'string') {
    throw new AppError('This resource cannot be opened as a spreadsheet', 400);
  }
  if (inFlight >= 4) throw new AppError('Spreadsheet viewer is busy. Try again.', 429);
  inFlight++;
  try {
    const body = SpreadsheetViewJob.parse({ assetId, filename: asset.originalName, fileHash: asset.fileHash,
      sheet: query.data.sheet, page: query.data.page, columnPage: query.data.columnPage });
    const payload = JSON.stringify(body);
    const token = jwt.sign({ scope: 'educational-spreadsheet-view', assetId,
      requestHash: createHash('sha256').update(payload).digest('hex') }, env.JWT_SECRET,
    { algorithm: 'HS256', issuer: 'quizfocus-media-service', audience: 'quizfocus-parser-job', expiresIn: '60s' });
    const origin = new URL(process.env.PARSER_SERVICE_URL || 'http://127.0.0.1:5003');
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password ||
        origin.pathname !== '/' || origin.search || origin.hash) throw new AppError('Spreadsheet service is unavailable', 503);
    const response = await fetch(new URL('/api/v1/parser/jobs/spreadsheet-view', origin), {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-parser-job-token': token }, body: payload,
      redirect: 'error', signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new AppError(response.status === 400 ? 'Spreadsheet selection is unavailable' : 'Spreadsheet service is unavailable. Try again.',
        response.status === 400 ? 400 : response.status === 429 ? 429 : 503);
    }
    const parsed = SpreadsheetPageResponse.safeParse(await boundedJson(response));
    if (!parsed.success || parsed.data.data.assetId !== assetId || parsed.data.data.sheet !== body.sheet ||
        parsed.data.data.page !== body.page || parsed.data.data.columnPage !== body.columnPage) {
      throw new AppError('Invalid spreadsheet service response', 502);
    }
    const current = await MediaAsset.findOne({ _id: assetId, purpose: 'educational-resource', status: 'ready',
      deletedAt: null, fileHash: asset.fileHash });
    if (!current) throw new AppError('Resource is no longer available', 403);
    // A license can be revoked while Parser is running. Recheck immediately before releasing cells.
    await assertMarketplaceAssetAccess(current, identity, false, query.data.listingId);
    await MediaAsset.db.collection('mediaaccessaudit').insertOne({ assetId, viewerId: identity.id,
      action: 'spreadsheet_view', occurredAt: new Date(), sheet: body.sheet, page: body.page, columnPage: body.columnPage });
    return parsed.data;
  } catch (error: unknown) {
    if (error instanceof AppError) throw error;
    throw new AppError('Spreadsheet service is unavailable. Try again.', 503);
  } finally { inFlight--; }
}
