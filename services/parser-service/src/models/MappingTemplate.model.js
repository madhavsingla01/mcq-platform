import mongoose from 'mongoose';

const mappingTemplateSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
    fileType: {
      type: String,
      enum: ['csv', 'tsv', 'xlsx', 'xls', 'json', 'txt', 'pdf', 'docx', 'bundle', 'any'],
      default: 'any',
    },
    parsingOptions: {
      sheetName: { type: String, default: '' },
      sheetIndex: { type: Number, default: 0 },
      delimiter: { type: String, default: 'auto' },
      encoding: { type: String, default: 'utf-8' },
      hasHeader: { type: Boolean, default: true },
    },
    columnMapping: {
      question: { type: String, required: true, trim: true },
      options: { type: [String], default: [] },
      answer: { type: String, required: true, trim: true },
      explanation: { type: String, default: '' },
      topic: { type: String, default: '' },
      difficulty: { type: String, default: '' },
      marks: { type: String, default: '' },
      negativeMarks: { type: String, default: '' },
      questionType: { type: String, default: '' },
      section: { type: String, default: '' },
      tags: { type: String, default: '' },
      serial: { type: String, default: '' },
      media: { type: String, default: '' },
    },
    defaultQuizSettings: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    lastUsedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

mappingTemplateSchema.index({ userId: 1, updatedAt: -1 });
mappingTemplateSchema.index({ userId: 1, name: 1 });

const MappingTemplate = mongoose.model('MappingTemplate', mappingTemplateSchema);
export default MappingTemplate;
