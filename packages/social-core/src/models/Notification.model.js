import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    verb: {
      type: String,
      enum: ['followed', 'quiz_liked', 'commented', 'comment_liked', 'quiz_attempted', 'quiz_shared', 'marketplace_moderation', 'marketplace_commerce', 'marketplace_seller'],
      required: true,
      index: true,
    },
    quiz: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
      default: null,
    },
    comment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QuizComment',
      default: null,
    },
    sourceEventId: { type: String },
    sourceDigest: { type: String },
    readAt: {
      type: Date,
      default: null,
      index: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

notificationSchema.index({ recipient: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ sourceEventId: 1 }, { unique: true, sparse: true });

const Notification = mongoose.model('Notification', notificationSchema);
export default Notification;
