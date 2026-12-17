import mongoose from 'mongoose';
import { SellerAccountState } from '@quizfocus/contracts/v1/seller.js';
import { sellerEventSchema } from './seller-event.schema.js';

const sellerAccountSchema = new mongoose.Schema({
  schemaVersion: { type: Number, enum: [1], default: 1, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  applicationId: { type: mongoose.Schema.Types.ObjectId, required: true },
  approvalEventId: { type: String, maxlength: 36 },
  state: { type: String, enum: SellerAccountState.options, default: 'RESTRICTED', required: true },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  approvedAt: { type: Date, required: true },
  reason: { type: String, maxlength: 1000, default: '' },
  pendingSellerEvents: { type: [sellerEventSchema], default: [], select: false },
  reasonEncrypted: { type: new mongoose.Schema({ keyId: { type: String, required: true }, iv: { type: String, required: true },
    tag: { type: String, required: true }, ciphertext: { type: String, required: true, maxlength: 32768 },
  }, { _id: false, strict: 'throw' }), default: null, select: false },
  history: { type: [new mongoose.Schema({ eventId: { type: String, required: true },
    previousState: { type: String, enum: SellerAccountState.options, required: true },
    state: { type: String, enum: SellerAccountState.options, required: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, required: true }, at: { type: Date, required: true },
    reasonEncrypted: { type: new mongoose.Schema({ keyId: { type: String, required: true }, iv: { type: String, required: true },
      tag: { type: String, required: true }, ciphertext: { type: String, required: true, maxlength: 32768 },
    }, { _id: false, strict: 'throw' }), required: true },
  }, { _id: false, strict: 'throw' })], default: [], select: false },
  listingDuplicateWindowAt: { type: Date, default: null, select: false },
  listingDuplicateWindowCount: { type: Number, min: 0, default: 0, select: false },
  sourcePreparationWindowAt: { type: Date, default: null, select: false },
  sourcePreparationWindowCount: { type: Number, min: 0, default: 0, select: false },
  // Provider eligibility is intentionally not a seller-account state.
}, { timestamps: true, optimisticConcurrency: true, strict: 'throw' });
sellerAccountSchema.index({ userId: 1 }, { unique: true });
sellerAccountSchema.index({ applicationId: 1 }, { unique: true });
sellerAccountSchema.index({ state: 1, updatedAt: 1 });
sellerAccountSchema.index({ 'pendingSellerEvents.eventId': 1 }, { sparse: true });

export const SellerAccount = mongoose.models.SellerAccount
  ? mongoose.model<mongoose.InferSchemaType<typeof sellerAccountSchema>>('SellerAccount')
  : mongoose.model('SellerAccount', sellerAccountSchema);
export default SellerAccount;
