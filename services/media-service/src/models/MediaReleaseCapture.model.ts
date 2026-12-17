import mongoose from 'mongoose';
import type { MediaReleaseSnapshot } from '@quizfocus/contracts/v1/media-source-release.js';

interface CaptureDraft { ownerId: string; assetId: string; hash: string; snapshot: MediaReleaseSnapshot; sourcePath: string;
  state: 'pending' | 'ready'; leaseToken?: string; leaseUntil?: Date; nextAttemptAt: Date;
  attempts: number; lastFailureCode: string; createdAt: Date; updatedAt: Date }
const draft = new mongoose.Schema<CaptureDraft>({
  ownerId: { type: String, required: true, immutable: true }, assetId: { type: String, required: true, immutable: true },
  hash: { type: String, required: true, immutable: true }, snapshot: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  sourcePath: { type: String, required: true, immutable: true, select: false }, state: { type: String, enum: ['pending', 'ready'], default: 'pending', required: true },
  leaseToken: { type: String, select: false }, leaseUntil: Date, nextAttemptAt: { type: Date, default: Date.now },
  attempts: { type: Number, default: 0 }, lastFailureCode: { type: String, default: '' },
}, { timestamps: true, strict: 'throw', minimize: false });
draft.index({ state: 1, nextAttemptAt: 1, leaseUntil: 1 });
draft.index({ ownerId: 1, createdAt: -1 });
export const MediaReleaseDraft = mongoose.model<CaptureDraft>('MediaReleaseDraft', draft);

interface CaptureReceipt { ownerId: string; assetId: string; requestHash: string; releaseId: mongoose.Types.ObjectId; createdAt: Date }
const receipt = new mongoose.Schema<CaptureReceipt>({
  ownerId: { type: String, required: true, immutable: true }, assetId: { type: String, required: true, immutable: true },
  requestHash: { type: String, required: true, immutable: true },
  releaseId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true }, createdAt: { type: Date, default: Date.now, immutable: true },
}, { strict: 'throw', versionKey: false });
receipt.index({ ownerId: 1, createdAt: -1 });
receipt.pre('save', function () { if (!this.isNew) throw new Error('Resource capture receipts are immutable'); });
receipt.pre('bulkWrite', function () { throw new Error('Resource capture receipts are immutable'); });
receipt.pre('deleteOne', { document: true, query: false }, function () { throw new Error('Resource capture receipts are immutable'); });
receipt.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'], function () {
  throw new Error('Resource capture receipts are immutable');
});
export const MediaReleaseReceipt = mongoose.model<CaptureReceipt>('MediaReleaseReceipt', receipt);

interface PreservationBudget { _id: string; allocatedBytes: number; allocatedReleases: number; readyBytes: number; readyReleases: number;
  requestWindow: number; requestCount: number }
const budget = new mongoose.Schema<PreservationBudget>({
  _id: String, allocatedBytes: { type: Number, default: 0 }, allocatedReleases: { type: Number, default: 0 },
  readyBytes: { type: Number, default: 0 }, readyReleases: { type: Number, default: 0 },
  requestWindow: { type: Number, default: 0 }, requestCount: { type: Number, default: 0 },
}, { strict: 'throw', versionKey: false });
export const MediaReleaseBudget = mongoose.model<PreservationBudget>('MediaReleaseBudget', budget);
