import mongoose from 'mongoose';
import { SellerCenterResponse, type SellerCenterData } from '@quizfocus/contracts/v1/seller-store.js';
import MarketplaceListing from '../models/MarketplaceListing.model.js';
import MarketplaceOrder from '../models/MarketplaceOrder.model.js';
import SellerStore from '../models/SellerStore.model.js';
import { approvedSellerAccount, sellerCapabilities } from './seller-capability.service.js';
import { readEarningsReport } from './earnings-report.service.js';
import { readConversionReport } from './conversion-report.service.js';
import { readReportDates } from './report-dates.js';

export async function sellerCenter(ownerId: string, from: unknown, to: unknown) {
  const account = await approvedSellerAccount(ownerId), dates = readReportDates(from, to);
  const seller = new mongoose.Types.ObjectId(ownerId);
  const [store, listingRows, orderRows, earnings, conversion, permissions] = await Promise.all([
    SellerStore.findOne({ userId: ownerId, sellerAccountId: account._id }).select('name slug isPublished').lean(),
    MarketplaceListing.aggregate<{ _id: string; count: number }>([{ $match: { sellerId: seller, deletedAt: null } }, { $group: { _id: '$status', count: { $sum: 1 } } }]).option({ maxTimeMS: 2000 }),
    MarketplaceOrder.aggregate<{ _id: string; count: number }>([{ $match: { sellerId: seller, createdAt: { $gte: dates.start, $lt: dates.end } } }, { $group: { _id: '$status', count: { $sum: 1 } } }]).option({ maxTimeMS: 2000 }),
    readEarningsReport(ownerId, from, to), readConversionReport(ownerId, from, to), sellerCapabilities(ownerId),
  ]);
  const listings = { draft: 0, pending_review: 0, published: 0, rejected: 0, archived: 0 };
  for (const row of listingRows) if (row._id === 'draft' || row._id === 'pending_review' || row._id === 'published' || row._id === 'rejected' || row._id === 'archived') listings[row._id] = row.count;
  const orders = { total: 0, completed: 0, refunded: 0, disputed: 0, chargeback: 0 };
  for (const row of orderRows) { orders.total += row.count;
    if (row._id === 'completed' || row._id === 'refunded' || row._id === 'disputed' || row._id === 'chargeback') orders[row._id] = row.count;
  }
  const currencies = new Map<string, { currency: string; grossSalesMinor: number; fullRefundsMinor: number }>();
  for (const day of earnings.daily) {
    const value = currencies.get(day.currency) || { currency: day.currency, grossSalesMinor: 0, fullRefundsMinor: 0 };
    value.grossSalesMinor += day.salesMinor; value.fullRefundsMinor += day.fullRefundsMinor; currencies.set(day.currency, value);
  }
  const requiredActions: SellerCenterData['requiredActions'] = ['PAYOUT_CONNECTION_REQUIRED'];
  if (permissions.data.reasons.includes('ACCOUNT_RESTRICTED')) requiredActions.push('ACCOUNT_RESTRICTED');
  if (permissions.data.reasons.includes('ORGANIZATION_VERIFICATION_REQUIRED')) requiredActions.push('ORGANIZATION_VERIFICATION_REQUIRED');
  if (!store) requiredActions.push('CREATE_STORE'); else if (!store.isPublished) requiredActions.push('STORE_UNPUBLISHED');
  if (listings.rejected) requiredActions.push('LISTINGS_NEED_CHANGES');
  return SellerCenterResponse.parse({ success: true, data: { accountState: account.state, canSell: permissions.data.canSubmitListing,
    store: store ? { name: store.name, slug: store.slug, isPublished: store.isPublished } : null,
    range: dates.range, listings, orders, conversion: conversion.summary,
    finance: { mode: 'test', currencies: [...currencies.values()].sort((a, b) => a.currency.localeCompare(b.currency)), netEarningsMinor: null,
      pendingPayoutsMinor: null, status: 'ledger_pending' }, ratings: { average: null, count: null, status: 'verified_reviews_pending' }, requiredActions,
  } });
}
