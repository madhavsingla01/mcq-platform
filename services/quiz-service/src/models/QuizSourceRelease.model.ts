import mongoose from 'mongoose';
import { QuizSourcePayload } from '@quizfocus/contracts/v1/quiz-source-release.js';
import { quizSourceHash, quizReleaseId } from '../services/quiz/sourceReleaseHash.js';

interface SourceRelease { quizId: mongoose.Types.ObjectId; ownerId: mongoose.Types.ObjectId; hash: string;
  payload: QuizSourcePayload; createdAt: Date }
const schema = new mongoose.Schema<SourceRelease>({
  quizId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  hash: { type: String, required: true, immutable: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true, select: false },
  createdAt: { type: Date, default: Date.now, immutable: true },
}, { strict: 'throw', versionKey: false, minimize: false });
schema.index({ ownerId: 1, quizId: 1, createdAt: -1 });
schema.pre('validate', function () {
  const result = QuizSourcePayload.safeParse(this.payload);
  if (!result.success || result.data.quizId !== String(this.quizId) || result.data.ownerId !== String(this.ownerId) ||
      quizSourceHash(result.data) !== this.hash || quizReleaseId(this.hash) !== String(this._id))
    throw new Error('Invalid quiz source release');
});
schema.pre('save', function () { if (!this.isNew) throw new Error('Quiz source releases are immutable'); });
schema.pre('deleteOne', { document: true, query: false }, function () { throw new Error('Quiz source releases are immutable'); });
schema.pre('bulkWrite', function () { throw new Error('Quiz source releases are immutable'); });
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'], function () {
  throw new Error('Quiz source releases are immutable');
});
const QuizSourceRelease = mongoose.model<SourceRelease>('QuizSourceRelease', schema);
export default QuizSourceRelease;
