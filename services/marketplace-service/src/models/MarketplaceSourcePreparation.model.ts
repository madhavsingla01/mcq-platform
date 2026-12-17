import mongoose from 'mongoose';
import { MarketplaceSourcePreparationSnapshot } from '@quizfocus/contracts/v1/marketplace-source-preparation.js';
import { preparationHash } from '../services/source-preparation-hash.js';
interface Preparation { listingId: mongoose.Types.ObjectId; sellerId: mongoose.Types.ObjectId; keyHash: string; requestHash: string;
  hash: string; snapshot: MarketplaceSourcePreparationSnapshot; createdAt: Date }
const schema = new mongoose.Schema<Preparation>({
  listingId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true }, sellerId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  keyHash: { type: String, required: true, immutable: true, select: false }, requestHash: { type: String, required: true, immutable: true, select: false },
  hash: { type: String, required: true, immutable: true }, snapshot: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  createdAt: { type: Date, default: Date.now, immutable: true },
}, { strict: 'throw', versionKey: false, minimize: false });
schema.index({ sellerId: 1, listingId: 1, createdAt: -1 });
schema.pre('validate', function () {
  const result = MarketplaceSourcePreparationSnapshot.safeParse(this.snapshot);
  if (!result.success || preparationHash(result.data) !== this.hash || result.data.listingId !== String(this.listingId) ||
    result.data.sellerId !== String(this.sellerId) || !/^[a-f\d]{64}$/.test(this.keyHash) || this.keyHash.slice(0, 24) !== String(this._id) ||
    !/^[a-f\d]{64}$/.test(this.requestHash)) throw new Error('Invalid source preparation record');
});
schema.pre('save', function () { if (!this.isNew) throw new Error('Source preparations are immutable'); });
schema.pre('bulkWrite', function () { throw new Error('Source preparations are immutable'); });
schema.pre('deleteOne', { document: true, query: false }, function () { throw new Error('Source preparations are immutable'); });
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'], function () {
  throw new Error('Source preparations are immutable');
});
export default mongoose.model<Preparation>('MarketplaceSourcePreparation', schema);
