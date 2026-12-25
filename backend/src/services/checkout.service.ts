import crypto from 'crypto';
import mongoose, { Types } from 'mongoose';
import { CartModel, CustomerModel, OrderAddress, OrderModel, PaymentMethod } from '../models';
import { AppError } from '../utils/AppError';
import { calculateOrderTotals } from '../utils/pricing';
import {
  hydrateCart,
  resolveActiveStoreForShop,
  validateSessionKey,
} from './cart.service';
import { cartRemindersAvailable } from './cartReminder.service';
import {
  consumeStoreCoupon,
  releaseStoreCoupon,
  validateStoreCouponForOrder,
} from './coupon.service';
import { getRazorpayConfig, isOnlinePaymentConfigured } from '../utils/razorpay';
import { notifyCustomerOrderEmail, notifyOwnerEvent } from './notification.service';
import { refreshCustomerStats } from './orderEffects.service';
import { assertShopperOrderAllowed } from './orderGuard.service';
import { deductStockForOrder, restoreStockForOrder } from './product.service';
import { assertPlanLimitForOrderCreation } from './subscription.service';

export interface PlaceOrderInput {
  customer: {
    fullName: string;
    email: string;
    phone: string;
  };
  shippingAddress: OrderAddress;
  billingAddress?: OrderAddress;
  sameAsShipping?: boolean;
  paymentMethod?: PaymentMethod;
  shippingMethodId?: string;
  couponCode?: string;
  notes?: string;
  idempotencyKey?: string;
}

function generateOrderNumber(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `STR-${ts}-${rand}`;
}

export async function getCheckoutQuote(
  slug: string,
  sessionKey: string,
  couponCode?: string,
  opts?: { shippingState?: string; shippingMethodId?: string },
) {
  const store = await resolveActiveStoreForShop(slug);
  const validKey = validateSessionKey(sessionKey);
  const tenantId = String(store._id);
  const tenantObjectId = new Types.ObjectId(tenantId);

  const cart = await CartModel.findOne({ tenantId: tenantObjectId, sessionKey: validKey }).exec();
  const hydrated = await hydrateCart(store, cart);

  if (hydrated.items.length === 0) {
    throw new AppError('Your cart is empty', 400, 'EMPTY_CART');
  }
  if (hydrated.hasStockIssues) {
    throw new AppError(
      'Some items in your cart are out of stock or exceed available quantity',
      409,
      'CART_STOCK_CONFLICT',
    );
  }

  let appliedCoupon: {
    couponId: string;
    code: string;
    discountAmount: number;
  } | null = null;

  if (couponCode && couponCode.trim()) {
    const validated = await validateStoreCouponForOrder(
      tenantId,
      couponCode,
      hydrated.subtotal,
    );
    appliedCoupon = {
      couponId: String(validated.coupon._id),
      code: validated.code,
      discountAmount: validated.discountAmount,
    };
  }

  const pricing = calculateOrderTotals({
    subtotal: hydrated.subtotal,
    discountAmount: appliedCoupon?.discountAmount ?? 0,
    couponCode: appliedCoupon?.code ?? null,
    shippingFee: store.settings?.shippingFee ?? 0,
    freeShippingAbove: store.settings?.freeShippingAbove ?? null,
    shippingState: opts?.shippingState,
    businessState: store.settings?.state ?? null,
    shippingZones: store.settings?.shippingZones ?? [],
    shippingMethodId: opts?.shippingMethodId,
    shippingMethods: store.settings?.shippingMethods ?? [],
    gstEnabled: store.settings?.gstEnabled,
    pricesIncludeGst: store.settings?.pricesIncludeGst,
    gstRate: store.settings?.gstRate ?? 0,
    currency: hydrated.currency,
  });

  if (!pricing.deliverable) {
    throw new AppError(
      `Delivery is not available in ${opts?.shippingState || 'this region'}`,
      400,
      'NON_DELIVERABLE_ZONE',
    );
  }

  return {
    store: {
      name: store.name,
      slug: store.slug,
      domain: store.domain,
    },
    items: hydrated.items,
    pricing,
    onlinePaymentAvailable:
      store.settings?.onlinePaymentsEnabled !== false && isOnlinePaymentConfigured(),
    codAvailable: store.settings?.codEnabled !== false && pricing.codAllowedForZone,
    shippingMethods: (store.settings?.shippingMethods ?? []).filter((m) => m.enabled),
    appliedCouponId: appliedCoupon?.couponId ?? null,
    cartRemindersAvailable: cartRemindersAvailable(store),
  };
}

