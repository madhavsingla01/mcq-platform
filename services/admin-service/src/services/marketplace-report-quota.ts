import mongoose from 'mongoose';
import { AppError } from '../middleware/error.middleware.js';

let indexed: Promise<string> | undefined;
export async function reserveReportQuota(actorId: string): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Reporting is temporarily unavailable', 503);
  const collection = db.collection<{ _id: string; count: number; expiresAt: Date }>('admin_report_limits');
  indexed ??= collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  try { await indexed; } catch { indexed = undefined; throw new AppError('Reporting is temporarily unavailable', 503); }
  const hour = Math.floor(Date.now() / 3600000);
  const counter = await collection.findOneAndUpdate({ _id: actorId + ':' + hour },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((hour + 2) * 3600000) } }, { upsert: true, returnDocument: 'after' });
  if (!counter || counter.count > 10) throw new AppError('Report limit reached. Try again later.', 429);
}
