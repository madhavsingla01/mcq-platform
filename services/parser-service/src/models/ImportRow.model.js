import mongoose from 'mongoose';

const rowErrorSchema = new mongoose.Schema(
  {
    field: { type: String, required: true },
    code: { type: String, required: true },
    message: { type: String, required: true },
    severity: { type: String, enum: ['error', 'warning'], default: 'error' },
  },
  { _id: false }
);

const importRowSchema = new mongoose.Schema(
  {
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ImportJob',
      required: true,
      index: true,
    },
    uploadId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Upload',
      required: true,
      index: true,
    },
    rowNumber: {
      type: Number,
      required: true,
    },
    rawData: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    normalizedQuestion: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    classification: {
      type: String,
      enum: ['valid', 'warning', 'error'],
      default: 'error',
      index: true,
    },
    errors: {
      type: [rowErrorSchema],
      default: [],
    },
    excluded: {
      type: Boolean,
      default: false,
      index: true,
    },
    duplicateInfo: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({
        isDuplicate: false,
        matchLevel: 'none',
        matchedQuestionId: null,
        matchedQuizId: null,
        matchedQuizTitle: null,
        duplicateOfRow: null,
      }),
    },
    questionFingerprint: {
      type: String,
      default: null,
      index: true,
    },
  },
  { timestamps: true, suppressReservedKeysWarning: true }
);

importRowSchema.index({ jobId: 1, rowNumber: 1 }, { unique: true });
importRowSchema.index({ jobId: 1, classification: 1, rowNumber: 1 });
importRowSchema.index({ jobId: 1, excluded: 1, rowNumber: 1 });

const ImportRow = mongoose.model('ImportRow', importRowSchema);
export default ImportRow;
