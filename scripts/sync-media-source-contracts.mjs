import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { MediaReleaseRequest, MediaReleaseResponse, MediaReleaseCaptureResponse, MediaReleaseStorageResponse, EducationalResourceFormats } from '../contracts/dist/v1/media-source-release.js';
const require = createRequire(new URL('../contracts/package.json', import.meta.url)), { z } = require('zod');
const schema = value => { const result = z.toJSONSchema(value); delete result.$schema; return result; };
const ref = name => ({ $ref: '#/$defs/' + name });
const contract = { version: '1.0.0', service: 'media-service', formats: EducationalResourceFormats,
  description: 'Private owner-scoped original-file capture. No buyer access or marketplace approval is granted. Pending reservations remain allocated for recovery.',
  authentication: 'current first-party account session; owner only; cookie writes require CSRF and allowed origin',
  $defs: { Request: schema(MediaReleaseRequest), ManifestResponse: schema(MediaReleaseResponse), CaptureResponse: schema(MediaReleaseCaptureResponse), StorageResponse: schema(MediaReleaseStorageResponse) },
  endpoints: {
    capture: { method: 'POST', path: '/api/v1/media/assets/:id/source-releases', requestBody: ref('Request'),
      requestHeaders: { 'Idempotency-Key': { type: 'string', format: 'uuid', required: true } },
      response: ref('CaptureResponse'), successStatus: 201, errors: [400, 401, 403, 404, 409, 413, 429, 503],
      responseHeaders: { 'X-Resource-Capture-Id': { description: 'Owner-bound capture ID on success and post-reservation failure; use status endpoint or retry the same key.' } },
      semantics: 'Uses exact owner status.updatedAt and canonical supported file policy. Twenty requests per owner per UTC minute across replicas; local byte work is bounded to two operations. Identical editions share one durable preservation allocation. Transactional Media storage and shared private file storage are required.' },
    status: { method: 'GET', path: '/api/v1/media/resource-release-captures/:captureId', response: ref('CaptureResponse'),
      semantics: 'Owner-only durable capture state, bounded attempts/failure code and completed manifest; no source path or file access token.' },
    manifest: { method: 'GET', path: '/api/v1/media/assets/:id/source-releases/:releaseId', response: ref('ManifestResponse'),
      semantics: 'Original owner metadata history, including after live source deletion. Integrity-checked database snapshot; not a current availability, download or license grant. Byte access verifies storage separately.' },
    storage: { method: 'GET', path: '/api/v1/media/resource-release-storage', response: ref('StorageResponse'),
      semantics: 'Owner-only logical preservation allowance. Pending and ready editions remain allocated; each distinct metadata edition is conservatively charged its original size even when matching bytes deduplicate.' },
  },
};
const target = new URL('../contracts/media-source-releases-api.v1.json', import.meta.url), output = JSON.stringify(contract, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (await readFile(target, 'utf8') !== output) throw new Error('Media source release API contract is stale');
  console.log('Media source release API contract is current');
} else await writeFile(target, output);
