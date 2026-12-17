import mongoose from 'mongoose';

const reportSchema = new mongoose.Schema(
  {
    reporterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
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
      ref: 'User',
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
      ref: 'User',
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ targetType: 1, targetId: 1, status: 1 });
reportSchema.index({ reporterId: 1, createdAt: -1 });

// Avoid overwriting model if already registered
const Report = mongoose.models.ModerationReport || mongoose.model('ModerationReport', reportSchema);
export default Report;
