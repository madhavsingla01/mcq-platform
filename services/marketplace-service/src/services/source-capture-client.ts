import { createHash } from 'node:crypto';
import { QuizSourceReleaseResponse } from '@quizfocus/contracts/v1/quiz-source-release.js';
import { MediaReleaseCaptureResponse } from '@quizfocus/contracts/v1/media-source-release.js';
import { MarketplaceSourceVersion, type MarketplacePreparedSource } from '@quizfocus/contracts/v1/marketplace-source-preparation.js';
import { AppError } from '../middleware/error.middleware.js';

type SourceVersion = MarketplaceSourceVersion;
export function mediaPreparationKey(operationId: string, source: SourceVersion): string {
  const hash = createHash('sha256').update(`listing-source-v1:${operationId}:${source.contentType}:${source.contentId.toLowerCase()}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
function serviceOrigin(kind: SourceVersion['contentType']): URL {
  try {
    const origin = new URL(kind === 'quiz' ? process.env.QUIZ_SERVICE_URL || 'http://127.0.0.1:5002' : process.env.MEDIA_SERVICE_URL || 'http://127.0.0.1:5007');
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash)
      throw new Error('Invalid source origin');
    return origin;
  } catch { throw new AppError('Source capture service is unavailable', 503); }
}
async function responseBody(response: Response): Promise<unknown> {
  if (!response.body) throw new AppError('Source capture response is unavailable', 502);
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let bytes = 0;
  try {
    while (true) {
      const item = await reader.read(); if (item.done) break;
      bytes += item.value.byteLength;
      if (bytes > 32768) throw new AppError('Source capture response exceeds its limit', 502);
      chunks.push(item.value);
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Source capture response is unavailable', 503);
  } finally { await reader.cancel().catch(() => {}); }
  try { const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8')); return data; }
  catch { throw new AppError('Source capture response is invalid', 502); }
}
export async function captureListingSource(source: SourceVersion, sellerId: string, token: string, operationId: string, signal?: AbortSignal): Promise<MarketplacePreparedSource> {
  if (!MarketplaceSourceVersion.safeParse(source).success) throw new AppError('Invalid source capture request', 400);
  const path = source.contentType === 'quiz' ? `/api/v1/quiz/${source.contentId}/source-releases` : `/api/v1/media/assets/${source.contentId}/source-releases`;
  let response: Response;
  try {
    response = await fetch(new URL(path, serviceOrigin(source.contentType)), { method: 'POST', redirect: 'error',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
        ...(source.contentType === 'educational_resource' ? { 'Idempotency-Key': mediaPreparationKey(operationId, source) } : {}) },
      body: JSON.stringify({ schemaVersion: 1, expectedUpdatedAt: source.expectedUpdatedAt }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Source capture service is unavailable', 503);
  }
  if (!response.ok) {
    await response.body?.cancel();
    const status = response.status;
    throw new AppError(status === 401 ? 'Authentication session is unavailable' : status === 403 || status === 404 ? 'Source ownership or availability changed'
      : status === 409 ? 'Source changed or capture is still pending. Retry the same preparation or refresh its source versions.'
        : status === 429 ? 'Source capture is busy. Retry shortly.' : 'Source capture service is unavailable',
    status === 401 ? 401 : status === 403 || status === 404 ? 403 : status === 409 ? 409 : status === 429 ? 429 : 503);
  }
  const data = await responseBody(response);
  if (source.contentType === 'quiz') {
    const parsed = QuizSourceReleaseResponse.safeParse(data);
    if (!parsed.success || parsed.data.data.ownerId.toLowerCase() !== sellerId.toLowerCase() || parsed.data.data.quizId.toLowerCase() !== source.contentId.toLowerCase() ||
      parsed.data.data.sourceUpdatedAt !== source.expectedUpdatedAt || parsed.data.data.id !== parsed.data.data.hash.slice(0, 24))
      throw new AppError('Quiz release binding does not match the requested source', 502);
    return { contentType: 'quiz', contentId: source.contentId, release: parsed.data.data };
  }
  const parsed = MediaReleaseCaptureResponse.safeParse(data);
  const release = parsed.success ? parsed.data.data.release : null;
  if (!release || release.snapshot.ownerId.toLowerCase() !== sellerId.toLowerCase() || release.snapshot.assetId.toLowerCase() !== source.contentId.toLowerCase() ||
    release.snapshot.sourceUpdatedAt !== source.expectedUpdatedAt || release.id !== release.hash.slice(0, 24))
    throw new AppError('File release binding does not match the requested source', 502);
  return { contentType: 'educational_resource', contentId: source.contentId, release };
}
