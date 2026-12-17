import {
  StudioRetentionBenchmarkQuery, StudioRetentionBenchmarkResponse, StudioRetentionQuerySchema, StudioRetentionResponse,
} from '@quizfocus/contracts/v1/analytics.js';
import env from '../config/env.js';
import { AppError } from '../middleware/error.middleware.js';

export async function readStudioRetention(token: string, input: unknown) {
  const parsed = StudioRetentionQuerySchema.safeParse(input);
  if (!parsed.success) throw new AppError('Choose a quiz and valid report dates', 400);
  const { contentId, ...filters } = parsed.data;
  const url = new URL(`/api/v1/attempts/studio-retention/${contentId}`, env.ATTEMPT_SERVICE_URL);
  url.search = new URLSearchParams(filters).toString();
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
  } catch {
    throw new AppError('Quiz retention is temporarily unavailable', 503);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 400) throw new AppError('Choose a date range of up to 366 days ending today or earlier', 400);
    if (response.status === 401) throw new AppError('Authentication session unavailable', 401);
    if (response.status === 404) throw new AppError('Quiz retention report not found', 404);
    throw new AppError('Quiz retention is temporarily unavailable', 503);
  }
  const result = StudioRetentionResponse.safeParse(await response.json().catch(() => null));
  if (!result.success) throw new AppError('Quiz retention is temporarily unavailable', 503);
  return result.data;
}

export async function readStudioRetentionBenchmark(token: string, input: unknown) {
  const parsed = StudioRetentionBenchmarkQuery.safeParse(input);
  if (!parsed.success) throw new AppError('Choose a quiz to compare', 400);
  const url = new URL(`/api/v1/attempts/studio-retention-benchmark/${parsed.data.contentId}`, env.ATTEMPT_SERVICE_URL);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5500), redirect: 'error',
    });
  } catch {
    throw new AppError('Retention benchmark is temporarily unavailable', 503);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) throw new AppError('Authentication session unavailable', 401);
    if (response.status === 404) throw new AppError('Quiz retention report not found', 404);
    throw new AppError('Retention benchmark is temporarily unavailable', 503);
  }
  const result = StudioRetentionBenchmarkResponse.safeParse(await response.json().catch(() => null));
  if (!result.success) throw new AppError('Retention benchmark is temporarily unavailable', 503);
  return result.data;
}
