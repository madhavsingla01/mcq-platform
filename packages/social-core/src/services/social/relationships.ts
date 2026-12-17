import mongoose, { type ClientSession, type Types } from 'mongoose';
import { AppError } from '../../middleware/error.middleware.js';
import Block from '../../models/Block.model.js';
import Follow from '../../models/Follow.model.js';
import User from '../../models/User.model.js';

export const availableAccount = { isDeleted: { $ne: true }, isActive: { $ne: false }, isSuspended: { $ne: true } };

type UserId = Types.ObjectId;
type AccountReference = UserId | string | { _id: UserId | string } | null;
type Write = 'follow' | 'unfollow' | 'block' | 'unblock';
type RelationshipSession = ClientSession | undefined;

export async function isBlockedBetween(first: AccountReference, second: AccountReference, session?: ClientSession) {
  const a = first && typeof first === 'object' && '_id' in first ? first._id : first;
  const b = second && typeof second === 'object' && '_id' in second ? second._id : second;
  if (!a || !b || String(a) === String(b)) return false;
  return Boolean(await Block.exists({ $or: [{ blocker: a, blocked: b }, { blocker: b, blocked: a }] }).session(session ?? null));
}

async function checkAccount(id: UserId, status: number, session: RelationshipSession, requireAvailable: boolean) {
  const filter = requireAvailable ? { _id: id, ...availableAccount } : { _id: id };
  // Always advance the timestamp so concurrent mutations and Auth's deletion contend on a real write.
  const matched = session
    ? (await User.collection.updateOne(filter, [{
      $set: { updatedAt: { $max: ['$$NOW', { $add: [{ $ifNull: ['$updatedAt', '$$NOW'] }, 1] }] } },
    }], { session })).matchedCount
    : await User.exists(filter);
  if (!matched) throw new AppError(status === 401 ? 'Authentication required' : 'User not found', status);
}

async function updateFollowCount(id: UserId, key: 'followersCount' | 'followingCount', change: number, session: RelationshipSession) {
  await User.updateOne({ _id: id, isDeleted: { $ne: true } }, [
    { $set: { [key]: { $max: [0, { $add: [{ $ifNull: [`$${key}`, 0] }, change] }] } } },
  ], { timestamps: false }).session(session ?? null);
}

async function removeFollow(follower: UserId, following: UserId, session: RelationshipSession) {
  const result = await Follow.deleteOne({ follower, following }).session(session ?? null);
  if (!result.deletedCount) return false;
  await updateFollowCount(follower, 'followingCount', -1, session);
  await updateFollowCount(following, 'followersCount', -1, session);
  return true;
}

async function repairFollowCounts(id: UserId) {
  const [followersCount, followingCount] = await Promise.all([
    Follow.countDocuments({ following: id }), Follow.countDocuments({ follower: id }),
  ]);
  await User.updateOne({ _id: id, isDeleted: { $ne: true } }, { $set: { followersCount, followingCount } });
}

async function withRelationshipWrite<T>(work: (session: RelationshipSession) => Promise<T>) {
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Relationship storage is unavailable', 503);
  const hello: unknown = await db.admin().command({ hello: 1 });
  if (typeof hello === 'object' && hello !== null &&
    (('setName' in hello && typeof hello.setName === 'string') || ('msg' in hello && hello.msg === 'isdbgrid'))) {
    return mongoose.connection.transaction(work, {
      readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' },
    });
  }
  return work(undefined);
}

export async function changeRelationship(action: Write, actor: UserId, target: UserId, reason = '') {
  const creating = action === 'follow' || action === 'block';
  return withRelationshipWrite(async session => {
    // Use the same document order when the two users act in opposite directions.
    const accounts = [{ id: actor, status: 401, available: true }, { id: target, status: 404, available: creating }];
    for (const { id, status, available } of accounts.sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
      await checkAccount(id, status, session, available);
    }

    if (action === 'unfollow') return removeFollow(actor, target, session);

    const block = { blocker: actor, blocked: target };
    if (action === 'unblock') return Boolean((await Block.deleteOne(block).session(session ?? null)).deletedCount);

    if (action === 'block') {
      const result = await Block.updateOne(block, { $setOnInsert: { ...block, reason } }, { upsert: true }).session(session ?? null);
      if (!session) {
        try {
          await checkAccount(actor, 401, undefined, true);
          await checkAccount(target, 404, undefined, true);
        } catch (error: unknown) {
          if (error instanceof AppError && result.upsertedId) await Block.deleteOne({ ...block, _id: result.upsertedId });
          throw error;
        }
      }
      await removeFollow(actor, target, session);
      await removeFollow(target, actor, session);
      return Boolean(result.upsertedCount);
    }

    if (await isBlockedBetween(actor, target, session)) throw new AppError('Cannot follow a blocked user', 403);
    const follow = { follower: actor, following: target };
    const result = await Follow.updateOne(follow, { $setOnInsert: follow }, { upsert: true }).session(session ?? null);
    if (result.upsertedCount) {
      await updateFollowCount(actor, 'followingCount', 1, session);
      await updateFollowCount(target, 'followersCount', 1, session);
    }
    if (!session) {
      try {
        await checkAccount(actor, 401, undefined, true);
        await checkAccount(target, 404, undefined, true);
        if (await isBlockedBetween(actor, target)) throw new AppError('Cannot follow a blocked user', 403);
      } catch (error: unknown) {
        if (error instanceof AppError && result.upsertedId) {
          await Follow.deleteOne({ ...follow, _id: result.upsertedId });
          await Promise.all([repairFollowCounts(actor), repairFollowCounts(target)]);
        }
        throw error;
      }
    }
    return Boolean(result.upsertedCount);
  });
}
