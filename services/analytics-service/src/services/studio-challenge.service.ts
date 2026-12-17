import { StudioChallengeQuerySchema, StudioChallengeResponse } from '@quizfocus/contracts/v1/analytics.js';
import env from '../config/env.js';
import { AppError } from '../middleware/error.middleware.js';

export async function readStudioChallenge(token: string, input: unknown) {
  const parsed = StudioChallengeQuerySchema.safeParse(input);
  if (!parsed.success) throw new AppError('Choose a challenge and valid report dates', 400);
  const { contentId, ...dates } = parsed.data;
  const url = new URL(`/api/v1/attempts/studio-challenge/${contentId}`, env.ATTEMPT_SERVICE_URL);
  url.search = new URLSearchParams(dates).toString();
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
  } catch {
    throw new AppError('Challenge report is temporarily unavailable', 503);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 400) throw new AppError('Choose a date range of up to 366 days ending today or earlier', 400);
    if (response.status === 401 || response.status === 403) throw new AppError('Authentication session unavailable', 401);
    if (response.status === 404) throw new AppError('Challenge report not found', 404);
    throw new AppError('Challenge report is temporarily unavailable', 503);
  }
  const result = StudioChallengeResponse.safeParse(await response.json().catch(() => null));
  if (!result.success) throw new AppError('Challenge report is temporarily unavailable', 503);
  return result.data;
}
