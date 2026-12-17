import mongoose, { Types } from 'mongoose';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import { AppError } from '../middleware/error.middleware.js';
import { marketplaceMediaDb } from './marketplace-media-db.js';
import { readReportDates } from './report-dates.js';

type DownloadCounts = { downloads: number; freeDownloads: number; purchaseDownloads: number; otherDownloads: number };
type DownloadRows = {
  daily: (DownloadCounts & { date: string })[];
  listings: (DownloadCounts & { listingId: Types.ObjectId })[];
};
const counts = {
  downloads: { $sum: 1 },
  freeDownloads: { $sum: { $cond: [{ $eq: ['$source', 'free'] }, 1, 0] } },
  purchaseDownloads: { $sum: { $cond: [{ $eq: ['$source', 'purchase'] }, 1, 0] } },
  otherDownloads: { $sum: { $cond: [{ $eq: ['$source', 'other'] }, 1, 0] } },
};
const fields = { downloads: 1, freeDownloads: 1, purchaseDownloads: 1, otherDownloads: 1 };

export async function readDownloadReport(sellerId: string, from: unknown, to: unknown) {
  const { range } = readReportDates(from, to);
  const db = mongoose.connection.db;
  if (!db) throw new AppError('Marketplace reporting is temporarily unavailable', 503);
  const seller = new Types.ObjectId(sellerId);
  const [rows] = await marketplaceMediaDb().collection('marketplacedownloads').aggregate<DownloadRows>([
    { $match: { sellerId: seller, day: { $gte: range.from, $lte: range.to },
      source: { $in: ['free', 'purchase', 'other'] }, listingId: { $type: 'objectId' } } },
    { $project: { day: 1, listingId: 1, source: 1, _id: 0 } },
    { $facet: {
      daily: [
        { $group: { _id: '$day', ...counts } }, { $sort: { _id: 1 } },
        { $project: { _id: 0, date: '$_id', ...fields } },
      ],
      listings: [
        { $group: { _id: '$listingId', ...counts } }, { $sort: { downloads: -1, _id: 1 } }, { $limit: 25 },
        { $project: { _id: 0, listingId: '$_id', ...fields } },
      ],
    } },
  ], { maxTimeMS: 2000 }).toArray();
  const daily = rows?.daily ?? [];
  const top = rows?.listings ?? [];
  const summary = daily.reduce((totals, row) => ({
    downloads: totals.downloads + row.downloads, freeDownloads: totals.freeDownloads + row.freeDownloads,
    purchaseDownloads: totals.purchaseDownloads + row.purchaseDownloads, otherDownloads: totals.otherDownloads + row.otherDownloads,
  }), { downloads: 0, freeDownloads: 0, purchaseDownloads: 0, otherDownloads: 0 });
  const ownListings = top.length ? await db.collection<{ title: string; sellerId: Types.ObjectId }>(MarketplaceListing.collection.name)
    .find({ _id: { $in: top.map(row => row.listingId) }, sellerId: seller }, { projection: { title: 1 }, maxTimeMS: 700 }).toArray() : [];
  const labels = new Map(ownListings.map(row => [String(row._id), row.title]));
  return { range, summary, daily, listings: top.map(row => ({ ...row, title: labels.get(String(row.listingId)) || 'Listing' })) };
}
