import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { QuizSourceReleaseRequest, QuizSourceReleaseResponse } from '../contracts/dist/v1/quiz-source-release.js';
const require = createRequire(new URL('../contracts/package.json', import.meta.url));
const { z } = require('zod');
const jsonSchema = value => { const schema = z.toJSONSchema(value); delete schema.$schema; return schema; };
const contract = {
  version: '1.0.0', service: 'quiz-service',
  description: 'Owner-only fixed quiz payload releases. These do not grant marketplace publication, buyer access, or frozen media bytes.',
  $defs: { ReleaseRequest: jsonSchema(QuizSourceReleaseRequest), ReleaseResponse: jsonSchema(QuizSourceReleaseResponse) },
  endpoints: {
    capture: { method: 'POST', path: '/api/v1/quiz/:id/source-releases', authentication: 'current first-party account session',
      authorization: 'exact source owner; delegated draft credentials are insufficient', csrf: 'required for cookie authentication',
      requestBody: { $ref: '#/$defs/ReleaseRequest' }, response: { $ref: '#/$defs/ReleaseResponse' }, successStatus: 201,
      errors: [400, 401, 403, 404, 409, 413, 429, 503],
      semantics: 'Exact expectedUpdatedAt; transactional snapshot and parent fence; identical content address reuses one immutable record; twenty new releases per quiz per minute; private no-store response.' },
    manifest: { method: 'GET', path: '/api/v1/quiz/:id/source-releases/:releaseId', authentication: 'current first-party account session',
      authorization: 'recorded source owner only, including after source deletion', response: { $ref: '#/$defs/ReleaseResponse' },
      successStatus: 200, errors: [400, 401, 403, 404, 503],
      semantics: 'Returns an integrity-checked manifest only; no answer payload, file URL or entitlement. Cross-owner/quiz requests return 404.' },
  },
};
const target = new URL('../contracts/quiz-source-releases-api.v1.json', import.meta.url);
const content = `${JSON.stringify(contract, null, 2)}\n`;
if (process.argv.includes('--check')) {
  if (await readFile(target, 'utf8') !== content) throw new Error('Quiz source release API contract is stale');
  console.log('Quiz source release API contract is current');
} else await writeFile(target, content);
