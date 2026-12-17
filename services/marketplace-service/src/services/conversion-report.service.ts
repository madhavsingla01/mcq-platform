import { Types } from 'mongoose';
import MarketplaceVisit from '../models/MarketplaceVisit.model.js';
import MarketplaceOrder from '../models/MarketplaceOrder.model.js';
import MarketplaceEntitlement from '../models/MarketplaceEntitlement.model.js';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import { visitAttributionDays } from './listing-visits.service.js';
import { readReportDates } from './report-dates.js';

type VisitCounts = { visits: number; previews: number; freeClaims: number; paidPurchases: number; converted: number };
type ConversionRows = {
  daily: (VisitCounts & { date: string })[];
  listings: (VisitCounts & { listingId: Types.ObjectId; title: string })[];
};

const counts = {
  visits: { $sum: 1 },
  previews: { $sum: { $cond: [{ $eq: [{ $type: '$previewedAt' }, 'date'] }, 1, 0] } },
  freeClaims: { $sum: { $cond: ['$claimed', 1, 0] } },
  paidPurchases: { $sum: { $cond: ['$paid', 1, 0] } },
  converted: { $sum: { $cond: [{ $or: ['$claimed', '$paid'] }, 1, 0] } },
};
const countFields = { visits: 1, previews: 1, freeClaims: 1, paidPurchases: 1, converted: 1 };

export async function readConversionReport(sellerId: string, from: unknown, to: unknown) {
  const { range } = readReportDates(from, to);
  const seller = new Types.ObjectId(sellerId);
  const now = new Date();
  const attribution = { since: '$firstSeenAt', until: { $dateAdd: {
    startDate: '$firstSeenAt', unit: 'day', amount: visitAttributionDays,
  } }, listing: '$listingId' };
  const acquired = (field: string) => ({ $and: [
    { $eq: ['$listingId', '$$listing'] }, { $gte: [field, '$$since'] },
    { $lte: [field, '$$until'] }, { $lte: [field, now] },
  ] });
  const [rows] = await MarketplaceVisit.aggregate<ConversionRows>([
    { $match: { sellerId: seller, day: { $gte: range.from, $lte: range.to } } },
    { $project: { day: 1, listingId: 1, firstSeenAt: 1, previewedAt: 1 } },
    { $lookup: {
      from: MarketplaceOrder.collection.name, localField: '_id', foreignField: 'analyticsVisitId', let: attribution,
      pipeline: [
        { $match: { sellerId: seller, provider: 'stripe', providerSessionId: /^cs_test_[A-Za-z0-9_]+$/,
          paymentIntentId: /^pi_[A-Za-z0-9]+$/, paidAt: { $type: 'date' }, $expr: acquired('$paidAt') } },
        { $limit: 1 }, { $project: { _id: 1 } },
      ],
      as: 'purchases',
    } },
    { $lookup: {
      from: MarketplaceEntitlement.collection.name, localField: '_id', foreignField: 'analyticsFreeVisitId', let: attribution,
      pipeline: [
        { $match: { source: 'free', createdAt: { $type: 'date' }, $expr: acquired('$createdAt') } },
        { $limit: 1 }, { $project: { _id: 1 } },
      ],
      as: 'claims',
    } },
    { $project: { day: 1, listingId: 1, previewedAt: 1, paid: { $gt: [{ $size: '$purchases' }, 0] },
      claimed: { $gt: [{ $size: '$claims' }, 0] } } },
    { $facet: {
      daily: [
        { $group: { _id: '$day', ...counts } }, { $sort: { _id: 1 } },
        { $project: { _id: 0, date: '$_id', ...countFields } },
      ],
      listings: [
        { $group: { _id: '$listingId', ...counts } }, { $sort: { visits: -1, _id: 1 } }, { $limit: 25 },
        { $lookup: { from: MarketplaceListing.collection.name, localField: '_id', foreignField: '_id',
          pipeline: [{ $match: { sellerId: seller } }, { $project: { _id: 0, title: 1 } }], as: 'listing' } },
        { $project: { _id: 0, listingId: '$_id', title: { $ifNull: [{ $first: '$listing.title' }, 'Listing'] }, ...countFields } },
      ],
    } },
  ]).option({ maxTimeMS: 2400, allowDiskUse: true });
  const daily = rows?.daily ?? [];
  const summary = daily.reduce((totals, row) => ({
    visits: totals.visits + row.visits, previews: totals.previews + row.previews, freeClaims: totals.freeClaims + row.freeClaims,
    paidPurchases: totals.paidPurchases + row.paidPurchases, converted: totals.converted + row.converted,
  }), { visits: 0, previews: 0, freeClaims: 0, paidPurchases: 0, converted: 0 });
  return { range, paidMode: 'test', attributionDays: visitAttributionDays, summary, daily, listings: rows?.listings ?? [] };
}
