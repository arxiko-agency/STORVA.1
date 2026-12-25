import mongoose, { Types } from 'mongoose';
import { CouponModel, CustomerModel, IOrder, OrderModel } from '../models';
import { releaseStoreCoupon } from './coupon.service';

/**
 * Returns a cancelled order's coupon use, once only. The claim is atomic, so repeated
 * or simultaneous calls for the same order cannot release it twice.
 */
export async function releaseOrderCoupon(order: IOrder): Promise<void> {
  const { couponCode } = order.pricing;
  if (!couponCode) return;
  const claim = await OrderModel.updateOne(
    { _id: order._id, tenantId: order.tenantId, couponReleasedAt: null },
    { $set: { couponReleasedAt: new Date() } },
    { timestamps: false },
  ).exec();
  if (claim.modifiedCount !== 1) return;

  // Orders placed before couponId was stored are matched by code.
  const couponId =
    order.couponId ??
    (await CouponModel.findOne({ tenantId: order.tenantId, code: couponCode }).select('_id').lean().exec())?._id;
  if (couponId) await releaseStoreCoupon(String(order.tenantId), String(couponId));
}

/**
 * Recounts a customer's orders and spend from the orders themselves, so nothing is
 * counted twice. Cancelled orders are left out, even if refunded later.
 */
export async function refreshCustomerStats(tenantId: Types.ObjectId, email: string | undefined): Promise<void> {
  if (mongoose.connection.readyState !== 1 || !email) return;
  const counted = { $or: [{ $eq: ['$paymentMethod', 'cod'] }, { $in: ['$paymentStatus', ['paid', 'refunded']] }] };
  const net = { $subtract: ['$pricing.total', { $ifNull: ['$refundedAmount', 0] }] };
  const [row] = await OrderModel.aggregate<{ orders: number; total: number }>([
    { $match: { tenantId, 'customer.email': email, orderStatus: { $ne: 'cancelled' }, cancelledAt: null } },
    {
      $group: {
        _id: null,
        orders: { $sum: 1 },
        total: { $sum: { $cond: [counted, { $max: [0, net] }, 0] } },
      },
    },
  ]);
  await CustomerModel.updateOne(
    { tenantId, email },
    { $set: { ordersCount: row?.orders ?? 0, totalSpent: row?.total ?? 0 } },
  );
}
