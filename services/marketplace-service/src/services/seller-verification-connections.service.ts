import mongoose from 'mongoose';
import { SellerVerificationConnectionsResponse, SellerVerificationProviderId, SellerVerificationStatusResponse } from '@quizfocus/contracts/v1/seller.js';
import SellerVerification from '../models/SellerVerification.model.js';
import { AppError } from '../middleware/error.middleware.js';

/** Provider connections are intentionally absent until an approved adapter is configured and tested. */
export function sellerVerificationConnections() {
  return SellerVerificationConnectionsResponse.parse({ success: true, data: { providers: SellerVerificationProviderId.options.map(provider => ({
    provider, connected: false, environment: process.env.NODE_ENV === 'production' ? 'live' : 'test', kinds: [],
  })) } });
}
export async function sellerVerificationStatus(ownerId: string) {
  const application = await mongoose.connection.db?.collection('sellerapplications').findOne({ userId: new mongoose.Types.ObjectId(ownerId) }, { projection: { _id: 1 } });
  if (!application) return SellerVerificationStatusResponse.parse({ success: true, data: { verifications: [] } });
  const rows = await SellerVerification.find({ userId: ownerId, environment: process.env.NODE_ENV === 'production' ? 'live' : 'test' })
    .select('provider kind country status observedAt validUntil').sort({ observedAt: -1 }).limit(6).lean();
  return SellerVerificationStatusResponse.parse({ success: true, data: { verifications: rows.map(row => ({ provider: row.provider, kind: row.kind,
    country: row.country, status: row.validUntil <= new Date() ? 'EXPIRED' : row.status,
    observedAt: row.observedAt.toISOString(), validUntil: row.validUntil.toISOString(),
  })) } });
}
export function requireConnectedVerificationProvider(): never {
  throw new AppError('Seller verification provider is not connected. Configure and verify a provider adapter before starting onboarding or accepting callbacks.', 503);
}
