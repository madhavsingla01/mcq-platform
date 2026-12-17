import type { Request } from 'express';
import { AdminSessionResponse } from '@quizfocus/contracts/v1/admin.js';
import { MarketplaceCaseNoticeProofResponse, type MarketplaceCaseNoticeInput } from '@quizfocus/contracts/v1/marketplace.js';
import { AppError } from '../middleware/error.middleware.js';

type Permission = 'manage_content' | 'manage_users' | 'restrict_content' | 'manage_reports' | 'view_audit_logs';

async function readAdministrativePayload(req: Request, path: string): Promise<unknown> {
  if (!req.user) throw new AppError('Authentication required', 401);
  const cookies: unknown = req.cookies;
  const cookie: unknown = cookies && typeof cookies === 'object' && 'accessToken' in cookies ? cookies.accessToken : undefined;
  const token = typeof cookie === 'string' ? cookie : req.get('authorization')?.replace(/^Bearer /, '');
  if (!token) throw new AppError('Authentication required', 401);
  try {
    const origin = new URL(process.env.ADMIN_SERVICE_URL || 'http://127.0.0.1:5008');
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password ||
        origin.pathname !== '/' || origin.search || origin.hash) throw new AppError('Administrative permission service is unavailable', 503);
    const response = await fetch(new URL(path, origin), {
      headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404 && path.endsWith('/notice-proof')) throw new AppError('Case notification does not match a saved decision', 403);
      throw new AppError(response.status === 401 ? 'Authentication session is unavailable' : response.status === 403
        ? 'Marketplace moderation permission required' : 'Administrative permission service is unavailable',
      response.status === 401 ? 401 : response.status === 403 ? 403 : 503);
    }
    if (!response.body) throw new AppError('Administrative permission response is unavailable', 502);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 16384) throw new AppError('Invalid administrative permission response', 502);
        chunks.push(chunk.value);
      }
    } finally { await reader.cancel(); }
    const result: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8')); return result;
  } catch (error: unknown) {
    if (error instanceof AppError) throw error;
    throw new AppError('Administrative permission service is unavailable', 503);
  }
}

/** Call only after the existing active-account guard has refreshed the actor's global role. */
export async function assertMarketplacePermission(req: Request, permission: Permission): Promise<void> {
  if (!req.user) throw new AppError('Authentication required', 401);
  if (req.user.role === 'admin') return;
  const result = AdminSessionResponse.safeParse(await readAdministrativePayload(req, '/api/v1/admin/session'));
  if (!result.success || result.data.data.actorId !== req.user.id) throw new AppError('Invalid administrative permission response', 502);
  if (!result.data.data.permissions.includes(permission)) throw new AppError('Marketplace moderation permission required', 403);
}

/** A role flag cannot invent a case outcome: new notifications require Admin's persisted handoff. */
export async function assertMarketplaceCaseNotice(req: Request, listingId: string, input: MarketplaceCaseNoticeInput): Promise<void> {
  const proof = MarketplaceCaseNoticeProofResponse.safeParse(await readAdministrativePayload(req, `/api/v1/admin/marketplace/reports/${input.caseId}/notice-proof`));
  if (!proof.success || proof.data.data.listingId !== listingId || JSON.stringify(proof.data.data.notice) !== JSON.stringify(input)) {
    throw new AppError('Case notification does not match a saved decision', 403);
  }
}
