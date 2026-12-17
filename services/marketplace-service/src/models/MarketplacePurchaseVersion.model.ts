import mongoose from 'mongoose';
import { MarketplacePurchaseSnapshot } from '@quizfocus/contracts/v1/marketplace-version.js';
import { purchaseSnapshotHash, purchaseVersionIdentifier } from '../services/purchase-snapshot-hash.js';

interface PurchaseVersion { listingId: mongoose.Types.ObjectId; sellerId: mongoose.Types.ObjectId;
  hash: string; snapshot: MarketplacePurchaseSnapshot; createdAt: Date }
const schema = new mongoose.Schema<PurchaseVersion>({ listingId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  hash: { type: String, required: true, match: /^[a-f\d]{64}$/, immutable: true },
  snapshot: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true }, createdAt: { type: Date, default: Date.now, immutable: true },
}, { strict: 'throw', versionKey: false });
schema.index({ listingId: 1, createdAt: -1, _id: -1 });
schema.pre('validate', function () {
  const result = MarketplacePurchaseSnapshot.safeParse(this.snapshot);
  if (!result.success || result.data.listingId !== String(this.listingId) || result.data.sellerId !== String(this.sellerId) ||
      purchaseSnapshotHash(result.data) !== this.hash || String(this._id) !== purchaseVersionIdentifier(this.hash)) throw new Error('Invalid purchase version metadata');
});
schema.pre('save', function () { if (!this.isNew) throw new Error('Purchase versions are immutable'); });
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'], function () {
  throw new Error('Purchase versions are immutable');
});
const MarketplacePurchaseVersion: mongoose.Model<PurchaseVersion> = mongoose.models.MarketplacePurchaseVersion ? mongoose.model<PurchaseVersion>('MarketplacePurchaseVersion')
  : mongoose.model<PurchaseVersion>('MarketplacePurchaseVersion', schema);
export default MarketplacePurchaseVersion;
