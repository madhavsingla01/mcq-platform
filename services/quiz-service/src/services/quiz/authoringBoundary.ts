import mongoose from 'mongoose';
import { AppError } from '../../middleware/error.middleware.js';
import Quiz from '../../models/Quiz.model.js';

// Keep repository operations on the same session without sharing persistence models.
mongoose.set('transactionAsyncLocalStorage', true);

/** A real parent write makes attempt snapshots and multi-record authoring conflict in transactions. */
export async function fenceQuizForAuthoring(quizId: string): Promise<void> {
  const result = await Quiz.updateOne({ _id: quizId }, { $inc: { sourceReleaseFence: 1 } }, { timestamps: false });
  if (result.matchedCount !== 1) throw new AppError('Quiz not found', 404);
}

export async function supportsQuizTransactions(): Promise<boolean> {
  const database = mongoose.connection.db;
  if (!database || mongoose.connection.readyState !== 1) throw new AppError('Quiz storage is unavailable', 503);
  const hello: unknown = await database.admin().command({ hello: 1 });
  return typeof hello === 'object' && hello !== null &&
    (('setName' in hello && typeof hello.setName === 'string') || ('msg' in hello && hello.msg === 'isdbgrid'));
}

/** Work must contain only sequential, retryable database operations, never network effects. */
export async function withQuizAuthoringBoundary<T>(work: () => Promise<T>, requireTransaction = false): Promise<T> {
  if (!await supportsQuizTransactions()) {
    if (requireTransaction) throw new AppError('Fixed quiz releases require transactional quiz storage', 503);
    // Preserve existing standalone authoring; do not advertise fixed releases there.
    return work();
  }
  return mongoose.connection.transaction(work, {
    readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 5000,
  });
}
