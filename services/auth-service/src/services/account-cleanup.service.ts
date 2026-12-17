import { randomUUID } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import User from '../models/User.model.js';
import Follow from '../models/Follow.model.js';
import env from '../config/env.js';
import { auditAccountCleanup } from './security-audit.service.js';

interface CleanupBatch {
  edgeIds: mongoose.Types.ObjectId[];
  neighborIds: mongoose.Types.ObjectId[];
  // Jobs queued before block cleanup was introduced can still resume with a follow-only batch.
  blockIds?: mongoose.Types.ObjectId[];
}
interface CleanupState {
  requestedAt: Date; nextAttemptAt: Date; attempts: number;
  leaseToken?: string; leaseUntil?: Date; batch?: CleanupBatch;
}
interface CleanupAccount {
  _id: mongoose.Types.ObjectId; isDeleted?: boolean; deletionCleanup?: CleanupState;
  followersCount?: number; followingCount?: number;
}
interface FollowEdge { _id: mongoose.Types.ObjectId; follower: mongoose.Types.ObjectId; following: mongoose.Types.ObjectId }
interface BlockEdge { _id: mongoose.Types.ObjectId; blocker: mongoose.Types.ObjectId; blocked: mongoose.Types.ObjectId }
export interface CleanupClaim { userId: mongoose.Types.ObjectId; leaseToken: string; state: CleanupState }
interface Counts { _id: mongoose.Types.ObjectId; count: number }
interface CountSummary { followers: Counts[]; following: Counts[] }

const leaseMs = 60000;
const batchSize = 100;
function database() {
  if (!mongoose.connection.db) throw new Error('Account cleanup storage is unavailable');
  return mongoose.connection.db;
}

export async function withAccountTransaction<T>(work: (session?: ClientSession) => Promise<T>) {
  const hello: unknown = await database().admin().command({ hello: 1 });
  if (typeof hello === 'object' && hello !== null &&
    (('setName' in hello && typeof hello.setName === 'string') || ('msg' in hello && hello.msg === 'isdbgrid'))) {
    return mongoose.connection.transaction(work, {
      readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' },
    });
  }
  return work();
}

