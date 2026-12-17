import { ProfileAccessResponse, ProfileFollowResponse, ProfileIdentifier } from '@quizfocus/contracts/v1/profile.js';
import { AppError } from '../middleware/error.middleware.js';

function socialOrigin() {
  try {
    const origin = new URL(process.env.SOCIAL_FEED_SERVICE_URL || (process.env.NODE_ENV === 'production' ? '' : 'http://127.0.0.1:5010'));
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash)
      throw new Error('Invalid social origin');
    return origin;
  } catch { throw new AppError('Profile access verification is not configured', 503); }
}

async function socialRequest(path: string, token: string, method: 'GET' | 'POST' | 'DELETE', requestId?: string) {
  if (!token) throw new AppError('Authentication required', 401);
  let response: Response;
  try {
    response = await fetch(new URL(path, socialOrigin()), {
      method, redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json',
        ...(requestId && /^[\w.-]{1,100}$/u.test(requestId) ? { 'X-Request-ID': requestId } : {}) },
    });
  } catch (error: unknown) {
    if (error instanceof AppError) throw error;
    throw new AppError('Profile updates are temporarily unavailable', 503);
  }
  if (response.status >= 500) {
    await response.body?.cancel();
    throw new AppError('Profile updates are temporarily unavailable', 503);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new AppError('Profile service returned an invalid response', 502);
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const next = await reader.read(); if (next.done) break;
      size += next.value.byteLength;
      if (size > 65536) throw new AppError('Profile service returned an invalid response', 502);
      chunks.push(next.value);
    }
  } catch (error: unknown) {
    if (error instanceof AppError) throw error;
    throw new AppError('Profile updates are temporarily unavailable', 503);
  } finally { await reader.cancel().catch(() => {}); }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AppError('Profile service returned an invalid response', 502); }
  if (!response.ok) {
    const message = typeof body === 'object' && body !== null && 'message' in body && typeof body.message === 'string' && body.message.length <= 500
      ? body.message : 'Profile operation was not permitted';
    throw new AppError(message, [400, 401, 403, 404, 409, 429].includes(response.status) ? response.status : 502);
  }
  return body;
}

export async function profileAccess(actorId: string, targetId: string, token: string, requestId?: string) {
  if (!/^[a-f\d]{24}$/i.test(actorId) || !/^[a-f\d]{24}$/i.test(targetId)) throw new AppError('Invalid profile identity', 400);
  const parsed = ProfileAccessResponse.safeParse(await socialRequest(`/api/v1/social/users/${targetId}/access`, token, 'GET', requestId));
  if (!parsed.success || parsed.data.data.actorId !== actorId || parsed.data.data.targetId !== targetId)
    throw new AppError('Profile service returned an invalid access response', 502);
  return parsed.data.data;
}

export async function changeProfileFollow(identifier: string, token: string, method: 'POST' | 'DELETE', requestId?: string) {
  const target = ProfileIdentifier.safeParse(identifier);
  if (!target.success) throw new AppError('Invalid profile identifier', 400);
  const parsed = ProfileFollowResponse.safeParse(await socialRequest(`/api/v1/social/users/${encodeURIComponent(target.data)}/follow`, token, method, requestId));
  if (!parsed.success || parsed.data.data.profile.isFollowing !== (method === 'POST'))
    throw new AppError('Profile service returned an invalid follow response', 502);
  return parsed.data;
}
