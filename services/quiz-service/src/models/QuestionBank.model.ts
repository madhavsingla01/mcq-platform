import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IBankOption {
  optionId: string;
  label: string;
  text: string;
  isCorrect: boolean;
  accessibilityMedia?: unknown[];
}

export interface IQuestionBankItem extends Document {
  userId: Types.ObjectId;
  questionText: string;
  questionType: string;
  options: IBankOption[];
  correctAnswer?: unknown;
  explanation: string;
  category: string;
  difficulty: string;
  tags: string[];
  fingerprint: string;
  deduplicated?: boolean;
  version: number;
  sourceQuizId?: Types.ObjectId | null;
  accessibilityMedia: unknown[];
  createdAt: Date;
  updatedAt: Date;
}

const bankOptionSchema = new Schema<IBankOption>(
  {
    optionId: { type: String, default: () => new mongoose.Types.ObjectId().toHexString() },
    label: { type: String, required: true },
    text: { type: String, default: '' },
    isCorrect: { type: Boolean, default: false },
    accessibilityMedia: { type: [Schema.Types.Mixed], default: [] },
  },
  { _id: false }
);

const questionBankSchema = new Schema<IQuestionBankItem>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    questionText: {
      type: String,
      required: true,
      trim: true,
    },
    questionType: {
      type: String,
      enum: [
        'short_answer',
        'paragraph',
        'multiple_choice',
        'checkboxes',
        'dropdown',
        'file_upload',
        'linear_scale',
        'rating',
        'multiple_choice_grid',
        'tick_box_grid',
        'date',
        'time',
        'code',
        'coding_link',
      ],
      default: 'multiple_choice',
    },
    options: {
      type: [bankOptionSchema],
      default: [],
    },
    correctAnswer: {
      type: Schema.Types.Mixed,
    },
    explanation: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      trim: true,
      default: 'General',
      index: true,
    },
    difficulty: {
      type: String,
      enum: ['Beginner', 'Intermediate', 'Advanced', 'All Levels'],
      default: 'All Levels',
    },
    tags: {
      type: [String],
      default: [],
      index: true,
    },
    fingerprint: {
      type: String,
      required: true,
      index: true,
    },
    deduplicated: { type: Boolean },
    version: {
      type: Number,
      default: 1,
    },
    sourceQuizId: {
      type: Schema.Types.ObjectId,
      ref: 'Quiz',
      default: null,
    },
    accessibilityMedia: {
      type: [Schema.Types.Mixed],
      default: [],
    },
  },
  { timestamps: true }
);

// Compound index for instant owner-scoped duplicate detection
questionBankSchema.index({ userId: 1, fingerprint: 1 });
// Existing/forced duplicates remain intact; new ordinary writes reserve a semantic fingerprint atomically.
questionBankSchema.index({ userId: 1, fingerprint: 1 }, { name: 'bank_owner_semantic_unique', unique: true,
  partialFilterExpression: { deduplicated: true } });
questionBankSchema.index({ userId: 1, createdAt: -1 });

export const QuestionBank = mongoose.model<IQuestionBankItem>('QuestionBank', questionBankSchema);
export default QuestionBank;
