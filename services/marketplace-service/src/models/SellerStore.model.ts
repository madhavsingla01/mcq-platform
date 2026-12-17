import mongoose from 'mongoose';

const storeSchema = new mongoose.Schema({ schemaVersion: { type: Number, enum: [1], required: true, default: 1 },
  userId: { type: mongoose.Schema.Types.ObjectId, required: true }, sellerAccountId: { type: mongoose.Schema.Types.ObjectId, required: true },
  slug: { type: String, required: true, minlength: 3, maxlength: 60, immutable: true },
  name: { type: String, required: true, minlength: 2, maxlength: 80 }, description: { type: String, maxlength: 2000, default: '' },
  logoAssetId: { type: String, default: null }, bannerAssetId: { type: String, default: null }, categories: { type: [String], default: [] },
  featuredListingIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  supportEmail: { type: String, maxlength: 254, default: null }, supportUrl: { type: String, maxlength: 500, default: null },
  policies: { type: new mongoose.Schema({ about: { type: String, maxlength: 2000, default: '' }, refunds: { type: String, maxlength: 2000, default: '' },
    support: { type: String, maxlength: 2000, default: '' } }, { _id: false, strict: 'throw' }), required: true },
  isPublished: { type: Boolean, required: true, default: false },
  history: { type: [new mongoose.Schema({ eventId: { type: String, required: true }, actorId: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, enum: ['CREATED', 'UPDATED', 'PUBLISHED', 'UNPUBLISHED'], required: true }, at: { type: Date, required: true },
  }, { _id: false, strict: 'throw' })], default: [], select: false },
}, { timestamps: true, strict: 'throw', optimisticConcurrency: true });
storeSchema.index({ userId: 1 }, { unique: true });
storeSchema.index({ sellerAccountId: 1 }, { unique: true });
storeSchema.index({ slug: 1 }, { unique: true });
storeSchema.index({ isPublished: 1, updatedAt: -1 });
export default mongoose.models.SellerStore ? mongoose.model<mongoose.InferSchemaType<typeof storeSchema>>('SellerStore') : mongoose.model('SellerStore', storeSchema);
