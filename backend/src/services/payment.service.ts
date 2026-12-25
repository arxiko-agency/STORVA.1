import { SubscriptionModel } from '../models/Subscription.model';
import mongoose, { Types } from 'mongoose';
import { env } from '../config/env';
import {
  IOrder,
  OrderModel,
  PaymentStatus,
  UserRole,
  WebhookEventModel,
} from '../models';
import { applyRefund, refundableAmount } from '../utils/refunds';
import { AppError } from '../utils/AppError';
import { logPaymentEvent } from '../utils/paymentLogger';
import {
  createRazorpayGatewayOrder,
  createRazorpayGatewayRefund,
  fetchRazorpayGatewayPayment,
  fetchRazorpayGatewayRefund,
  getRazorpayConfig,
  hmacSha256Hex,
  timingSafeEqualStr,
  verifyRazorpayOrderSignature,
} from '../utils/razorpay';
import { requireTenantContext } from '../utils/tenantContext';
import { resolveActiveStoreForShop, validateSessionKey } from './cart.service';
import { notifyOwnerEvent } from './notification.service';
import { refreshCustomerStats } from './orderEffects.service';
import { confirmSubscriptionFromWebhook, revokeSubscriptionForRefund } from './subscription.service';

async function findStorefrontOrderForSession(
  slug: string,
  orderId: string,
  sessionKey: string,
  customerId?: string | null,
): Promise<IOrder> {
  const store = await resolveActiveStoreForShop(slug);
  const tenantObjectId = new Types.ObjectId(String(store._id));

  if (!Types.ObjectId.isValid(orderId)) {
    throw new AppError('Invalid order identifier', 400, 'INVALID_ORDER_ID');
  }

  const validKey = validateSessionKey(sessionKey);
  const orConds: Array<Record<string, unknown>> = [{ sessionKey: validKey }];
  if (customerId && Types.ObjectId.isValid(customerId)) {
    orConds.push({ customerId: new Types.ObjectId(customerId) });
  }

  const order = await OrderModel.findOne({
    _id: orderId,
    tenantId: tenantObjectId,
    $or: orConds,
  }).exec();

  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }
  return order;
}

/**
 * Creates a backend-verified Razorpay payment order for an existing STORVA order.
 */
export async function createPaymentSession(
  slug: string,
  orderId: string,
  sessionKey: string,
  customerId?: string | null,
) {
  const store = await resolveActiveStoreForShop(slug);
  if (store.settings?.onlinePaymentsEnabled === false) {
    throw new AppError(
      'Online payments are disabled for this store',
      400,
      'ONLINE_PAYMENTS_DISABLED',
    );
  }

  const order = await findStorefrontOrderForSession(slug, orderId, sessionKey, customerId);
  if (order.paymentStatus === 'paid') {
    throw new AppError('This order is already paid', 409, 'ORDER_ALREADY_PAID');
  }
  if (order.paymentStatus === 'refunded' || order.orderStatus === 'refunded') {
    throw new AppError('This order has been refunded', 409, 'ORDER_REFUNDED');
  }
  if (order.paymentMethod === 'cod' || order.paymentMethod === 'bank_transfer') {
    throw new AppError('This order does not use online payment', 409, 'PAYMENT_METHOD_MISMATCH');
  }
  if (order.orderStatus === 'cancelled') {
    throw new AppError('Cannot pay for a cancelled order', 409, 'ORDER_CANCELLED');
  }

  const amountPaise = Math.round(order.pricing.total * 100);
  if (amountPaise <= 0) {
    throw new AppError('Order total must be greater than zero', 400, 'INVALID_AMOUNT');
  }

  // Reuse the gateway order on retry, so a payment made on an earlier attempt is never orphaned.
  const { config, order: rzOrder } = order.gatewayOrderId
    ? {
        config: getRazorpayConfig(),
        order: {
          id: order.gatewayOrderId,
          amount: amountPaise,
          currency: order.pricing.currency || 'INR',
        },
      }
    : await createRazorpayGatewayOrder({
        amountPaise,
        currency: order.pricing.currency || 'INR',
        receipt: order.orderNumber,
        notes: {
          storvaOrderId: String(order._id),
          storeSlug: store.slug,
        },
      });

  order.paymentProvider = 'razorpay';
  order.paymentStatus = 'pending';
  order.gatewayOrderId = rzOrder.id;
  order.paymentError = null;
  try {
    await order.save();
  } catch (err) {
    // A simultaneous request saved first: re-read so both use the same gateway order.
    if (err instanceof mongoose.Error.VersionError) {
      return createPaymentSession(slug, orderId, sessionKey, customerId);
    }
    throw err;
  }

  logPaymentEvent({
    eventType: 'payment.order_created',
    status: 'info',
    orderId: String(order._id),
    tenantId: String(order.tenantId),
    amount: order.pricing.total,
    gatewayOrderId: rzOrder.id,
    message: `Created Razorpay order (${config.mode})`,
  });

  return {
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    keyId: config.keyId,
    gatewayOrderId: rzOrder.id,
    amountPaise: rzOrder.amount,
    currency: rzOrder.currency,
    mode: config.mode,
    isSimulatedTest: config.isSimulatedTest,
    testSignatureHint: config.isSimulatedTest
      ? hmacSha256Hex(config.keySecret, `${rzOrder.id}|pay_test_${order.orderNumber}`)
      : undefined,
    testPaymentIdHint: config.isSimulatedTest ? `pay_test_${order.orderNumber}` : undefined,
  };
}

