import { StudioConversionResponse, StudioDownloadsResponse, StudioRevenueQuerySchema, StudioRevenueResponse } from '@quizfocus/contracts/v1/analytics.js';
import type { z } from 'zod';
import env from '../config/env.js';
import { AppError } from '../middleware/error.middleware.js';

async function readMarketplaceReport<R extends { data: { range: { from: string; to: string } } }>(
  token: string, query: unknown, path: string, schema: z.ZodType<R>,
) {
  const parsedQuery = StudioRevenueQuerySchema.safeParse(query);
  if (!parsedQuery.success) throw new AppError('Enter both dates for the report', 400);
  const { from, to } = parsedQuery.data;
  const url = new URL(path, env.MARKETPLACE_SERVICE_URL);
  url.search = new URLSearchParams({ from, to }).toString();

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(3500),
      redirect: 'error',
    });
  } catch {
    throw new AppError('Marketplace report is temporarily unavailable', 503);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 400) throw new AppError('Choose a date range of up to 366 days ending today or earlier', 400);
    if (response.status === 401) throw new AppError('Authentication session unavailable', 401);
    throw new AppError('Marketplace report is temporarily unavailable', 503);
  }

  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success || parsed.data.data.range.from !== from || parsed.data.data.range.to !== to) {
    throw new AppError('Marketplace report is temporarily unavailable', 503);
  }
  return parsed.data;
}

export const readStudioRevenue = (token: string, query: unknown) =>
  readMarketplaceReport(token, query, '/api/v1/marketplace/seller/earnings/report', StudioRevenueResponse);
export const readStudioConversion = (token: string, query: unknown) =>
  readMarketplaceReport(token, query, '/api/v1/marketplace/seller/conversion/report', StudioConversionResponse);
export const readStudioDownloads = (token: string, query: unknown) =>
  readMarketplaceReport(token, query, '/api/v1/marketplace/seller/downloads/report', StudioDownloadsResponse);
