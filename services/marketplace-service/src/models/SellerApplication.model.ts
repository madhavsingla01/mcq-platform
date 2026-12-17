import mongoose from 'mongoose';
import { SellerApplicationState } from '@quizfocus/contracts/v1/seller.js';
import { sellerEventSchema } from './seller-event.schema.js';

const encryptedFieldsSchema = new mongoose.Schema({
  keyId: { type: String, required: true, maxlength: 60 }, iv: { type: String, required: true, maxlength: 24 },
  tag: { type: String, required: true, maxlength: 32 }, ciphertext: { type: String, required: true, maxlength: 32768 },
}, { _id: false, strict: 'throw' });
const sellerApplicationSchema = new mongoose.Schema({
  schemaVersion: { type: Number, enum: [1], default: 1, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  state: { type: String, enum: SellerApplicationState.options, default: 'DRAFT', required: true },
  // Public URL reservation only. Legal, business and contact details remain encrypted.
  storeSlug: { type: String, minlength: 3, maxlength: 60, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ },
  encryptedFields: { type: encryptedFieldsSchema, required: true, select: false },
  policyVersion: { type: String, maxlength: 80, default: null },
  agreementVersion: { type: String, maxlength: 80, default: null },
  agreementAcceptedAt: { type: Date, default: null },
  submittedAt: { type: Date, default: null },
  currentSubmission: { type: Number, min: 0, default: 0 },
  submissions: { type: [new mongoose.Schema({
    number: { type: Number, required: true }, fields: { type: encryptedFieldsSchema, required: true },
    policyVersion: { type: String, required: true }, agreementVersion: { type: String, required: true },
    agreementAcceptedAt: { type: Date, required: true }, submittedAt: { type: Date, required: true },
  }, { _id: false, strict: 'throw' })], default: [], select: false },
  missingFields: { type: [String], default: [] },
  decisionReason: { type: String, maxlength: 1000, default: '' },
  decisionReasonEncrypted: { type: encryptedFieldsSchema, default: null, select: false },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
  decidedAt: { type: Date, default: null },
  approvalEventId: { type: String, default: null },
  pendingSellerEvents: { type: [sellerEventSchema], default: [], select: false },
  writeWindowAt: { type: Date, select: false }, writeWindowCount: { type: Number, default: 0, select: false },
  appeals: { type: [new mongoose.Schema({
    eventId: { type: String, required: true }, submissionNumber: { type: Number, required: true },
    reasonEncrypted: { type: encryptedFieldsSchema, required: true }, openedAt: { type: Date, required: true },
    previousReviewer: { type: mongoose.Schema.Types.ObjectId, required: true },
    resolvedAt: { type: Date, default: null }, resolvedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    decision: { type: String, enum: SellerApplicationState.options, default: null },
  }, { _id: false, strict: 'throw' })], default: [], select: false },
  history: { type: [new mongoose.Schema({
    eventId: { type: String, required: true }, action: { type: String, enum: ['DRAFT_SAVED', 'DRAFT_RESTARTED', 'SUBMITTED', 'WITHDRAWN', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'APPROVED', 'REJECTED', 'APPEALED'], required: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, required: true }, at: { type: Date, required: true },
    reasonEncrypted: { type: encryptedFieldsSchema, default: null }, missingFields: { type: [String], default: [] },
  }, { _id: false, strict: 'throw' })], default: [], select: false },
}, { timestamps: true, optimisticConcurrency: true, strict: 'throw' });
sellerApplicationSchema.index({ userId: 1 }, { unique: true });
sellerApplicationSchema.index({ storeSlug: 1 }, { unique: true, partialFilterExpression: { storeSlug: { $type: 'string' } } });
sellerApplicationSchema.index({ state: 1, submittedAt: 1, _id: 1 });
sellerApplicationSchema.index({ 'pendingSellerEvents.eventId': 1 }, { sparse: true });

export const SellerApplication = mongoose.models.SellerApplication
  ? mongoose.model<mongoose.InferSchemaType<typeof sellerApplicationSchema>>('SellerApplication')
  : mongoose.model('SellerApplication', sellerApplicationSchema);
export default SellerApplication;
