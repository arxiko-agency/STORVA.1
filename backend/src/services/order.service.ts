import { QueryFilter, Types } from 'mongoose';
import {
  IOrder,
  OrderModel,
  OrderStatus,
  PaymentStatus,
  UserRole,
} from '../models';
import { refundableAmount } from '../utils/refunds';
import { AppError } from '../utils/AppError';
import {
  canCustomerCancelOrder,
  canTransitionOrderStatus,
  canTransitionToRefunded,
  shouldRestoreStockOnCancel,
} from '../utils/orderRules';
import { requireTenantContext } from '../utils/tenantContext';
import { resolveActiveStoreForShop, validateSessionKey } from './cart.service';
import { notifyCustomerOrderEmail, notifyOwnerEvent } from './notification.service';
import { refreshCustomerStats, releaseOrderCoupon } from './orderEffects.service';
import { restoreStockForOrder } from './product.service';

export interface ListOrdersFilter {
  status?: OrderStatus;
  paymentStatus?: PaymentStatus;
  search?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedOrders {
  items: IOrder[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export async function listStoreOrders(filters: ListOrdersFilter = {}): Promise<PaginatedOrders> {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);

  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));

  const query: QueryFilter<IOrder> = {
    tenantId: tenantObjectId,
  };

  if (filters.status) {
    query.orderStatus = filters.status;
  }

  if (filters.paymentStatus) {
    query.paymentStatus = filters.paymentStatus;
  }

  if (filters.search && filters.search.trim().length > 0) {
    const escaped = filters.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    query.$or = [
      { orderNumber: regex },
      { 'customer.fullName': regex },
      { 'customer.email': regex },
      { 'customer.phone': regex },
    ];
  }

