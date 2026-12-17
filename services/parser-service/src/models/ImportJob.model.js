import mongoose from 'mongoose';

const importJobSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    guestSessionId: {
      type: String,
      default: null,
      index: true,
    },
    uploadId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Upload',
      required: true,
      index: true,
    },
    mappingTemplateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MappingTemplate',
      default: null,
    },
    sourceFile: {
      name: { type: String, default: '' },
      originalName: { type: String, default: '' },
      size: { type: Number, default: 0 },
      type: { type: String, default: '' },
      hash: { type: String, default: '' },
    },
    parsingOptions: {
      sheetName: { type: String, default: '' },
      sheetIndex: { type: Number, default: 0 },
      delimiter: { type: String, default: 'auto' },
      encoding: { type: String, default: 'utf-8' },
      hasHeader: { type: Boolean, default: true },
    },
    availableSheets: {
      type: [String],
      default: [],
    },
    headers: {
      type: [String],
      default: [],
    },
    columnMapping: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    status: {
      type: String,
      enum: [
        'queued',
        'inspecting',
        'parsing',
        'validating',
        'ready_for_review',
        'committing',
        'completed',
        'cancelled',
        'failed',
      ],
      default: 'queued',
      index: true,
    },
    progress: {
      processedRows: { type: Number, default: 0 },
      totalRows: { type: Number, default: 0 },
      validCount: { type: Number, default: 0 },
      invalidCount: { type: Number, default: 0 },
      warningCount: { type: Number, default: 0 },
      duplicateCount: { type: Number, default: 0 },
      excludedCount: { type: Number, default: 0 },
      percent: { type: Number, default: 0 },
    },
    checkpoint: {
      lastProcessedRow: { type: Number, default: 0 },
      chunkSize: { type: Number, default: 100 },
      heartbeatAt: { type: Date, default: null },
    },
    attemptCount: {
      type: Number,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      default: 3,
    },
    cancelRequested: {
      type: Boolean,
      default: false,
    },
    contentFingerprint: {
      type: String,
      default: null,
      index: true,
    },
    duplicateSummary: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({
        exactFileDuplicate: null,
        identicalContentDuplicate: null,
        questionDuplicateCount: 0,
        withinFileDuplicateCount: 0,
      }),
    },
    commitResult: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    errorMessage: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

importJobSchema.index({ userId: 1, createdAt: -1 });
importJobSchema.index({ guestSessionId: 1, createdAt: -1 });
importJobSchema.index({ status: 1, 'checkpoint.heartbeatAt': 1 });

const ImportJob = mongoose.model('ImportJob', importJobSchema);
export default ImportJob;
