import mongoose from 'mongoose';

const moderationReportSchema = new mongoose.Schema(
  {
    reporterId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    reporterName: {
      type: String,
      default: 'Anonymous',
    },
    targetType: {
      type: String,
      required: true,
      enum: ['quiz', 'challenge', 'user', 'comment', 'question', 'feedback', 'marketplace_listing'],
      index: true,
    },
    targetId: {
      type: String,
      required: true,
      index: true,
    },
    targetTitle: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      required: true,
      enum: [
        'spam',
        'harassment',
        'inappropriate',
        'impersonation',
        'cheating',
        'copyright',
        'misinformation',
        'other',
      ],
      default: 'other',
      index: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['pending', 'in_review', 'action_taken', 'dismissed', 'appealed', 'closed'],
      default: 'pending',
      index: true,
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    resolutionAction: {
      type: String,
      enum: ['none', 'restricted', 'suspended', 'dismissed', 'warned'],
      default: 'none',
    },
    resolutionNotes: {
      type: String,
      default: '',
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    resolvedByName: {
      type: String,
      default: '',
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    listingComplaintKey: { type: String },
    appeals: { type: [new mongoose.Schema({
      statement: { type: String, required: true, maxlength: 2000 }, submittedAt: { type: Date, required: true },
      outcome: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending' },
      notes: { type: String, maxlength: 500, default: '' }, decidedAt: { type: Date, default: null },
    }, { _id: false })], default: [] },
    marketplaceHistory: { type: [new mongoose.Schema({
      actorId: { type: mongoose.Schema.Types.ObjectId, required: true }, action: { type: String, required: true },
      notes: { type: String, maxlength: 500, default: '' }, occurredAt: { type: Date, required: true },
    }, { _id: false })], default: [] },
    marketplaceNotice: { type: new mongoose.Schema({
      eventId: { type: String, required: true }, caseId: { type: String, required: true },
      decision: { type: String, enum: ['report_resolved', 'appeal_accepted', 'appeal_rejected'], required: true },
      notes: { type: String, required: true, maxlength: 500 },
    }, { _id: false }), default: null },
  },
  { timestamps: true, optimisticConcurrency: true }
);

moderationReportSchema.index({ status: 1, createdAt: -1 });
moderationReportSchema.index({ targetType: 1, targetId: 1, status: 1 });
moderationReportSchema.index({ listingComplaintKey: 1 }, { unique: true, sparse: true });

const ModerationReport = mongoose.model('ModerationReport', moderationReportSchema);
export default ModerationReport;
