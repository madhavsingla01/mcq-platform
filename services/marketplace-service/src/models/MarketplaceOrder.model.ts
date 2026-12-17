import mongoose from 'mongoose';
import { pendingCommerceSchema } from './commerce-delivery.js';

const orderSchema = new mongoose.Schema({
  pendingCommerceEvents: { type: [pendingCommerceSchema], default: [], select: false },
  entitlementGrantPending: { type: Boolean, default: false, select: false },
  buyerReconciledAt: { type: Date, default: null },
  listingId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  purchaseVersionId: { type: mongoose.Schema.Types.ObjectId, default: null, immutable: true },
  purchaseVersionHash: { type: String, default: null, match: /^[a-f\d]{64}$/, immutable: true },
  analyticsVisitId: { type: mongoose.Schema.Types.ObjectId, select: false, index: true, sparse: true },
  buyerId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  idempotencyKey: { type: String, required: true },
  active: { type: Boolean, default: true },
  amountMinor: { type: Number, required: true, min: 1 },
  currency: { type: String, required: true, enum: ['USD', 'EUR', 'GBP', 'INR'] },
  licenseType: { type: String, enum: ['single_user', 'team', 'institutional'], default: 'single_user' },
  commissionMinor: { type: Number, required: true, min: 0 },
  sellerMinor: { type: Number, required: true, min: 0 },
  taxMinor: { type: Number, default: 0, min: 0 },
  status: { type: String, required: true, enum: ['pending', 'processing', 'checkout_open', 'completed',
    'failed', 'cancelled', 'refund_pending', 'refunded', 'disputed', 'chargeback'], default: 'pending', index: true },
  provider: { type: String, default: 'stripe' },
  providerSessionId: { type: String, unique: true, sparse: true },
  checkoutUrl: { type: String, default: null },
  paymentIntentId: { type: String, default: null, index: true },
  providerRefundId: { type: String, default: null },
  refundAttempt: { type: Number, default: 0, min: 0 },
  receiptUrl: { type: String, default: null },
  paidAt: { type: Date, default: null },
  refundedAt: { type: Date, default: null },
  listingTitle: { type: String, required: true },
  contentRefs: { type: [{ contentType: String, contentId: String }], required: true },
  failureCode: { type: String, default: null },
}, { timestamps: true, optimisticConcurrency: true });

orderSchema.index({ buyerId: 1, idempotencyKey: 1 }, { unique: true });
orderSchema.index({ buyerId: 1, listingId: 1, purchaseVersionId: 1 });
orderSchema.index({ 'pendingCommerceEvents.eventId': 1 }, { sparse: true });
orderSchema.index({ status: 1, entitlementGrantPending: 1, updatedAt: 1 },
  { name: 'pending_entitlement_grants', partialFilterExpression: { entitlementGrantPending: true } });
orderSchema.index({ buyerId: 1, listingId: 1, active: 1 }, { unique: true, partialFilterExpression: { active: true } });
orderSchema.index({ sellerId: 1, status: 1, createdAt: -1 });
orderSchema.index({ sellerId: 1, paidAt: 1 });
orderSchema.index({ sellerId: 1, refundedAt: 1 });

export type MarketplaceOrderRecord = mongoose.InferSchemaType<typeof orderSchema>;
export const MarketplaceOrder = mongoose.models.MarketplaceOrder
  ? mongoose.model<MarketplaceOrderRecord>('MarketplaceOrder')
  : mongoose.model('MarketplaceOrder', orderSchema);
export default MarketplaceOrder;
