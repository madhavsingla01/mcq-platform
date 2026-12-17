import mongoose, { Schema, type Document, type Types } from 'mongoose';

export type RevisionSource = 'autosave' | 'manual_draft' | 'publish' | 'edit' | 'restore';

export interface IRevisionOptionSnapshot {
  optionId: string;
  label: string;
  text: string;
  isCorrect: boolean;
  accessibilityMedia: Record<string, unknown>[];
}

export interface IRevisionSectionSnapshot {
  id: string;
  title: string;
  description: string;
  orderIndex: number;
}

export interface IRevisionQuestionSnapshot {
  questionNumber: number;
  orderIndex: number;
  questionText: string;
  questionType: string;
  options: IRevisionOptionSnapshot[];
  correctAnswer: unknown;
  explanation: string;
  explanationMedia: Record<string, unknown>[];
  marks: number;
  negativeMarks: number;
  difficulty: string;
  category: string;
  sectionId: string | null;
  tags: string[];
  accessibilityMedia: Record<string, unknown>[];
  sourceBankQuestionId: string | null;
}

export interface IRevisionSettingsSnapshot {
  timeLimit: number;
  timerMode: 'none' | 'soft' | 'strict';
  instantFeedback: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showExplanation: boolean;
  allowReview: boolean;
}

export interface IRevisionQuizSnapshot {
  title: string;
  description: string;
  category: string;
  difficulty: string;
  visibility: string;
  thumbnail: string;
  tags: string[];
  sections: IRevisionSectionSnapshot[];
  savedAsDraft: boolean;
  isChallenge: boolean;
  durationMinutes: number;
  deadlineAt: string | null;
  accessType: string;
  settings: IRevisionSettingsSnapshot;
  questions: IRevisionQuestionSnapshot[];
}

export interface IQuizRevision extends Document {
  quizId: Types.ObjectId;
  ownerId: Types.ObjectId;
  revision: number;
  source: RevisionSource;
  summary: string;
  contentHash: string;
  questionCount: number;
  totalMarks: number;
  snapshot: IRevisionQuizSnapshot;
  createdAt: Date;
  updatedAt: Date;
}

const quizRevisionSchema = new Schema<IQuizRevision>(
  {
    quizId: {
      type: Schema.Types.ObjectId,
      ref: 'Quiz',
      required: true,
      index: true,
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    revision: {
      type: Number,
      required: true,
      min: 1,
    },
    source: {
      type: String,
      enum: ['autosave', 'manual_draft', 'publish', 'edit', 'restore'],
      required: true,
      default: 'edit',
    },
    summary: {
      type: String,
      default: '',
      trim: true,
      maxlength: 240,
    },
    contentHash: {
      type: String,
      required: true,
      index: true,
    },
    questionCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalMarks: {
      type: Number,
      default: 0,
      min: 0,
    },
    snapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
  },
  { timestamps: true }
);

quizRevisionSchema.index({ quizId: 1, ownerId: 1, revision: -1 });
quizRevisionSchema.index({ quizId: 1, revision: -1 });

export const QuizRevision = mongoose.model<IQuizRevision>('QuizRevision', quizRevisionSchema);
export default QuizRevision;
