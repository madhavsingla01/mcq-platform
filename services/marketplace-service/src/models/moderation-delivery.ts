import mongoose from 'mongoose';

// A small durable handoff within the document changed by the decision. Delivery uses the existing outbox.
export const pendingModerationSchema = new mongoose.Schema({
  eventId: { type: String, required: true }, timestamp: { type: Date, required: true },
  recipientId: { type: String, required: true }, actorId: { type: String, required: true }, subjectId: { type: String, required: true },
  subjectType: { type: String, enum: ['listing', 'organization'], required: true }, title: { type: String, required: true, maxlength: 200 },
  decision: { type: String, enum: ['approved', 'rejected', 'verification_required', 'suspended', 'taken_down', 'reinstated', 'report_resolved', 'appeal_accepted', 'appeal_rejected'], required: true },
  notes: { type: String, maxlength: 500, default: '' },
  revisionNumber: { type: Number, min: 0 },
  previousRestriction: { type: String, enum: ['none', 'suspended', 'taken_down'] },
  category: { type: String, enum: ['policy', 'copyright', 'security'] },
  caseId: { type: String },
}, { _id: false });

export const moderationFeedbackSchema = new mongoose.Schema({
  decision: { type: String, enum: ['approved', 'rejected', 'verification_required'], required: true },
  notes: { type: String, maxlength: 500, default: '' }, decidedAt: { type: Date, required: true },
}, { _id: false });
