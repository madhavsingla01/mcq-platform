import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  listingId: { type: mongoose.Schema.Types.ObjectId, required: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, required: true },
  viewerKey: { type: String, required: true },
  day: { type: String, required: true },
  firstSeenAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  canPreview: { type: Boolean },
  previewedAt: { type: Date },
}, { collection: 'marketplacevisits' });

schema.index({ listingId: 1, viewerKey: 1, day: 1 }, { unique: true });
schema.index({ listingId: 1, viewerKey: 1, firstSeenAt: -1 });
schema.index({ sellerId: 1, day: 1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('MarketplaceVisit', schema);
