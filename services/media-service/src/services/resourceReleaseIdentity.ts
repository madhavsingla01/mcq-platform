import { createHash } from 'node:crypto';
import { MediaReleaseSnapshot } from '@quizfocus/contracts/v1/media-source-release.js';

export const releaseDigest = (value: string): string => createHash('sha256').update(value).digest('hex');
export const resourceReleaseHash = (snapshot: MediaReleaseSnapshot): string => releaseDigest(JSON.stringify(MediaReleaseSnapshot.parse(snapshot)));
export const resourceReleaseId = (hash: string): string => hash.slice(0, 24);