/**
 * Verifies a Razorpay payment signature strictly on the backend.
 * Never trusts payment status sent by the frontend.
 */
export async function verifyRazorpayOrderPayment(
  slug: string,
  orderId: string,
  sessionKey: string,
  payload: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  },
  customerId?: string | null,
): Promise<IOrder> {
  const order = await findStorefrontOrderForSession(slug, orderId, sessionKey, customerId);

  if (order.paymentStatus === 'paid' || order.paymentStatus === 'refunded') {
    return order;
  }

  if (!order.gatewayOrderId || order.gatewayOrderId !== payload.razorpayOrderId) {
    throw new AppError(
      'Payment order reference does not match this order',
      400,
      'PAYMENT_ORDER_MISMATCH',
    );
  }

  const config = getRazorpayConfig();
  const validSig = verifyRazorpayOrderSignature(
    payload.razorpayOrderId,
    payload.razorpayPaymentId,
    payload.razorpaySignature,
    config.keySecret,
  );

  if (!validSig) {
    order.paymentStatus = 'failed';
    order.paymentError = 'Invalid payment signature';
    await order.save();
    logPaymentEvent({
      eventType: 'payment.invalid_signature',
      status: 'warning',
      orderId: String(order._id),
      tenantId: String(order.tenantId),
      gatewayOrderId: order.gatewayOrderId,
      gatewayPaymentId: payload.razorpayPaymentId,
      message: 'Rejected payment verification due to invalid signature',
    });
    throw new AppError('Invalid payment signature', 400, 'INVALID_PAYMENT_SIGNATURE');
  }

  if (!config.isSimulatedTest) {
    const rzPayment = await fetchRazorpayGatewayPayment(payload.razorpayPaymentId);
    const expectedPaise = Math.round(order.pricing.total * 100);
    if (
      rzPayment.order_id !== order.gatewayOrderId ||
      rzPayment.amount !== expectedPaise ||
      !['captured', 'authorized'].includes(rzPayment.status)
    ) {
      throw new AppError(
        'Gateway payment verification mismatch',
        400,
        'PAYMENT_VERIFICATION_FAILED',
      );
    }
    // Authorized money is not collected yet; the payment.captured webhook confirms it.
    if (rzPayment.status !== 'captured') {
      throw new AppError('Payment is awaiting capture', 409, 'PAYMENT_NOT_CAPTURED');
    }
  }

  const now = new Date();
  order.paymentStatus = 'paid';
  order.paymentProvider = 'razorpay';
  order.gatewayPaymentId = payload.razorpayPaymentId;
  order.paidAt = now;
  order.paymentError = null;

  if (order.orderStatus === 'pending') {
    order.orderStatus = 'confirmed';
    order.confirmedAt = now;
    order.statusHistory.push({
      status: 'confirmed',
      note: `Payment verified (${payload.razorpayPaymentId})`,
      actorId: customerId ?? null,
      actorRole: customerId ? 'customer' : 'system',
      changedAt: now,
    });
  }

  try {
    await order.save();
  } catch (err) {
    // The webhook or expiry job changed the order first: re-read and apply again.
    if (err instanceof mongoose.Error.VersionError) {
      return verifyRazorpayOrderPayment(slug, orderId, sessionKey, payload, customerId);
    }
    throw err;
  }
  await refreshCustomerStats(order.tenantId, order.customer?.email).catch(() => undefined);
  logPaymentEvent({
    eventType: 'payment.verified',
    status: 'success',
    orderId: String(order._id),
    tenantId: String(order.tenantId),
    amount: order.pricing.total,
    gatewayOrderId: order.gatewayOrderId,
    gatewayPaymentId: payload.razorpayPaymentId,
    message: 'Verified online payment signature',
  });
  void notifyOwnerEvent({
    tenantId: String(order.tenantId),
    kind: 'payment_update',
    title:
      order.orderStatus === 'cancelled'
        ? `Refund needed: paid after ${order.orderNumber} was cancelled`
        : `Payment received for ${order.orderNumber}`,
    body: `Online payment of ₹${order.pricing.total} verified (${payload.razorpayPaymentId}).`,
    link: '/orders',
    dedupeKey: `pay_ok:${String(order._id)}`,
  }).catch(() => undefined);
  return order;
}

