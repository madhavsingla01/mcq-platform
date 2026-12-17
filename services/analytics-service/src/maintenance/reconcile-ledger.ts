import type { mongo } from 'mongoose';

const committed = { $in: ['processed', 'duplicate'] };
const count = (...conditions: mongo.Document[]) => ({ $sum: { $cond: [{ $and: conditions }, 1, 0] } });

export async function reconcileAnalyticsLedger(db: mongo.Db, session: mongo.ClientSession) {
  const options = { session, maxTimeMS: 30_000 };
  const raw = await db.collection('analytics_events').aggregate<{ eventsWithoutReceipt: number }>([
    { $lookup: {
      from: 'processed_events', localField: 'eventId', foreignField: 'eventId',
      pipeline: [{ $match: { status: committed } }, { $project: { _id: 1 } }],
      as: 'receipts',
    } },
    { $match: { 'receipts.0': { $exists: false } } },
    { $count: 'eventsWithoutReceipt' },
  ], options).next();

  const receipts = await db.collection('processed_events').aggregate<{
    receiptsWithoutEvent: number;
    receiptsWithDifferentMetadata: number;
    legacyReceipts: number;
  }>([
    { $match: { status: committed } },
    { $lookup: {
      from: 'analytics_events', localField: 'eventId', foreignField: 'eventId',
      pipeline: [{ $project: { _id: 0, producer: 1, eventType: 1 } }],
      as: 'events',
    } },
    { $set: { event: { $first: '$events' } } },
    { $group: {
      _id: null,
      receiptsWithoutEvent: count({ $eq: [{ $size: '$events' }, 0] }),
      receiptsWithDifferentMetadata: count(
        { $gt: [{ $size: '$events' }, 0] },
        { $or: [{ $ne: ['$producer', '$event.producer'] }, { $ne: ['$eventType', '$event.eventType'] }] },
      ),
      legacyReceipts: count({ $eq: [{ $ifNull: ['$fingerprint', null] }, null] }),
    } },
    { $project: { _id: 0 } },
  ], options).next();

  return {
    eventsWithoutReceipt: raw?.eventsWithoutReceipt ?? 0,
    receiptsWithoutEvent: receipts?.receiptsWithoutEvent ?? 0,
    receiptsWithDifferentMetadata: receipts?.receiptsWithDifferentMetadata ?? 0,
    legacyReceipts: receipts?.legacyReceipts ?? 0,
  };
}
