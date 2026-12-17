import { createHash } from 'node:crypto';
import { MarketplacePurchaseSnapshot, type MarketplacePurchaseSnapshot as Snapshot } from '@quizfocus/contracts/v1/marketplace-version.js';

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
function canonical(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (record(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  throw new Error('Invalid purchase snapshot JSON');
}
export const purchaseSnapshotHash = (snapshot: Snapshot) => createHash('sha256').update(canonical(MarketplacePurchaseSnapshot.parse(snapshot))).digest('hex');
export const purchaseVersionIdentifier = (hash: string) => createHash('sha256').update(`purchase-version-v1:${hash}`).digest('hex').slice(0, 24);
