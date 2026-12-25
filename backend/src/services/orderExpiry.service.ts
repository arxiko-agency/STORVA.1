import { OrderModel } from '../models';
import { refreshCustomerStats, releaseOrderCoupon } from './orderEffects.service';
import { restoreStockForOrder } from './product.service';

export const UNPAID_ORDER_TTL_MINUTES = 30;
/** Time to retry after a failed attempt before the stock is released. */
export const FAILED_PAYMENT_GRACE_MINUTES = 5;

/**
 * Cancels online orders left unpaid and returns their stock and coupon use.
 * Each order is claimed atomically, so two server instances cannot release it twice.
 */
export async function expireUnpaidOrders(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - UNPAID_ORDER_TTL_MINUTES * 60 * 1000);
  const failedCutoff = new Date(now.getTime() - FAILED_PAYMENT_GRACE_MINUTES * 60 * 1000);
  const reason = 'Payment not received in time';
  let expired = 0;

  for (;;) {
    const order = await OrderModel.findOneAndUpdate(
      {
        paymentMethod: { $in: ['online', 'upi'] },
        paymentStatus: { $in: ['pending', 'failed'] },
        orderStatus: 'pending',
        $or: [
          { createdAt: { $lt: cutoff } },
          { paymentStatus: 'failed', updatedAt: { $lt: failedCutoff } },
        ],
      },
      {
        $inc: { __v: 1 },
        $set: {
          orderStatus: 'cancelled',
          cancelledAt: now,
          cancellation: { reason, cancelledByRole: 'system', cancelledAt: now },
        },
        $push: {
          statusHistory: {
            status: 'cancelled',
            note: reason,
            actorId: null,
            actorRole: 'system',
            changedAt: now,
          },
        },
      },
      { returnDocument: 'after' },
    ).exec();
    if (!order) return expired;

    const tenantId = String(order.tenantId);
    await restoreStockForOrder(
      tenantId,
      order.items.map((i) => ({ productId: String(i.productId), quantity: i.quantity })),
    );
    await releaseOrderCoupon(order);
    await refreshCustomerStats(order.tenantId, order.customer?.email).catch(() => undefined);
    expired += 1;
  }
}
