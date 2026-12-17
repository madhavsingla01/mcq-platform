import type { MediaAssetRecord } from '../models/MediaAsset.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { isRecord } from '../utils/requestValues.js';

export const assetIdPattern = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
export function assetIds(value: unknown, max = 512): string[] {
  const validId = (id: unknown): id is string => typeof id === 'string' && assetIdPattern.test(id);
  if (!Array.isArray(value) || value.length > max || !value.every(validId)) throw new AppError('Invalid media references', 400);
  return [...new Set(value)];
}

export function parseRange(header: string | undefined, size: number) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) throw new AppError('Requested media range is unavailable', 416);
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] ? (match[2] ? Math.min(Number(match[2]), size - 1) : size - 1) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= size) throw new AppError('Requested media range is unavailable', 416);
  return { start, end };
}

const timestamp = (value: string) => {
  const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(value);
  if (!match) throw new AppError('Captions need valid WebVTT timestamps', 400);
  return Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000;
};
export function sanitizeWebVtt(buffer: Uint8Array, maxDuration = 300) {
  let source;
  try { source = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'); }
  catch { throw new AppError('Captions must be UTF-8 WebVTT', 400); }
  if (!/^WEBVTT(?:\n|$)/.test(source)) throw new AppError('Upload a WebVTT file beginning with WEBVTT', 400);
  const blocks = source.slice(6).trim().split(/\n\s*\n/);
  const cues = []; let previousStart = -1; let duration = 0;
  for (const block of blocks) {
    if (block.startsWith('NOTE')) continue;
    const lines = block.split('\n');
    if (!lines[0]?.includes('-->')) lines.shift();
    const match = /^(\S+)\s+-->\s+(\S+)$/.exec(lines.shift() || '');
    const [, startTime, endTime] = match ?? [];
    if (!startTime || !endTime) throw new AppError('Captions contain an invalid cue. Use plain WebVTT cues without styling', 400);
    const start = timestamp(startTime), end = timestamp(endTime);
    if (start < previousStart || end <= start || end > maxDuration + 1 || cues.length >= 2000) throw new AppError('Caption cue timing exceeds the supported clip duration or order', 400);
    const text = lines.join('\n').replace(/<[^>]*>/g, '').trim();
    if (!text || text.length > 2000) throw new AppError('Every caption cue needs meaningful text', 400);
    cues.push(`${startTime} --> ${endTime}\n${text}`); previousStart = start; duration = Math.max(duration, end);
  }
  if (!cues.length) throw new AppError('Captions need at least one timed cue', 400);
  return { text: 'WEBVTT\n\n' + cues.join('\n\n') + '\n', duration };
}

export const publicClip = (asset: Pick<MediaAssetRecord, '_id' | 'kind' | 'status' | 'failureCode' | 'content'>) => ({
  _id: String(asset._id), kind: asset.kind, status: asset.status,
  failureCode: asset.failureCode || '', duration: asset.content?.duration || 0,
  hasAudio: asset.content?.hasAudio === true,
  animated: asset.content?.animated === true,
  width: asset.content?.width || 0, height: asset.content?.height || 0,
});

export const questionAssetFilter = {
  purpose: { $ne: 'chat-attachment' },
  $or: [{ kind: { $in: ['audio', 'video', 'captions'] } }, { kind: 'image', purpose: 'quiz-clip' }],
};

const assetFields = ['assetId', 'captionAssetId', 'describedAssetId', 'describedCaptionAssetId'] as const;
export function referencedAssets(questions: readonly unknown[] | null | undefined, includePending = false) {
  const ids = new Set<string>();
  const fields = includePending ? [...assetFields, 'pendingAssetId' as const] : assetFields;
  for (const question of questions || []) {
    if (!isRecord(question)) continue;
    const options: unknown[] = Array.isArray(question.options) ? question.options : [];
    for (const item of [question, ...options]) {
      if (!isRecord(item) || !Array.isArray(item.accessibilityMedia)) continue;
      for (const clip of item.accessibilityMedia) {
        if (!isRecord(clip)) continue;
        for (const field of fields) {
          const id = clip[field];
          if (typeof id === 'string' && assetIdPattern.test(id)) ids.add(id);
        }
      }
    }
  }
  return ids;
}
