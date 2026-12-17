import type { Request } from 'express';
import { AppError } from '../middleware/error.middleware.js';
import { requestCookie } from '../middleware/request.js';

/** Fixed operator-controlled service origin; no user-supplied URL or stored session credential. */
export async function marketplaceRequest(req: Request, path: string, body?: unknown): Promise<unknown> {
  const token = requestCookie(req, 'accessToken') || req.get('authorization')?.replace(/^Bearer /, '');
  if (!token) throw new AppError('Authentication required', 401);
  try {
    const origin = new URL(process.env.MARKETPLACE_SERVICE_URL || 'http://127.0.0.1:5013');
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Invalid service origin');
    const response = await fetch(new URL('/api/v1/marketplace/' + path, origin), { method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) {
      await response.body?.cancel();
      throw new AppError(response.status === 404 ? 'Listing not found or access denied' : response.status === 401 ? 'Authentication session unavailable'
        : response.status === 403 ? 'Marketplace permission required' : response.status === 409 ? 'Marketplace changed. Refresh and retry.' : 'Marketplace unavailable. Try again.',
      [401, 403, 404, 409].includes(response.status) ? response.status : 503);
    }
    if (!response.body) throw new Error('Empty service response');
    const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
    try {
      for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength;
        if (size > 131072) throw new Error('Oversized service response'); chunks.push(part.value); }
    } finally { await reader.cancel(); }
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8')); return parsed;
  } catch (error: unknown) {
    if (error instanceof AppError) throw error;
    throw new AppError('Marketplace unavailable. Try again.', 503);
  }
}
