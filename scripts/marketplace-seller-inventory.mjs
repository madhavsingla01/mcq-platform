import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mongoose from '../services/marketplace-service/node_modules/mongoose/index.js';
import dotenv from '../services/marketplace-service/node_modules/dotenv/lib/main.js';

/** Read only: no approvals, collections, indexes or listing states are created/changed. */
export async function sellerInventory(db) {
  const [result] = await db.collection('marketplacelistings').aggregate([
    { $match: { deletedAt: null } },
    { $group: { _id: '$sellerId', listings: { $sum: 1 }, published: { $sum: { $cond: [{ $eq: ['$status', 'published'] }, 1, 0] } } } },
    { $lookup: { from: 'selleraccounts', localField: '_id', foreignField: 'userId', as: 'accounts' } },
    { $set: { account: { $first: '$accounts' } } },
    { $lookup: { from: 'sellerapplications', localField: 'account.applicationId', foreignField: '_id', as: 'applications' } },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'users' } },
    { $lookup: { from: 'sellerprofiles', localField: '_id', foreignField: 'userId', pipeline: [{ $match: { status: 'suspended' } }], as: 'legacyRestrictions' } },
    { $set: { application: { $first: '$applications' }, user: { $first: '$users' } } },
    { $set: { approvalMatches: { $and: [
      { $ne: [{ $ifNull: ['$account.approvalEventId', null] }, null] }, { $eq: ['$application.state', 'APPROVED'] },
      { $eq: ['$application.userId', '$_id'] }, { $eq: ['$application.approvalEventId', '$account.approvalEventId'] },
      { $eq: ['$application.decidedBy', '$account.approvedBy'] }, { $eq: ['$application.decidedAt', '$account.approvedAt'] },
    ] }, ownerAvailable: { $and: [{ $ne: [{ $type: '$user._id' }, 'missing'] }, { $ne: ['$user.isActive', false] },
      { $ne: ['$user.isDeleted', true] }, { $ne: ['$user.isSuspended', true] }] } } },
    { $set: { eligible: { $and: ['$approvalMatches', '$ownerAvailable', { $eq: ['$account.state', 'ACTIVE'] }, { $eq: [{ $size: '$legacyRestrictions' }, 0] }] } } },
    { $sort: { published: -1, _id: 1 } },
    { $facet: { summary: [{ $group: { _id: null, listingOwners: { $sum: 1 }, listings: { $sum: '$listings' }, published: { $sum: '$published' },
      approvedActiveOwners: { $sum: { $cond: ['$eligible', 1, 0] } }, blockedOwners: { $sum: { $cond: ['$eligible', 0, 1] } },
      publishedWithoutEligibleSeller: { $sum: { $cond: ['$eligible', 0, '$published'] } },
    } }, { $project: { _id: 0 } }], samples: [{ $limit: 25 }, { $project: { _id: 0, userId: '$_id', listings: 1, published: 1,
      accountState: { $ifNull: ['$account.state', null] }, approvalMatches: 1, ownerAvailable: 1, eligible: 1 } }] } },
  ], { maxTimeMS: 10000 }).toArray();
  const [versions, orders, boundOrders, entitlements, boundEntitlements] = await Promise.all([
    db.collection('marketplacepurchaseversions').countDocuments({}), db.collection('marketplaceorders').countDocuments({}),
    db.collection('marketplaceorders').countDocuments({ purchaseVersionId: { $type: 'objectId' } }),
    db.collection('marketplaceentitlements').countDocuments({}), db.collection('marketplaceentitlements').countDocuments({ purchaseVersionId: { $type: 'objectId' } }),
  ]);
  return { mode: 'read_only', generatedAt: new Date().toISOString(), purchaseBindings: { versionRecords: versions, orders, boundOrders,
    ordersWithoutObjectIdBinding: orders - boundOrders, entitlements, boundEntitlements, entitlementsWithoutObjectIdBinding: entitlements - boundEntitlements }, summary: result?.summary?.[0] || {
    listingOwners: 0, listings: 0, published: 0, approvedActiveOwners: 0, blockedOwners: 0, publishedWithoutEligibleSeller: 0,
  }, samples: result?.samples || [] };
}
async function main() {
  if (process.argv.slice(2).some(value => value !== '--json')) throw new Error('Inventory is read-only. Only --json is supported.');
  const root = fileURLToPath(new URL('../', import.meta.url));
  let local = {};
  try { local = dotenv.parse(await readFile(resolve(root, 'services/marketplace-service/.env'))); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const uri = process.env.MONGO_URI || local.MONGO_URI || 'mongodb://127.0.0.1:27017/mcq-platform';
  const location = new URL(uri);
  if (location.protocol !== 'mongodb:' || !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) throw new Error('This development inventory accepts loopback MongoDB only.');
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000 });
  try { console.log(JSON.stringify(await sellerInventory(mongoose.connection.db), null, 2)); }
  finally { await mongoose.disconnect(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => {
  console.error('Seller inventory could not be completed:', error instanceof Error ? error.name : 'UnknownError'); process.exitCode = 1;
});
