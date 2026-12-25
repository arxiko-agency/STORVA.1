import type { IOrder, OrderRefundInfo } from '../models/Order.model';

const money = (n: number) => Math.round(n * 100) / 100;

/** Amount that can still be refunded on a paid order. */
export function refundableAmount(order: IOrder): number {
  return money(Math.max(0, order.pricing.total - (order.refundedAmount ?? 0)));
}

/**
 * Records one refund attempt or result. Entries are keyed by refund id, so a
 * webhook that repeats a refund is never counted twice. The order is marked
 * refunded only once the processed refunds add up to the amount paid.
 */
export function applyRefund(
  order: IOrder,
  refundId: string,
  info: OrderRefundInfo & { amount: number },
  now: Date,
): void {
  const entries = order.refunds ?? [];
  const existing = entries.find((e) => e.refundId === refundId);
  // Events can arrive out of order: never move a processed refund backwards.
  if (existing?.status === 'processed' && info.status !== 'processed') return;

  if (existing) {
    existing.status = info.status;
    existing.amount = info.amount;
  } else {
    entries.push({ refundId, amount: info.amount, status: info.status });
  }
  order.refunds = entries;
  order.refundedAmount = money(
    order.refunds.reduce((sum, e) => sum + (e.status === 'processed' ? e.amount : 0), 0),
  );

  // Do not release another refund's in-progress claim.
  const claim = order.refund;
  const otherClaim =
    claim?.status === 'pending' &&
    (claim.gatewayRefundId ? claim.gatewayRefundId !== refundId : claim.amount !== info.amount);
  if (!otherClaim) order.refund = info;

  if (info.status === 'processed' && order.refundedAmount >= order.pricing.total) {
    order.paymentStatus = 'refunded';
    order.orderStatus = 'refunded';
    order.refundedAt = order.refundedAt ?? now;
  }
}
