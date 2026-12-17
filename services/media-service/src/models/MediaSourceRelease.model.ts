import mongoose from 'mongoose';
import { MediaReleaseSnapshot } from '@quizfocus/contracts/v1/media-source-release.js';
import { resourceReleaseHash, resourceReleaseId } from '../services/resourceReleaseIdentity.js';

interface SourceRelease { ownerId: string; assetId: string; hash: string; snapshot: MediaReleaseSnapshot; createdAt: Date }
const schema = new mongoose.Schema<SourceRelease>({
  ownerId: { type: String, required: true, immutable: true }, assetId: { type: String, required: true, immutable: true },
  hash: { type: String, required: true, immutable: true }, snapshot: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  createdAt: { type: Date, default: Date.now, immutable: true },
}, { strict: 'throw', versionKey: false, minimize: false });
schema.index({ ownerId: 1, assetId: 1, createdAt: -1 });
schema.pre('validate', function () {
  const parsed = MediaReleaseSnapshot.safeParse(this.snapshot);
  if (!parsed.success || parsed.data.ownerId !== this.ownerId || parsed.data.assetId !== this.assetId ||
      resourceReleaseHash(parsed.data) !== this.hash || resourceReleaseId(this.hash) !== String(this._id)) throw new Error('Invalid resource source release');
});
schema.pre('save', function () { if (!this.isNew) throw new Error('Resource source releases are immutable'); });
schema.pre('bulkWrite', function () { throw new Error('Resource source releases are immutable'); });
schema.pre('deleteOne', { document: true, query: false }, function () { throw new Error('Resource source releases are immutable'); });
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete'], function () {
  throw new Error('Resource source releases are immutable');
});
export default mongoose.model<SourceRelease>('MediaSourceRelease', schema);
