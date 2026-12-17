import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  schemaVersion: { type: Number, enum: [1], default: 1 },
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  provider: { type: String, enum: ['stripe', 'razorpay'], required: true },
  environment: { type: String, enum: ['test', 'live'], required: true },
  accountReference: { type: String, required: true, maxlength: 160, select: false },
  evidenceReference: { type: String, required: true, maxlength: 160, select: false },
  kind: { type: String, enum: ['identity', 'tax', 'bank'], required: true },
  country: { type: String, match: /^[A-Z]{2}$/, required: true },
  status: { type: String, enum: ['PENDING', 'VERIFIED', 'RESTRICTED'], required: true },
  observedAt: { type: Date, required: true }, validUntil: { type: Date, required: true },
}, { timestamps: true, strict: 'throw', optimisticConcurrency: true });
schema.index({ userId: 1, provider: 1, environment: 1, kind: 1 }, { unique: true });
schema.index({ userId: 1, country: 1, environment: 1, status: 1, validUntil: 1 });
export default mongoose.models.SellerVerification
  ? mongoose.model<mongoose.InferSchemaType<typeof schema>>('SellerVerification') : mongoose.model('SellerVerification', schema);