/**
 * Records a failed or user-cancelled payment attempt without falsely marking the order paid.
 */
export async function recordPaymentAttemptFailure(
  slug: string,
  orderId: string,
  sessionKey: string,
  input: { reason?: string; cancelled?: boolean },
  customerId?: string | null,
): Promise<IOrder> {
  const order = await findStorefrontOrderForSession(slug, orderId, sessionKey, customerId);
  if (order.paymentMethod === 'cod' || order.paymentMethod === 'bank_transfer') {
    throw new AppError('This order does not use online payment', 409, 'PAYMENT_METHOD_MISMATCH');
  }
  if (order.paymentStatus === 'paid' || order.paymentStatus === 'refunded') {
    return order;
  }

  order.paymentStatus = input.cancelled ? 'pending' : 'failed';
  order.paymentError = input.reason?.trim() || (input.cancelled ? 'Payment cancelled by customer' : 'Payment failed');
  await order.save();
  logPaymentEvent({
    eventType: input.cancelled ? 'payment.cancelled' : 'payment.failed',
    status: 'warning',
    orderId: String(order._id),
    tenantId: String(order.tenantId),
    gatewayOrderId: order.gatewayOrderId,
    message: order.paymentError,
  });
  void notifyOwnerEvent({
    tenantId: String(order.tenantId),
    kind: 'payment_update',
    title: `Payment ${input.cancelled ? 'cancelled' : 'failed'} for ${order.orderNumber}`,
    body: order.paymentError || 'Customer payment attempt did not complete.',
    link: '/orders',
  }).catch(() => undefined);
  return order;
}

/**
 * Allows authorized Store Owners / Super Admins to update COD payment status (e.g., collected -> paid).
 */
export async function updateOrderPaymentStatus(
  orderId: string,
  nextStatus: PaymentStatus,
  actor: { userId: string; role: UserRole },
  note?: string,
): Promise<IOrder> {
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

  if (order.orderStatus === 'cancelled' && nextStatus === 'paid') {
    throw new AppError('Cannot mark a cancelled order as paid', 400, 'ORDER_CANCELLED');
  }

  if (order.paymentMethod === 'online' || order.paymentMethod === 'upi') {
    throw new AppError('Online payments are confirmed only by Razorpay', 409, 'PAYMENT_STATUS_LOCKED');
  }

  if (nextStatus === 'refunded') {
    throw new AppError('Use the refund action to refund an order', 409, 'PAYMENT_STATUS_LOCKED');
  }

  if (order.gatewayPaymentId || order.paymentStatus === 'refunded' || (order.refundedAmount ?? 0) > 0) {
    throw new AppError(
      'Payment status of gateway-paid or refunded orders cannot be edited manually',
      409,
      'PAYMENT_STATUS_LOCKED',
    );
  }

  const now = new Date();
  order.paymentStatus = nextStatus;
  if (nextStatus === 'paid') {
    order.paidAt = order.paidAt ?? now;
    order.paymentError = null;
  }

  order.statusHistory.push({
    status: order.orderStatus,
    note: note?.trim() || `Payment status updated to ${nextStatus}`,
    actorId: actor.userId,
    actorRole: actor.role === 'super_admin' ? 'super_admin' : 'store_owner',
    changedAt: now,
  });

  await order.save();
  logPaymentEvent({
    eventType: 'payment.status_updated',
    status: nextStatus === 'paid' ? 'success' : 'info',
    orderId: String(order._id),
    tenantId: String(order.tenantId),
    amount: order.pricing?.total,
    message: `Payment status updated to ${nextStatus}`,
  });
  return order;
}

