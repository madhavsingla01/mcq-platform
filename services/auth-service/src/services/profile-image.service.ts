import { ProfileImageUrl, ProfileImageReferenceResponse } from '@quizfocus/contracts/v1/profile.js';
import { AppError } from '../middleware/error.middleware.js';

type Purpose = 'profile-avatar' | 'profile-banner';

/** Media owns upload validation and ownership; Auth never imports its persistence models. */
export async function validateProfileImage(value: string, purpose: Purpose, ownerId: string, token: string) {
  if (!value) return;
  if (!ProfileImageUrl.safeParse(value).success) throw new AppError('Upload a validated profile image before selecting it', 400);
  const assetId = value.split('/')[3];
  let origin: URL;
  try {
    origin = new URL(process.env.MEDIA_SERVICE_URL || (process.env.NODE_ENV === 'production' ? '' : 'http://127.0.0.1:5007'));
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Invalid origin');
  } catch { throw new AppError('Profile image verification is not configured', 503); }
  let response: Response;
  try {
    response = await fetch(new URL('/api/v1/media/profile-images/validate-reference', origin), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ assetId, purpose }),
    });
  } catch { throw new AppError('Profile image verification is temporarily unavailable', 503); }
  if (!response.ok) {
    await response.body?.cancel();
    throw new AppError(response.status === 401 ? 'Authentication session is unavailable' : 'Select an available image uploaded by your account for this profile field',
      response.status === 401 ? 401 : response.status === 403 || response.status === 404 || response.status === 400 ? 400 : 503);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new AppError('Profile image verification returned an invalid response', 502);
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const chunk = await reader.read(); if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 4096) throw new AppError('Profile image verification returned an invalid response', 502);
      chunks.push(chunk.value);
    }
  } catch (error: unknown) {
    if (error instanceof AppError) throw error;
    throw new AppError('Profile image verification is temporarily unavailable', 503);
  } finally { await reader.cancel().catch(() => {}); }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AppError('Profile image verification returned an invalid response', 502); }
  const parsed = ProfileImageReferenceResponse.safeParse(body);
  if (!parsed.success || parsed.data.data.ownerId !== ownerId || parsed.data.data.assetId !== assetId ||
      parsed.data.data.purpose !== purpose || parsed.data.data.url !== value) throw new AppError('Profile image verification did not match the requested image', 502);
}