/**
 * Places an order using strictly database-verified prices, stock, and totals.
 * Any client-supplied prices or totals are ignored.
 */
const checkoutsInFlight = new Map<string, Promise<unknown>>();

/**
 * Runs submits that share an idempotency key one after another. Otherwise the
 * first order empties the cart while its twin is still reading it, and the twin
 * fails. Covers one server process, which is what the production stack runs.
 */
export async function placeCustomerOrder(...args: Parameters<typeof createCustomerOrder>) {
  const [slug, sessionKey, input] = args;
  const idempotencyKey = input.idempotencyKey?.trim();
  if (!idempotencyKey) return createCustomerOrder(...args);

  const key = JSON.stringify([slug, sessionKey, idempotencyKey]);
  const previous = checkoutsInFlight.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(() => createCustomerOrder(...args));
  checkoutsInFlight.set(key, current);
  try {
    return await current;
  } finally {
    if (checkoutsInFlight.get(key) === current) checkoutsInFlight.delete(key);
  }
}

async function createCustomerOrder(
  slug: string,
  sessionKey: string,
  input: PlaceOrderInput,
  customerId?: string | null,
) {
  const store = await resolveActiveStoreForShop(slug);
  const validKey = validateSessionKey(sessionKey);
  const tenantId = String(store._id);
  const tenantObjectId = new Types.ObjectId(tenantId);

  const paymentMethod = input.paymentMethod ?? 'cod';
  if (paymentMethod === 'cod' && store.settings?.codEnabled === false) {
    throw new AppError('Cash on Delivery is disabled for this store', 400, 'COD_DISABLED');
  }
  const paysOnline = paymentMethod === 'online' || paymentMethod === 'upi';
  if (paysOnline && store.settings?.onlinePaymentsEnabled === false) {
    throw new AppError(
      'Online payments are disabled for this store',
      400,
      'ONLINE_PAYMENTS_DISABLED',
    );
  }

  // Throws before any stock is reserved if the server has no payment gateway.
  if (paysOnline) getRazorpayConfig();

  const idempotencyKey = input.idempotencyKey?.trim() || null;
  if (idempotencyKey && idempotencyKey.length > 128) {
    throw new AppError('Idempotency key is too long', 400, 'INVALID_IDEMPOTENCY_KEY');
  }
  const findExisting = async () => {
    const existing = await OrderModel.findOne({
      tenantId: tenantObjectId,
      idempotencyKey,
      sessionKey: validKey,
    }).exec();
    if (existing?.paymentMethod && existing.paymentMethod !== paymentMethod) {
      throw new AppError(
        `This order was already placed as ${existing.orderNumber} with a different payment method`,
        409,
        'IDEMPOTENCY_KEY_REUSED',
      );
    }
    return existing;
  };
  if (idempotencyKey) {
    const existingOrder = await findExisting();
    if (existingOrder) {
      return existingOrder;
    }
  }

  // Checked after the replay lookup, so retrying a placed order never hits a limit.
  await assertPlanLimitForOrderCreation(tenantId, store.ownerId);
  await assertShopperOrderAllowed(tenantObjectId, validKey, input.customer, paysOnline);

  const quote = await getCheckoutQuote(slug, validKey, input.couponCode, {
    shippingState: input.shippingAddress.state,
    shippingMethodId: input.shippingMethodId,
  });
  if (paymentMethod === 'cod' && !quote.pricing.codAllowedForZone) {
    throw new AppError(
      `Cash on Delivery is not available for ${input.shippingAddress.state}`,
      400,
      'COD_NOT_AVAILABLE_FOR_ZONE',
    );
  }
  if (quote.appliedCouponId) {
    await consumeStoreCoupon(tenantId, quote.appliedCouponId);
  }
  const sameAsShipping = input.sameAsShipping !== false;
  const billingAddress = sameAsShipping
    ? input.shippingAddress
    : input.billingAddress ?? input.shippingAddress;

  const orderItems = quote.items.map((item) => ({
    productId: item.productId,
    quantity: item.quantity,
  }));

  const releaseCoupon = async () => {
    if (quote.appliedCouponId) {
      await releaseStoreCoupon(tenantId, quote.appliedCouponId).catch(() => undefined);
    }
  };

  // Atomically deduct stock from ProductModel before recording order
  try {
    await deductStockForOrder(tenantId, orderItems);
  } catch (err) {
    await releaseCoupon();
    throw err;
  }

  const initialStatus = paymentMethod === 'cod' ? 'confirmed' : 'pending';
  const now = new Date();

  let order;
  try {
    order = await OrderModel.create({
      tenantId: tenantObjectId,
      orderNumber: generateOrderNumber(),
      idempotencyKey,
      sessionKey: validKey,
      customerId: customerId && Types.ObjectId.isValid(customerId)
        ? new Types.ObjectId(customerId)
        : null,
      customer: {
        fullName: input.customer.fullName.trim(),
        email: input.customer.email.trim().toLowerCase(),
        phone: input.customer.phone.trim(),
      },
      shippingAddress: input.shippingAddress,
      billingAddress,
      sameAsShipping,
      items: quote.items.map((item) => ({
        productId: new Types.ObjectId(item.productId),
        sku: item.sku,
        name: item.name,
        imageUrl: item.imageUrl,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        lineTotal: item.lineTotal,
      })),
      pricing: quote.pricing,
      couponId: quote.appliedCouponId ? new Types.ObjectId(quote.appliedCouponId) : null,
      paymentMethod,
      paymentStatus: 'pending',
      orderStatus: initialStatus,
      statusHistory: [
        {
          status: initialStatus,
          note: paymentMethod === 'cod' ? 'Order confirmed (Cash on Delivery)' : 'Order placed, awaiting payment',
          actorId: customerId ?? null,
          actorRole: customerId ? 'customer' : 'system',
          changedAt: now,
        },
      ],
      confirmedAt: initialStatus === 'confirmed' ? now : null,
      notes: input.notes?.trim() ?? '',
    });
  } catch (err) {
    await restoreStockForOrder(tenantId, orderItems).catch(() => undefined);
    await releaseCoupon();
    // A concurrent request with the same idempotency key already created the order.
    if (idempotencyKey && (err as { code?: number }).code === 11000) {
      const winner = await findExisting();
      if (winner) return winner;
    }
    throw err;
  }

  await CartModel.deleteOne({ tenantId: tenantObjectId, sessionKey: validKey }).exec();

  if (mongoose.connection.readyState === 1) {
    await CustomerModel.findOneAndUpdate(
      {
        tenantId: tenantObjectId,
        email: input.customer.email.trim().toLowerCase(),
      },
      {
        $set: {
          fullName: input.customer.fullName.trim(),
          phone: input.customer.phone.trim(),
          lastOrderAt: now,
          ...(customerId && Types.ObjectId.isValid(customerId)
            ? { userId: new Types.ObjectId(customerId) }
            : {}),
        },
      },
      { upsert: true, setDefaultsOnInsert: true },
    ).catch(() => undefined);
    await refreshCustomerStats(tenantObjectId, order.customer.email).catch(() => undefined);
  }

  // Online orders are announced by payment verification, not before money arrives.
  if (!paysOnline) void notifyOwnerEvent({
    tenantId,
    ownerId: store.ownerId ? String(store.ownerId) : null,
    kind: 'new_order',
    title: `New order ${order.orderNumber} (₹${quote.pricing.total})`,
    body: `${input.customer.fullName.trim()} placed a ${paymentMethod.toUpperCase()} order totaling ₹${quote.pricing.total}.`,
    link: '/orders',
    sendEmail: true,
    dedupeKey: `new_order:${String(order._id)}`,
  }).catch(() => undefined);

  void notifyCustomerOrderEmail({
    tenantId,
    ownerId: store.ownerId ? String(store.ownerId) : null,
    customerEmail: input.customer.email,
    customerName: input.customer.fullName,
    orderNumber: order.orderNumber,
    statusLabel: initialStatus === 'confirmed' ? 'Confirmed' : 'Pending Payment',
    storeName: store.name,
  }).catch(() => undefined);

  return order;
}