/**
 * Initiates and verifies a full or partial refund for a paid order,
 * preventing duplicate refund processing and enforcing tenant isolation.
 */
export async function refundOrder(
  orderId: string,
  input: { amount?: number; reason?: string },
  actor: { userId: string; role: UserRole },
): Promise<IOrder> {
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

  if (order.paymentStatus === 'refunded' || refundableAmount(order) <= 0) {
    throw new AppError('This order has already been refunded', 409, 'REFUND_ALREADY_PROCESSED');
  }

  if (order.refund?.status === 'pending') {
    throw new AppError('A refund is already in progress for this order', 409, 'REFUND_IN_PROGRESS');
  }

  if (order.paymentStatus !== 'paid') {
    throw new AppError('Only paid orders can be refunded', 400, 'ORDER_NOT_PAID');
  }

  const refundAmount =
    typeof input.amount === 'number' ? Math.round(input.amount * 100) / 100 : refundableAmount(order);

  if (refundAmount <= 0 || refundAmount > refundableAmount(order)) {
    throw new AppError(
      `Refund amount must be greater than zero and cannot exceed ₹${refundableAmount(order)}`,
      400,
      'INVALID_REFUND_AMOUNT',
    );
  }

  const now = new Date();
  const reason = input.reason?.trim() || 'Refund issued by store owner';
  const actorRole: 'store_owner' | 'super_admin' =
    actor.role === 'super_admin' ? 'super_admin' : 'store_owner';

  if (order.gatewayPaymentId) {
    const amountPaise = Math.round(refundAmount * 100);
    // Claim the refund before moving money: optimisticConcurrency lets one request win.
    order.refund = {
      status: 'pending',
      amount: refundAmount,
      reason,
      gatewayRefundId: null,
      requestedBy: actor.userId,
      requestedAt: now,
      processedAt: null,
      error: null,
    };
    await order.save();

    const { config, refund } = await createRazorpayGatewayRefund({
      paymentId: order.gatewayPaymentId,
      amountPaise,
      notes: {
        storvaOrderId: String(order._id),
        reason,
      },
    }).catch(async (err: unknown) => {
      // Release only on a gateway error response. After a timeout the outcome is unknown,
      // so the claim stays pending for the refund webhook to settle.
      if (err instanceof AppError && order.refund) {
        order.refund.status = 'failed';
        order.refund.error = 'Gateway refund failed';
        await order.save();
      }
      throw err;
    });

    const verifiedRefund = config.isSimulatedTest
      ? refund
      : // The refund already exists, so a failed re-read must not lose its id and status.
        await fetchRazorpayGatewayRefund(refund.id).catch(() => refund);

    // Re-read: the refund webhook may have saved this order while the gateway call ran.
    const current = (await OrderModel.findById(order._id).exec()) ?? order;
    applyRefund(
      current,
      verifiedRefund.id,
      {
        status: verifiedRefund.status,
        amount: refundAmount,
        reason,
        gatewayRefundId: verifiedRefund.id,
        requestedBy: actor.userId,
        requestedAt: now,
        processedAt: verifiedRefund.status === 'processed' ? now : null,
        error: verifiedRefund.status === 'failed' ? 'Gateway refund failed' : null,
      },
      now,
    );

    current.statusHistory.push({
      status: current.orderStatus,
      note: `Refund ${verifiedRefund.status} (${verifiedRefund.id}): ₹${refundAmount} - ${reason}`,
      actorId: actor.userId,
      actorRole,
      changedAt: now,
    });

    await current.save();
    await refreshCustomerStats(current.tenantId, current.customer?.email).catch(() => undefined);
    logPaymentEvent({
      eventType: `refund.${verifiedRefund.status}`,
      status: verifiedRefund.status === 'failed' ? 'error' : 'success',
      orderId: String(order._id),
      tenantId: String(order.tenantId),
      amount: refundAmount,
      gatewayPaymentId: order.gatewayPaymentId,
      gatewayRefundId: verifiedRefund.id,
      message: `Gateway refund ${verifiedRefund.status}`,
    });
    return current;
  }

  applyRefund(
    order,
    `manual_${new Types.ObjectId().toString()}`,
    {
      status: 'processed',
      amount: refundAmount,
      reason,
      gatewayRefundId: null,
      requestedBy: actor.userId,
      requestedAt: now,
      processedAt: now,
      error: null,
    },
    now,
  );
  order.statusHistory.push({
    status: order.orderStatus,
    note: `COD refund processed: ₹${refundAmount} - ${reason}`,
    actorId: actor.userId,
    actorRole,
    changedAt: now,
  });

  await order.save();
  await refreshCustomerStats(order.tenantId, order.customer?.email).catch(() => undefined);
  logPaymentEvent({
    eventType: 'refund.processed',
    status: 'success',
    orderId: String(order._id),
    tenantId: String(order.tenantId),
    amount: refundAmount,
    message: 'COD refund processed',
  });
  return order;
}

