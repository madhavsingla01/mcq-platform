import type { mongo } from 'mongoose';
import { DraftRateLimitError, type DraftBudget } from '../../application/draft-rate-limit.js';
import { AppError } from '../../shared/errors/app-error.js';

const MINUTE = 60_000;
interface BudgetWindow { _id: string; count: number; expireAt: Date }

export async function connectDraftBudget(db: mongo.Db, limits: { reads: number; writes: number }): Promise<DraftBudget> {
  const windows = db.collection<BudgetWindow>('integration_rate_windows');
  await windows.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });

  async function consume(userId: string, mode: 'read' | 'write', limit: number) {
    const minute = Math.floor(Date.now() / MINUTE);
    const filter = { _id: `${mode}:${userId}:${minute}` };
    const expires = (minute + 1) * MINUTE;
    const update = { $inc: { count: 1 }, $setOnInsert: { expireAt: new Date(expires + MINUTE) } };
    let row;
    try {
      try {
        row = await windows.findOneAndUpdate(filter, update, { upsert: true, returnDocument: 'after' });
      } catch (error) {
        if (typeof error !== 'object' || !error || !('code' in error) || error.code !== 11000) throw error;
        row = await windows.findOneAndUpdate(filter, update, { returnDocument: 'after' });
      }
    } catch {
      throw new AppError('Draft rate limit storage is unavailable', 503, 'SERVICE_UNAVAILABLE');
    }
    if (!row) throw new AppError('Draft rate limit storage is unavailable', 503, 'SERVICE_UNAVAILABLE');
    if (row.count > limit) throw new DraftRateLimitError(Math.max(1, Math.ceil((expires - Date.now()) / 1000)));
  }

  return {
    read: userId => consume(userId, 'read', limits.reads),
    write: userId => consume(userId, 'write', limits.writes),
  };
}
