import { z } from 'zod';
import { ObjectId } from './domain.js';
import { successResponse } from './http.js';

const digest = z.string().regex(/^[a-f\d]{64}$/);
export const EducationalResourceKind = z.enum(['document', 'spreadsheet', 'mcq_bank']);
export const EducationalResourceFormats: ReadonlyArray<{ extension: string; mimeType: string; kind: z.infer<typeof EducationalResourceKind> }> = [
  { extension: '.pdf', mimeType: 'application/pdf', kind: 'document' },
  { extension: '.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'spreadsheet' },
  { extension: '.csv', mimeType: 'text/csv', kind: 'spreadsheet' },
  { extension: '.json', mimeType: 'application/json', kind: 'mcq_bank' },
];
export const MediaReleaseRequest = z.object({ schemaVersion: z.literal(1), expectedUpdatedAt: z.iso.datetime() }).strict();
export const MediaReleaseSnapshot = z.object({
  schemaVersion: z.literal(1), ownerId: ObjectId, assetId: z.uuid(), sourceUpdatedAt: z.iso.datetime(),
  kind: EducationalResourceKind, filename: z.string().min(1).max(255).refine(value => !/[\\/\u0000-\u001f]/.test(value), 'Expected a plain filename'),
  mimeType: z.string().min(1).max(200), contentHash: digest, bytes: z.int().min(1).max(1024 ** 3),
  byteBinding: z.literal('sealed_original'),
}).strict().refine(value => EducationalResourceFormats.some(format => format.extension === value.filename.slice(value.filename.lastIndexOf('.')).toLowerCase() &&
  format.mimeType === value.mimeType && format.kind === value.kind), 'Resource file type does not match');
export type MediaReleaseSnapshot = z.infer<typeof MediaReleaseSnapshot>;
export const MediaReleaseManifest = z.object({
  schemaVersion: z.literal(1), id: ObjectId, hash: digest, snapshot: MediaReleaseSnapshot, createdAt: z.iso.datetime(),
}).strict();
export type MediaReleaseManifest = z.infer<typeof MediaReleaseManifest>;
export const MediaReleaseFailure = z.enum(['', 'SOURCE_UNAVAILABLE', 'SOURCE_CHANGED', 'STORAGE_UNAVAILABLE', 'COMMIT_UNAVAILABLE']);
export const MediaReleaseCaptureStatus = z.object({
  captureId: ObjectId, releaseId: ObjectId, state: z.enum(['pending', 'ready']), attempts: z.int().nonnegative(),
  lastFailureCode: MediaReleaseFailure, createdAt: z.iso.datetime(), release: MediaReleaseManifest.nullable(),
}).strict().superRefine((value, context) => {
  if ((value.state === 'ready') !== (value.release !== null) || (value.release && value.release.id !== value.releaseId))
    context.addIssue({ code: 'custom', message: 'Capture state and release do not match' });
});
export type MediaReleaseCaptureStatus = z.infer<typeof MediaReleaseCaptureStatus>;
export const MediaReleaseStorage = z.object({
  allocatedBytes: z.int().nonnegative(), allocatedReleases: z.int().nonnegative(), readyBytes: z.int().nonnegative(),
  readyReleases: z.int().nonnegative(), maximumBytes: z.int().positive(), maximumReleases: z.int().positive(),
}).strict().refine(value => value.readyBytes <= value.allocatedBytes && value.readyReleases <= value.allocatedReleases, 'Invalid release allocation');
export const MediaReleaseResponse = successResponse(MediaReleaseManifest);
export const MediaReleaseCaptureResponse = successResponse(MediaReleaseCaptureStatus);
export const MediaReleaseStorageResponse = successResponse(MediaReleaseStorage);