/**
 * Verifies Razorpay webhook HMAC signature over the raw request body,
 * deduplicates events, and reconciles order payment status.
 */
export async function processRazorpayWebhook(
  rawBody: Buffer,
  signature: string | undefined,
  eventIdHeader: string | undefined,
): Promise<{ status: 'processed' | 'duplicate' }> {
  const secret = env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    throw new AppError('Webhook secret is not configured', 503, 'WEBHOOK_NOT_CONFIGURED');
  }

  const expected = hmacSha256Hex(secret, rawBody);
  if (!signature || !timingSafeEqualStr(expected, signature)) {
    logPaymentEvent({
      eventType: 'webhook.invalid_signature',
      status: 'warning',
      message: 'Rejected Razorpay webhook with invalid signature',
    });
    throw new AppError('Invalid webhook signature', 401, 'INVALID_WEBHOOK_SIGNATURE');
  }

  const evt = JSON.parse(rawBody.toString('utf8')) as {
    event?: string;
    payload?: {
      payment?: { entity?: { id?: string; order_id?: string; amount?: number; error_description?: string } };
      order?: { entity?: { id?: string } };
      refund?: { entity?: { id?: string; payment_id?: string; amount?: number; status?: string; notes?: { reason?: string } } };
    };
  };

  const eventId = eventIdHeader?.trim() || `sha:${expected}`;
  const existing = await WebhookEventModel.findOne({ eventId }).lean();
  if (existing) {
    return { status: 'duplicate' };
  }

  try {
    await WebhookEventModel.create({
      eventId,
      provider: 'razorpay',
      eventType: String(evt.event ?? 'unknown'),
    });
  } catch (err) {
    // A concurrent delivery of the same event won the unique index.
    if ((err as { code?: number }).code === 11000) return { status: 'duplicate' };
    throw err;
  }

  try {
    const eventType = String(evt.event ?? '');
    const payEntity = evt.payload?.payment?.entity;
    const refundEntity = evt.payload?.refund?.entity;
    const now = new Date();

    if (eventType.startsWith('refund.') && refundEntity?.payment_id) {
      // A refunded subscription payment ends paid access at once.
      if (eventType !== 'refund.failed' && refundEntity.status !== 'failed' && mongoose.connection.readyState === 1) {
        const refundedSub = await SubscriptionModel.findOne({ gatewayPaymentId: refundEntity.payment_id }).exec();
        if (refundedSub) await revokeSubscriptionForRefund(refundedSub);
      }
      const order = await OrderModel.findOne({ gatewayPaymentId: refundEntity.payment_id }).exec();
      // Events can arrive out of order: never move a processed refund backwards.
      if (order && refundEntity.id) {
        const rfStatus =
          refundEntity.status === 'processed'
            ? 'processed'
            : refundEntity.status === 'failed'
              ? 'failed'
              : 'pending';
        const rfAmount =
          typeof refundEntity.amount === 'number'
            ? Math.round(refundEntity.amount) / 100
            : order.pricing.total;

        applyRefund(
          order,
          refundEntity.id,
          {
            status: rfStatus,
            amount: rfAmount,
            reason: refundEntity.notes?.reason ?? order.refund?.reason ?? '',
            gatewayRefundId: refundEntity.id,
            requestedBy: order.refund?.requestedBy ?? null,
            requestedAt: order.refund?.requestedAt ?? now,
            processedAt: rfStatus === 'processed' ? now : null,
            error: rfStatus === 'failed' ? 'Gateway refund failed' : null,
          },
          now,
        );

        order.statusHistory.push({
          status: order.orderStatus,
          note: `Webhook refund ${rfStatus} (${refundEntity.id ?? 'gateway'})`,
          actorId: null,
          actorRole: 'system',
          changedAt: now,
        });
        await order.save();
        await refreshCustomerStats(order.tenantId, order.customer?.email).catch(() => undefined);

        logPaymentEvent({
          eventType: `webhook.refund_${rfStatus}`,
          status: rfStatus === 'failed' ? 'error' : 'success',
          orderId: String(order._id),
          tenantId: String(order.tenantId),
          amount: rfAmount,
          gatewayPaymentId: refundEntity.payment_id,
          gatewayRefundId: refundEntity.id ?? null,
          message: `Webhook reconciled refund (${eventType})`,
        });
      }
      return { status: 'processed' };
    }

    const rzOrderId = payEntity?.order_id ?? evt.payload?.order?.entity?.id;
    if (!rzOrderId) {
      return { status: 'processed' };
    }

    const order = await OrderModel.findOne({ gatewayOrderId: rzOrderId }).exec();
    if (!order) {
      // Not a store order: it may be a merchant paying for a STORVA plan.
      if (
        (eventType === 'payment.captured' || eventType === 'order.paid') &&
        payEntity?.id &&
        typeof payEntity.amount === 'number'
      ) {
        await confirmSubscriptionFromWebhook(rzOrderId, payEntity.id, payEntity.amount);
      }
      return { status: 'processed' };
    }

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      if (typeof payEntity?.amount === 'number' && typeof order.pricing?.total === 'number') {
        const expectedPaise = Math.round(order.pricing.total * 100);
        if (payEntity.amount !== expectedPaise) {
          logPaymentEvent({
            eventType: 'webhook.amount_mismatch',
            status: 'warning',
            orderId: String(order._id),
            tenantId: String(order.tenantId),
            amount: payEntity.amount / 100,
            gatewayOrderId: rzOrderId,
            gatewayPaymentId: payEntity?.id ?? null,
            message: `Rejected webhook payment capture due to amount mismatch (expected ${expectedPaise} paise)`,
          });
          return { status: 'processed' };
        }
      }

      if (order.paymentStatus !== 'paid' && order.paymentStatus !== 'refunded') {
        order.paymentStatus = 'paid';
        order.gatewayPaymentId = payEntity?.id ?? order.gatewayPaymentId ?? null;
        order.paidAt = now;
        order.paymentError = null;
        if (order.orderStatus === 'pending') {
          order.orderStatus = 'confirmed';
          order.confirmedAt = now;
        }
        order.statusHistory.push({
          status: order.orderStatus,
          note: `Webhook confirmed payment (${eventType})`,
          actorId: null,
          actorRole: 'system',
          changedAt: now,
        });
        await order.save();
        await refreshCustomerStats(order.tenantId, order.customer?.email).catch(() => undefined);
        void notifyOwnerEvent({
          tenantId: String(order.tenantId),
          kind: 'payment_update',
          title:
            order.orderStatus === 'cancelled'
              ? `Refund needed: paid after ${order.orderNumber} was cancelled`
              : `Payment received for ${order.orderNumber}`,
          body: `Online payment of ₹${order.pricing?.total} confirmed by Razorpay.`,
          link: '/orders',
          dedupeKey: `pay_ok:${String(order._id)}`,
        }).catch(() => undefined);

        logPaymentEvent({
          eventType: 'webhook.payment_captured',
          status: 'success',
          orderId: String(order._id),
          tenantId: String(order.tenantId),
          amount: order.pricing?.total,
          gatewayOrderId: rzOrderId,
          gatewayPaymentId: order.gatewayPaymentId,
          message: `Webhook confirmed payment (${eventType})`,
        });
      }
    } else if (eventType === 'payment.failed' && order.paymentStatus === 'pending') {
      order.paymentStatus = 'failed';
      order.paymentError = payEntity?.error_description ?? 'Payment failed via webhook';
      await order.save();

      logPaymentEvent({
        eventType: 'webhook.payment_failed',
        status: 'warning',
        orderId: String(order._id),
        tenantId: String(order.tenantId),
        gatewayOrderId: rzOrderId,
        gatewayPaymentId: payEntity?.id ?? null,
        message: 'Webhook marked payment failed',
      });
    }

    return { status: 'processed' };
  } catch (err) {
    await WebhookEventModel.deleteOne({ eventId }).catch(() => undefined);
    throw err;
  }
}