  const [items, total] = await Promise.all([
    OrderModel.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec(),
    OrderModel.countDocuments(query),
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getStoreOrderById(orderId: string): Promise<IOrder> {
  const { tenantId } = requireTenantContext();
  if (!Types.ObjectId.isValid(orderId)) {
    throw new AppError('Invalid order identifier', 400, 'INVALID_ORDER_ID');
  }

  const order = await OrderModel.findOne({
    _id: orderId,
    tenantId: new Types.ObjectId(tenantId),
  }).exec();

  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }

  return order;
}

export async function updateStoreOrderStatus(
  orderId: string,
  nextStatus: OrderStatus,
  actor: { userId: string; role: UserRole },
  options?: {
    note?: string;
    courier?: string;
    trackingNumber?: string;
    trackingUrl?: string;
  },
): Promise<IOrder> {
  const order = await getStoreOrderById(orderId);
  const previousStatus = order.orderStatus;

  if (previousStatus === nextStatus) {
    throw new AppError(`Order is already ${nextStatus}`, 400, 'ORDER_ALREADY_IN_STATUS');
  }

  if (!canTransitionOrderStatus(previousStatus, nextStatus)) {
    throw new AppError(
      `Cannot transition order from "${previousStatus}" to "${nextStatus}"`,
      400,
      'INVALID_ORDER_TRANSITION',
    );
  }

  if (
    (order.paymentMethod === 'online' || order.paymentMethod === 'upi') &&
    order.paymentStatus !== 'paid' &&
    ['confirmed', 'processing', 'shipped'].includes(nextStatus)
  ) {
    throw new AppError('This online order has not been paid', 409, 'ORDER_NOT_PAID');
  }

  if (nextStatus === 'refunded' && !canTransitionToRefunded(order.paymentStatus)) {
    throw new AppError(
      'Only paid orders can be marked as refunded',
      400,
      'REFUND_NOT_ELIGIBLE',
    );
  }

  if (nextStatus === 'refunded' && (order.gatewayPaymentId || (order.refundedAmount ?? 0) > 0) && refundableAmount(order) > 0) {
    throw new AppError(
      'Use the refund action so the money is returned through Razorpay',
      409,
      'REFUND_REQUIRED',
    );
  }

  const now = new Date();
  order.orderStatus = nextStatus;

  if (nextStatus === 'confirmed' && !order.confirmedAt) order.confirmedAt = now;
  if (nextStatus === 'shipped' && !order.shippedAt) order.shippedAt = now;
  if (nextStatus === 'delivered' && !order.deliveredAt) order.deliveredAt = now;
  if (nextStatus === 'cancelled') {
    order.cancelledAt = now;
    order.cancellation = {
      reason: options?.note?.trim() || 'Cancelled by store',
      cancelledByRole: actor.role === 'super_admin' ? 'super_admin' : 'store_owner',
      cancelledAt: now,
    };
  }
  if (nextStatus === 'refunded') {
    order.refundedAt = now;
    order.paymentStatus = 'refunded';
    order.refundedAmount = order.pricing.total;
  }

  if (options?.courier !== undefined || options?.trackingNumber !== undefined || options?.trackingUrl !== undefined) {
    order.tracking = {
      courier: options.courier?.trim() || order.tracking?.courier || null,
      trackingNumber: options.trackingNumber?.trim() || order.tracking?.trackingNumber || null,
      trackingUrl: options.trackingUrl?.trim() || order.tracking?.trackingUrl || null,
    };
  }

  order.statusHistory.push({
    status: nextStatus,
    note: options?.note?.trim() ?? '',
    actorId: actor.userId,
    actorRole: actor.role === 'super_admin' ? 'super_admin' : 'store_owner',
    changedAt: now,
  });

  await order.save();

  if (shouldRestoreStockOnCancel(previousStatus, nextStatus)) {
    await restoreStockForOrder(
      String(order.tenantId),
      order.items.map((item) => ({
        productId: String(item.productId),
        quantity: item.quantity,
      })),
    );
  }

  if (nextStatus === 'cancelled') {
    // The order is already saved as cancelled: a failure here must not fail the request.
    await releaseOrderCoupon(order).catch((error: unknown) =>
      console.error('[STORVA API] Coupon release failed:', error),
    );
  }
  await refreshCustomerStats(order.tenantId, order.customer?.email).catch(() => undefined);

  void notifyOwnerEvent({
    tenantId: String(order.tenantId),
    kind: nextStatus === 'cancelled' ? 'order_cancelled' : 'order_status',
    title: `Order ${order.orderNumber} ${nextStatus}`,
    body: `Order ${order.orderNumber} status updated from ${previousStatus} to ${nextStatus}.`,
    link: '/orders',
  }).catch(() => undefined);

  void notifyCustomerOrderEmail({
    tenantId: String(order.tenantId),
    customerEmail: order.customer?.email,
    customerName: order.customer?.fullName,
    orderNumber: order.orderNumber,
    statusLabel: nextStatus.charAt(0).toUpperCase() + nextStatus.slice(1),
    note: options?.note,
  }).catch(() => undefined);

  return order;
}

export async function listCustomerStorefrontOrders(
  slug: string,
  sessionKey?: string,
  customerId?: string | null,
): Promise<IOrder[]> {
  const store = await resolveActiveStoreForShop(slug);
  const tenantObjectId = new Types.ObjectId(String(store._id));

  const orConditions: QueryFilter<IOrder>[] = [];
  if (customerId && Types.ObjectId.isValid(customerId)) {
    orConditions.push({ customerId: new Types.ObjectId(customerId) });
  }
  if (sessionKey && sessionKey.trim().length >= 8) {
    orConditions.push({ sessionKey: validateSessionKey(sessionKey) });
  }

  if (orConditions.length === 0) {
    throw new AppError(
      'Customer authentication or x-cart-session is required to view order history',
      400,
      'CUSTOMER_SESSION_REQUIRED',
    );
  }

  return OrderModel.find({
    tenantId: tenantObjectId,
    $or: orConditions,
  })
    .sort({ createdAt: -1 })
    .limit(50)
    .exec();
}

export async function cancelCustomerStorefrontOrder(
  slug: string,
  orderId: string,
  sessionKey: string | undefined,
  customerId: string | null | undefined,
  reason?: string,
): Promise<IOrder> {
  const store = await resolveActiveStoreForShop(slug);
  const tenantObjectId = new Types.ObjectId(String(store._id));

  if (!Types.ObjectId.isValid(orderId)) {
    throw new AppError('Invalid order identifier', 400, 'INVALID_ORDER_ID');
  }

  const orConditions: QueryFilter<IOrder>[] = [];
  if (customerId && Types.ObjectId.isValid(customerId)) {
    orConditions.push({ customerId: new Types.ObjectId(customerId) });
  }
  if (sessionKey && sessionKey.trim().length >= 8) {
    orConditions.push({ sessionKey: validateSessionKey(sessionKey) });
  }

  if (orConditions.length === 0) {
    throw new AppError(
      'Customer authentication or x-cart-session is required',
      400,
      'CUSTOMER_SESSION_REQUIRED',
    );
  }

  const order = await OrderModel.findOne({
    _id: orderId,
    tenantId: tenantObjectId,
    $or: orConditions,
  }).exec();

  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }

  if (!canCustomerCancelOrder(order.orderStatus)) {
    throw new AppError(
      `Orders in "${order.orderStatus}" status can no longer be cancelled`,
      409,
      'ORDER_CANNOT_BE_CANCELLED',
    );
  }

  const previousStatus = order.orderStatus;
  const now = new Date();
  order.orderStatus = 'cancelled';
  order.cancelledAt = now;
  order.cancellation = {
    reason: reason?.trim() || 'Cancelled by customer',
    cancelledByRole: 'customer',
    cancelledAt: now,
  };
  order.statusHistory.push({
    status: 'cancelled',
    note: reason?.trim() || 'Cancelled by customer',
    actorId: customerId ?? null,
    actorRole: 'customer',
    changedAt: now,
  });

  await order.save();

  if (shouldRestoreStockOnCancel(previousStatus, 'cancelled')) {
    await restoreStockForOrder(
      String(order.tenantId),
      order.items.map((item) => ({
        productId: String(item.productId),
        quantity: item.quantity,
      })),
    );
  }

  {
    // The order is already saved as cancelled: a failure here must not fail the request.
    await releaseOrderCoupon(order).catch((error: unknown) =>
      console.error('[STORVA API] Coupon release failed:', error),
    );
  }
  await refreshCustomerStats(order.tenantId, order.customer?.email).catch(() => undefined);

  void notifyOwnerEvent({
    tenantId: String(order.tenantId),
    kind: 'order_cancelled',
    title: `Order ${order.orderNumber} cancelled by customer`,
    body: `Customer cancelled order ${order.orderNumber}.${reason ? ` Reason: ${reason}` : ''}`,
    link: '/orders',
  }).catch(() => undefined);

  void notifyCustomerOrderEmail({
    tenantId: String(order.tenantId),
    customerEmail: order.customer?.email,
    customerName: order.customer?.fullName,
    orderNumber: order.orderNumber,
    statusLabel: 'Cancelled',
    note: reason,
  }).catch(() => undefined);

  return order;
}
