import { Types } from 'mongoose';
import MarketplaceOrder from '../models/MarketplaceOrder.model.js';
import { readReportDates } from './report-dates.js';

type EarningsDay = {
  date: string;
  currency: string;
  sales: number;
  fullRefunds: number;
  salesMinor: number;
  fullRefundsMinor: number;
  sellerSalesMinor: number;
  sellerRefundsMinor: number;
  commissionMinor: number;
};

export async function readEarningsReport(sellerId: string, from: unknown, to: unknown) {
  const { start, end, range } = readReportDates(from, to);
  const dateFilter = { $gte: start, $lt: end };
  const inRange = (field: string) => ({
    $and: [{ $gte: [field, start] }, { $lt: [field, end] }],
  });

  const daily = await MarketplaceOrder.aggregate<EarningsDay>([
    { $match: {
      sellerId: new Types.ObjectId(sellerId),
      provider: 'stripe',
      providerSessionId: /^cs_test_[A-Za-z0-9_]+$/,
      paymentIntentId: /^pi_[A-Za-z0-9]+$/,
      paidAt: { $type: 'date' },
      $or: [{ paidAt: dateFilter }, { refundedAt: dateFilter }],
    } },
    { $project: {
      currency: 1, amountMinor: 1, sellerMinor: 1, commissionMinor: 1,
      movements: { $concatArrays: [
        { $cond: [inRange('$paidAt'), [{ at: '$paidAt', sale: true }], []] },
        { $cond: [inRange('$refundedAt'), [{ at: '$refundedAt', sale: false }], []] },
      ] },
    } },
    { $unwind: '$movements' },
    { $group: {
      _id: { date: { $dateToString: { format: '%Y-%m-%d', date: '$movements.at', timezone: 'UTC' } }, currency: '$currency' },
      sales: { $sum: { $cond: ['$movements.sale', 1, 0] } },
      fullRefunds: { $sum: { $cond: ['$movements.sale', 0, 1] } },
      salesMinor: { $sum: { $cond: ['$movements.sale', '$amountMinor', 0] } },
      fullRefundsMinor: { $sum: { $cond: ['$movements.sale', 0, '$amountMinor'] } },
      sellerSalesMinor: { $sum: { $cond: ['$movements.sale', '$sellerMinor', 0] } },
      sellerRefundsMinor: { $sum: { $cond: ['$movements.sale', 0, '$sellerMinor'] } },
      commissionMinor: { $sum: { $cond: ['$movements.sale', '$commissionMinor', 0] } },
    } },
    { $sort: { '_id.date': 1, '_id.currency': 1 } },
    { $project: {
      _id: 0, date: '$_id.date', currency: '$_id.currency',
      sales: 1, fullRefunds: 1, salesMinor: 1, fullRefundsMinor: 1,
      sellerSalesMinor: 1, sellerRefundsMinor: 1, commissionMinor: 1,
    } },
  ]).option({ maxTimeMS: 2000 });

  return { mode: 'test', range, daily };
}
