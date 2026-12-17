import mongoose from 'mongoose';
import Quiz from '../../models/Quiz.model.js';
import { AppError } from '../../middleware/error.middleware.js';

mongoose.set('transactionAsyncLocalStorage', true);

/** Each service keeps its own persistence models; only the existing parent fence is coordinated. */
export async function fenceQuizForAttempt(quizId: string): Promise<void> {
  const result = await Quiz.updateOne({ _id: quizId, $or: [
    { draftWriteToken: { $exists: false } }, { draftWriteToken: null }, { draftWriteExpiresAt: { $lte: new Date() } },
  ] }, { $inc: { sourceReleaseFence: 1 } }, { timestamps: false });
  if (result.matchedCount !== 1) throw new AppError('Quiz changed or is being edited. Reload before starting.', 409);
}

/** Return response data from work; send HTTP responses only after a successful commit. */
export async function withAttemptStartBoundary<T>(work: (transactional: boolean) => Promise<T>): Promise<T> {
  const database = mongoose.connection.db;
  if (!database || mongoose.connection.readyState !== 1) throw new AppError('Attempt storage is unavailable', 503);
  const hello: unknown = await database.admin().command({ hello: 1 });
  const transactional = typeof hello === 'object' && hello !== null &&
    (('setName' in hello && typeof hello.setName === 'string') || ('msg' in hello && hello.msg === 'isdbgrid'));
  if (!transactional) return work(false);
  return mongoose.connection.transaction(() => work(true), {
    readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 5000,
  });
}
