import { z } from 'zod';
import { successResponse } from './http.js';
import { ObjectId } from './domain.js';
export const MarketplaceImageVisibilityResponse = successResponse(z.object({ assetId: z.uuid(), ownerId: ObjectId, public: z.literal(true) }).strict());

export const MediaDeletionResponse = z.object({ success: z.literal(true), message: z.string() });

const viewIndex = z.coerce.number().int().min(0).max(10000).default(0);
export const SpreadsheetViewQuery = z.object({
  sheet: viewIndex, page: viewIndex, columnPage: viewIndex,
  listingId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
}).strict();
export const SpreadsheetViewJob = SpreadsheetViewQuery.omit({ listingId: true }).extend({
  assetId: z.uuid(), filename: z.string().min(1).max(255), fileHash: z.string().regex(/^[a-f\d]{64}$/i),
}).strict();
export const SpreadsheetPage = z.object({
  assetId: z.uuid(), name: z.string().max(255), sheet: z.int().min(0), page: z.int().min(0), columnPage: z.int().min(0),
  sheets: z.array(z.object({ index: z.int().min(0), name: z.string().max(200),
    rows: z.int().min(0).max(10000), columns: z.int().min(0).max(16384) })).max(50),
  totalRows: z.int().min(0).max(10000), totalColumns: z.int().min(0).max(16384),
  headers: z.array(z.string().max(200)).max(20), rows: z.array(z.array(z.string().max(512)).max(20)).max(50),
  rowLimit: z.literal(50), columnLimit: z.literal(20), rowCap: z.literal(10000), cellLimit: z.literal(512),
  limited: z.boolean(),
}).refine(page => page.rows.every(row => row.length === page.headers.length), 'Spreadsheet columns do not match');
export const SpreadsheetPageResponse = successResponse(SpreadsheetPage);
export type SpreadsheetPageData = z.infer<typeof SpreadsheetPage>;
export const ValidatedImageUrlResponse = successResponse(z.object({
  valid: z.literal(true),
  url: z.url(),
  host: z.string(),
  extension: z.string().nullable(),
  secure: z.literal(true),
}));
