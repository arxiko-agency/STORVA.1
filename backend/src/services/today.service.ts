import { Types } from 'mongoose';
import { requireTenantContext } from '../utils/tenantContext';
import { OrderModel, ProductModel, StoreThemeModel } from '../models';

const IST_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Start of the current day in India (UTC+5:30). */
export function startOfIstDay(now = new Date()): Date {
  return new Date(Math.floor((now.getTime() + IST_MS) / DAY_MS) * DAY_MS - IST_MS);
}

export async function getTodaySummary() {
  const tenantId = new Types.ObjectId(requireTenantContext().tenantId);
  const since = startOfIstDay();
  const [ordersToday, paid, byStatus, products, published] = await Promise.all([
    OrderModel.countDocuments({ tenantId, createdAt: { $gte: since } }),
    OrderModel.aggregate<{ total: number }>([
      { $match: { tenantId, paymentStatus: 'paid', paidAt: { $gte: since } } },
      { $group: { _id: null, total: { $sum: '$pricing.total' } } },
    ]),
    OrderModel.aggregate<{ _id: string; count: number }>([
      { $match: { tenantId } },
      { $group: { _id: '$orderStatus', count: { $sum: 1 } } },
    ]),
    ProductModel.countDocuments({ tenantId, deletedAt: null }),
    StoreThemeModel.exists({ tenantId, publishedAt: { $ne: null } }),
  ]);
  const count = (s: string) => byStatus.find((r) => r._id === s)?.count ?? 0;
  return {
    ordersToday,
    revenueToday: paid[0]?.total ?? 0,
    toConfirm: count('pending'),
    toShip: count('confirmed') + count('processing'),
    fulfilment: byStatus.map((r) => ({ status: r._id, count: r.count })),
    setup: [
      { label: 'Add a product', done: products > 0 },
      { label: 'Publish your store design', done: Boolean(published) },
      { label: 'Receive your first order', done: byStatus.length > 0 },
    ],
  };
}
