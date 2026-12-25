import { OrderStatus, PaymentStatus } from '../models/Order.model';

export const ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
];

/**
 * Allowed status transitions for Store Owners / Super Admins.
 * Mirrors STORVA's sequential order lifecycle plus refund handling.
 */
export const ORDER_STATUS_FLOW: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'processing', 'cancelled'],
  confirmed: ['processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'refunded'],
  delivered: ['refunded'],
  cancelled: ['refunded'],
  refunded: [],
};

export function getAllowedNextStatuses(current: OrderStatus): OrderStatus[] {
  return ORDER_STATUS_FLOW[current] ?? [];
}

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return getAllowedNextStatuses(from).includes(to);
}

/**
 * Customers may cancel orders only before shipment (`pending`, `confirmed`, `processing`).
 */
export function canCustomerCancelOrder(status: OrderStatus): boolean {
  return status === 'pending' || status === 'confirmed' || status === 'processing';
}

export function shouldRestoreStockOnCancel(
  previousStatus: OrderStatus,
  nextStatus: OrderStatus,
): boolean {
  return previousStatus !== 'cancelled' && previousStatus !== 'refunded' && nextStatus === 'cancelled';
}

export function canTransitionToRefunded(paymentStatus: PaymentStatus): boolean {
  return paymentStatus === 'paid' || paymentStatus === 'refunded';
}
