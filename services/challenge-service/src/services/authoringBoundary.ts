import mongoose from 'mongoose';
import Challenge from '../models/Challenge.model.js';
import { AppError } from '../middleware/error.middleware.js';

mongoose.set('transactionAsyncLocalStorage', true);

export async function fenceChallengeForAuthoring(id: string): Promise<void> {
  const result = await Challenge.updateOne({ _id: id, isChallenge: true }, { $inc: { sourceReleaseFence: 1 } }, { timestamps: false });
  if (result.matchedCount !== 1) throw new AppError('Challenge not found', 404);
}

/** Retry only database work. Validate media before entry and send responses after commit. */
export async function withChallengeAuthoringBoundary<T>(work: (transactional: boolean) => Promise<T>): Promise<T> {
  const database = mongoose.connection.db;
  if (!database || mongoose.connection.readyState !== 1) throw new AppError('Challenge storage is unavailable', 503);
  const hello: unknown = await database.admin().command({ hello: 1 });
  const transactional = typeof hello === 'object' && hello !== null &&
    (('setName' in hello && typeof hello.setName === 'string') || ('msg' in hello && hello.msg === 'isdbgrid'));
  if (!transactional) return work(false);
  return mongoose.connection.transaction(() => work(true), {
    readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 5000,
  });
}