/** Auth-owned durable work is embedded in the same account write that revokes access. */
export class MongoAccountCleanupStore {
  accounts() { return database().collection<CleanupAccount>(User.collection.name); }
  follows() { return database().collection<FollowEdge>(Follow.collection.name); }
  blocks() { return database().collection<BlockEdge>('blocks'); }
  async initialize() {
    await this.accounts().createIndex({ isDeleted: 1, 'deletionCleanup.nextAttemptAt': 1 });
  }
  async claim(now: Date, userId?: mongoose.Types.ObjectId): Promise<CleanupClaim | null> {
    const leaseToken = randomUUID();
    const account = await this.accounts().findOneAndUpdate({
      ...(userId ? { _id: userId } : {}), isDeleted: true, 'deletionCleanup.nextAttemptAt': { $lte: now },
      $or: [{ 'deletionCleanup.leaseUntil': { $exists: false } }, { 'deletionCleanup.leaseUntil': { $lte: now } }],
    }, { $set: { 'deletionCleanup.leaseToken': leaseToken, 'deletionCleanup.leaseUntil': new Date(now.getTime() + leaseMs) } },
    { returnDocument: 'after', sort: { 'deletionCleanup.nextAttemptAt': 1, _id: 1 } });
    if (!account?.deletionCleanup) return null;
    return { userId: account._id, leaseToken, state: account.deletionCleanup };
  }
  filter(job: CleanupClaim) {
    return { _id: job.userId, isDeleted: true, 'deletionCleanup.leaseToken': job.leaseToken };
  }
  async eraseRecovery(job: CleanupClaim) {
    for (const name of ['authemailverifications', 'authemailverificationproofs', 'authpasswordresets'])
      await database().collection<{ _id: mongoose.Types.ObjectId }>(name).deleteOne({ _id: job.userId });
  }
  async prepareBatch(job: CleanupClaim, now: Date): Promise<CleanupBatch> {
    if (job.state.batch) return job.state.batch;
    const edges = await this.follows().find({ $or: [{ follower: job.userId }, { following: job.userId }] })
      .sort({ _id: 1 }).limit(batchSize).project<FollowEdge>({ _id: 1, follower: 1, following: 1 }).toArray();
    const remaining = batchSize - edges.length;
    const blocks = remaining > 0
      ? await this.blocks().find({ $or: [{ blocker: job.userId }, { blocked: job.userId }] })
        .sort({ _id: 1 }).limit(remaining).project<Pick<BlockEdge, '_id'>>({ _id: 1 }).toArray()
      : [];
    const neighbors = new Map<string, mongoose.Types.ObjectId>();
    for (const edge of edges) for (const id of [edge.follower, edge.following])
      if (!id.equals(job.userId)) neighbors.set(id.toHexString(), id);
    const batch = { edgeIds: edges.map(edge => edge._id), neighborIds: [...neighbors.values()], blockIds: blocks.map(block => block._id) };
    if (batch.edgeIds.length || batch.blockIds.length) {
      const result = await this.accounts().updateOne(this.filter(job), { $set: {
        'deletionCleanup.batch': batch, 'deletionCleanup.leaseUntil': new Date(now.getTime() + leaseMs),
      } });
      if (!result.matchedCount) throw new Error('Account cleanup lease changed');
    }
    return batch;
  }
  async removeEdges(job: CleanupClaim, batch: CleanupBatch, session?: ClientSession) {
    const options = session ? { session } : {};
    // Fixed IDs and the deleted-account predicate prevent a retry from touching unrelated relationships.
    if (batch.edgeIds.length) {
      await this.follows().deleteMany({ _id: { $in: batch.edgeIds }, $or: [{ follower: job.userId }, { following: job.userId }] }, options);
    }
    if (batch.blockIds?.length) {
      await this.blocks().deleteMany({ _id: { $in: batch.blockIds }, $or: [{ blocker: job.userId }, { blocked: job.userId }] }, options);
    }
  }
  async reconcileNeighbors(batch: CleanupBatch, session?: ClientSession) {
    if (!batch.neighborIds.length) return;
    const options = session ? { session } : {};
    const [summary] = await this.follows().aggregate<CountSummary>([
      { $match: { $or: [{ follower: { $in: batch.neighborIds } }, { following: { $in: batch.neighborIds } }] } },
      { $facet: {
        followers: [{ $group: { _id: '$following', count: { $sum: 1 } } }],
        following: [{ $group: { _id: '$follower', count: { $sum: 1 } } }],
      } },
    ], { maxTimeMS: 5000, ...options }).toArray();
    const followers = new Map((summary?.followers || []).map(row => [row._id.toHexString(), row.count]));
    const following = new Map((summary?.following || []).map(row => [row._id.toHexString(), row.count]));
    await this.accounts().bulkWrite(batch.neighborIds.map(id => ({ updateOne: {
      filter: { _id: id, isDeleted: { $ne: true } }, update: { $set: {
        followersCount: followers.get(id.toHexString()) || 0, followingCount: following.get(id.toHexString()) || 0,
      } },
    } })), options);
  }
  async finishBatch(job: CleanupClaim, now: Date, session?: ClientSession) {
    const result = await this.accounts().updateOne(this.filter(job), {
      $set: { 'deletionCleanup.nextAttemptAt': now, 'deletionCleanup.attempts': 0 },
      $unset: { 'deletionCleanup.batch': '', 'deletionCleanup.leaseToken': '', 'deletionCleanup.leaseUntil': '' },
    }, session ? { session } : {});
    if (!result.matchedCount) throw new Error('Account cleanup lease changed');
  }
  async processBatch(job: CleanupClaim, batch: CleanupBatch, clock: () => Date) {
    // A neighbor changed after the snapshot causes a write conflict, so the count is recomputed on retry.
    await withAccountTransaction(async session => {
      await this.removeEdges(job, batch, session);
      await this.reconcileNeighbors(batch, session);
      await this.finishBatch(job, clock(), session);
    });
  }
  async complete(job: CleanupClaim) {
    const result = await this.accounts().updateOne(this.filter(job), { $unset: { deletionCleanup: '' } });
    if (!result.matchedCount) throw new Error('Account cleanup lease changed');
  }
  async assertLease(job: CleanupClaim) {
    if (!await this.accounts().findOne(this.filter(job), { projection: { _id: 1 } })) throw new Error('Account cleanup lease changed');
  }
  async retry(job: CleanupClaim, now: Date) {
    const delay = Math.min(300000, 1000 * 2 ** Math.min(job.state.attempts || 0, 8));
    await this.accounts().updateOne(this.filter(job), {
      $set: { 'deletionCleanup.nextAttemptAt': new Date(now.getTime() + delay) },
      $inc: { 'deletionCleanup.attempts': 1 },
      $unset: { 'deletionCleanup.leaseToken': '', 'deletionCleanup.leaseUntil': '' },
    });
  }
}

type CleanupStore = Pick<MongoAccountCleanupStore, 'claim' | 'eraseRecovery' | 'prepareBatch' | 'processBatch' | 'complete' | 'assertLease' | 'retry'>;
export async function runAccountCleanup(store: CleanupStore, userId?: mongoose.Types.ObjectId, clock = () => new Date()) {
  const job = await store.claim(clock(), userId);
  if (!job) return { claimed: false, pending: true };
  try {
    await store.eraseRecovery(job);
    const batch = await store.prepareBatch(job, clock());
    if (!batch.edgeIds.length && !batch.blockIds?.length) {
      await store.assertLease(job);
      await auditAccountCleanup(job.userId);
      await store.complete(job);
      return { claimed: true, pending: false };
    }
    await store.processBatch(job, batch, clock);
    return { claimed: true, pending: true };
  } catch {
    await store.retry(job, clock());
    // Never log recovery records, original identity, tokens, database URLs or raw driver errors.
    console.error(JSON.stringify({ category: 'identity-security', event: 'account_cleanup_retry', actorId: job.userId.toHexString() }));
    return { claimed: true, pending: true };
  }
}

export function startAccountCleanupWorker(store = new MongoAccountCleanupStore()) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (let index = 0; index < 20; index++) if (!(await runAccountCleanup(store)).claimed) break;
    } catch {
      console.error(JSON.stringify({ category: 'identity-security', event: 'account_cleanup_storage_unavailable' }));
    } finally { running = false; }
  };
  const timer = setInterval(() => { void tick(); }, env.AUTH_ACCOUNT_CLEANUP_INTERVAL_MS);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
