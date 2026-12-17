import { createHash } from 'node:crypto';
import { MarketplaceSourcePreparationSnapshot } from '@quizfocus/contracts/v1/marketplace-source-preparation.js';
export const preparationDigest = (text: string): string => createHash('sha256').update(text).digest('hex');
export const preparationHash = (snapshot: MarketplaceSourcePreparationSnapshot): string =>
  preparationDigest(JSON.stringify(MarketplaceSourcePreparationSnapshot.parse(snapshot)));
