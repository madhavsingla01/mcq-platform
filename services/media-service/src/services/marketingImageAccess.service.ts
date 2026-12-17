import type { mongo } from 'mongoose';
import { MarketplaceImageVisibilityResponse } from '@quizfocus/contracts/v1/media.js';

/** Marketplace remains the authority for approval/privacy; Media checks only its own asset and owner binding. */
export async function publicMarketingImageAccess(db: mongo.Db | null | undefined, asset: { _id: string; ownerId: string; status?: string; sanitized?: boolean; deletedAt?: Date | null }, fetcher: typeof fetch = fetch) {
  if (!db || asset.status !== 'ready' || asset.sanitized !== true || asset.deletedAt) return false;
  const [store, listing] = await Promise.all([
    db.collection('sellerstores').findOne({ isPublished: true, $or: [{ logoAssetId: asset._id }, { bannerAssetId: asset._id }] }, { projection: { _id: 1 } }),
    db.collection('marketplacelistings').findOne({ coverAssetId: asset._id, status: 'published', deletedAt: null, 'restriction.state': { $nin: ['suspended', 'taken_down'] } }, { projection: { _id: 1 } }),
  ]);
  const candidate = store || listing;
  if (!candidate) return false;
  try {
    const origin = new URL(process.env.MARKETPLACE_SERVICE_URL || 'http://127.0.0.1:5013');
    if (!['https:', 'http:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) return false;
    const response = await fetcher(new URL(`/api/v1/marketplace/public-images/${encodeURIComponent(asset._id)}`, origin), { redirect: 'error', signal: AbortSignal.timeout(3000) });
    if (!response.ok || !response.body) { await response.body?.cancel(); return false; }
    const chunks: Uint8Array[] = []; let bytes = 0; const reader = response.body.getReader();
    try { for (;;) { const chunk = await reader.read(); if (chunk.done) break;
      bytes += chunk.value.byteLength; if (bytes > 2048) return false; chunks.push(chunk.value);
    } } finally { await reader.cancel(); }
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const checked = MarketplaceImageVisibilityResponse.safeParse(value);
    return checked.success && checked.data.data.assetId === asset._id && checked.data.data.ownerId === asset.ownerId;
  } catch { return false; }
}
