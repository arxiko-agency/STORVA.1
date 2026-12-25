import { env } from '../config/env';
import mongoose, { Types } from 'mongoose';
import {
  BillingInterval,
  ISubscription,
  OrderModel,
  PlanId,
  ProductModel,
  SubscriptionModel,
  TenantModel,
} from '../models';
import { AppError } from '../utils/AppError';
import { logPaymentEvent } from '../utils/paymentLogger';
import {
  effectivePlanFromSubscription,
  getPlanDefinition,
  isPlanUpgrade,
  STORVA_PLANS,
  StorvaPlanDefinition,
} from '../utils/plans';
import {
  createRazorpayGatewayOrder,
  fetchRazorpayGatewayPayment,
  getRazorpayConfig,
  hmacSha256Hex,
  verifyRazorpayOrderSignature,
} from '../utils/razorpay';
import { notifyOwnerEvent } from './notification.service';

export interface SubscriptionEntitlements {
  effectivePlanId: PlanId;
  planName: string;
  productLimit: number;
  orderLimit: number | null;
  storageMb: number;
  aiCreditsMonthly: number;
  aiStudioAllowed: boolean;
  isUnlimitedAi: boolean;
  advancedAnalyticsAllowed: boolean;
  premiumCustomizationAllowed: boolean;
}

export function buildEntitlements(
  sub: Pick<ISubscription, 'planId' | 'status' | 'trialEndsAt' | 'currentPeriodEnd'> | null | undefined,
): SubscriptionEntitlements {
  const effectivePlanId = effectivePlanFromSubscription(sub);
  const def = getPlanDefinition(effectivePlanId);
  const isPaid = effectivePlanId !== 'free';
  const isTopTier = effectivePlanId === 'pro' || effectivePlanId === 'enterprise';

  return {
    effectivePlanId,
    planName: def.name,
    productLimit: def.productLimit,
    orderLimit: def.orderLimit,
    storageMb: def.storageMb,
    aiCreditsMonthly: def.aiCreditsMonthly,
    aiStudioAllowed: isPaid,
    isUnlimitedAi: isTopTier,
    advancedAnalyticsAllowed: isTopTier,
    premiumCustomizationAllowed: isTopTier,
  };
}

const SUMMARIES_WITHOUT_AI: Partial<Record<PlanId, string>> = {
  growth: 'Built for growing stores. AI Studio coming soon.',
  pro: 'Advanced analytics and full customization. AI Studio coming soon.',
};

export function isAiAvailable(): boolean {
  return Boolean(env.GEMINI_API_KEY);
}

/** Plan text must not promise AI credits while the server has no AI key. */
export function getPublicPlans(): StorvaPlanDefinition[] {
  if (isAiAvailable()) return STORVA_PLANS;
  return STORVA_PLANS.map((p) => ({ ...p, summary: SUMMARIES_WITHOUT_AI[p.id] ?? p.summary }));
}

async function getOrCreateSubscriptionDoc(ownerId: string): Promise<ISubscription> {
  if (!Types.ObjectId.isValid(ownerId)) {
    throw new AppError('Invalid owner identifier', 400, 'INVALID_OWNER_ID');
  }
  const ownerObjectId = new Types.ObjectId(ownerId);
  let sub = await SubscriptionModel.findOne({ ownerId: ownerObjectId }).exec();
  if (!sub) {
    sub = await SubscriptionModel.create({
      ownerId: ownerObjectId,
      planId: 'free',
      billingInterval: 'monthly',
      status: 'free',
      cancelAtPeriodEnd: false,
    });
  }
  // Downgrades scheduled before scheduledPlanId existed: pending plan with no checkout order.
  if (sub.pendingPlanId && sub.pendingPlanId !== 'free' && !sub.gatewayOrderId) {
    sub.scheduledPlanId = sub.pendingPlanId;
    sub.scheduledInterval = sub.pendingInterval ?? 'monthly';
    sub.pendingPlanId = null;
    sub.pendingInterval = null;
    await sub.save();
  }
  await expireIfLapsed(sub, ownerId);
  return sub;
}

/** Saves a lapsed plan or trial as expired, so the owner can check out again. */
async function expireIfLapsed(sub: ISubscription, ownerId: string): Promise<void> {
  if (sub.status === 'free' || sub.status === 'expired' || sub.planId === 'free') return;
  if (effectivePlanFromSubscription(sub) !== 'free') return;

  sub.status = 'expired';
  sub.cancelAtPeriodEnd = false;
  // A scheduled downgrade is kept: it is the plan to renew into. An open checkout (it has an order id) stays payable.
  if (!sub.gatewayOrderId) {
    sub.pendingPlanId = null;
    sub.pendingInterval = null;
  }
  await sub.save();
  await syncOwnerTenantsPlan(ownerId, 'free');
}

/** This month's orders for the plan limit: orders cancelled or expired without payment do not count. */
function monthlyOrderFilter(tenantId: Types.ObjectId) {
  const now = new Date();
  return {
    tenantId,
    createdAt: { $gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) },
    $or: [{ cancelledAt: null }, { paidAt: { $ne: null } }],
  };
}

export async function getSubscriptionOverview(ownerId: string, tenantId?: string | null) {
  const sub = await getOrCreateSubscriptionDoc(ownerId);
  const entitlements = buildEntitlements(sub);

  let productCount = 0;
  let ordersThisMonth = 0;

  // Count only a store this user owns. Without x-tenant-id, use their first store.
  const store =
    !tenantId || Types.ObjectId.isValid(tenantId)
      ? await TenantModel.findOne({ ownerId, ...(tenantId ? { _id: tenantId } : {}) })
          .sort({ createdAt: 1 })
          .select('_id')
          .lean()
          .exec()
      : null;

  if (store) {
    const tenantObjectId = store._id;
    [productCount, ordersThisMonth] = await Promise.all([
      ProductModel.countDocuments({ tenantId: tenantObjectId, deletedAt: null }),
      OrderModel.countDocuments(monthlyOrderFilter(tenantObjectId)),
    ]);
  }

  return {
    subscription: sub,
    entitlements,
    usage: {
      products: productCount,
      ordersThisMonth,
    },
    plans: getPublicPlans(),
    aiAvailable: isAiAvailable(),
  };
}

export async function startPlanTrial(
  ownerId: string,
  planId: 'growth' | 'pro',
): Promise<ISubscription> {
  const sub = await getOrCreateSubscriptionDoc(ownerId);
  const effective = effectivePlanFromSubscription(sub);

  if (effective !== 'free') {
    throw new AppError(
      'You already have an active or trialing paid plan',
      409,
      'SUBSCRIPTION_ALREADY_ACTIVE',
    );
  }
  if (sub.trialEndsAt) {
    throw new AppError(
      'A free trial has already been used on this account',
      409,
      'TRIAL_ALREADY_USED',
    );
  }

  const def = getPlanDefinition(planId);
  const days = def.trialDays > 0 ? def.trialDays : 14;
  const now = new Date();
  const ends = new Date(now.getTime() + days * 86_400_000);

  sub.planId = planId;
  sub.billingInterval = 'monthly';
  sub.status = 'trialing';
  sub.trialEndsAt = ends;
  sub.currentPeriodStart = now;
  sub.currentPeriodEnd = ends;
  sub.cancelAtPeriodEnd = false;
  await sub.save();

  await syncOwnerTenantsPlan(ownerId, planId);
  return sub;
}

export async function createSubscriptionCheckout(
  ownerId: string,
  planId: 'growth' | 'pro' | 'enterprise',
  interval: BillingInterval,
) {
  const sub = await getOrCreateSubscriptionDoc(ownerId);
  const def = getPlanDefinition(planId);
  const amountPaise =
    interval === 'yearly' ? def.priceYearlyPaise : def.priceMonthlyPaise;

  if (amountPaise <= 0) {
    throw new AppError('Invalid paid plan amount', 400, 'INVALID_PLAN_AMOUNT');
  }

  // A scheduled lower plan starts at renewal. Paying now would cut the current period short.
  const periodRunning = Boolean(sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() > Date.now());
  if (
    periodRunning &&
    (sub.status === 'active' || sub.status === 'past_due') &&
    sub.scheduledPlanId === planId &&
    sub.scheduledInterval === interval
  ) {
    throw new AppError(
      `Your ${def.name} plan can be paid for once the current period ends on ${sub.currentPeriodEnd!.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}.`,
      409,
      'PLAN_CHANGE_SCHEDULED',
    );
  }

  const { config, order } = await createRazorpayGatewayOrder({
    amountPaise,
    currency: 'INR',
    receipt: `sub_${ownerId.slice(-8)}_${Date.now().toString(36)}`,
    notes: {
      ownerId,
      appPlan: planId,
      interval,
    },
  });

  sub.pendingPlanId = planId;
  sub.pendingInterval = interval;
  sub.gatewayOrderId = order.id;
  sub.lastPaymentError = null;
  await sub.save();

  logPaymentEvent({
    eventType: 'subscription.checkout_created',
    status: 'info',
    amount: Math.round(amountPaise / 100),
    gatewayOrderId: order.id,
    message: `Created subscription checkout for ${planId} (${interval})`,
  });

  const testPaymentId = config.isSimulatedTest
    ? `pay_sub_${planId}_${Date.now().toString(36)}`
    : undefined;

  return {
    subscriptionId: String(sub._id),
    planId,
    planName: def.name,
    interval,
    keyId: config.keyId,
    gatewayOrderId: order.id,
    amountPaise: order.amount,
    currency: order.currency,
    mode: config.mode,
    isSimulatedTest: config.isSimulatedTest,
    testPaymentIdHint: testPaymentId,
    testSignatureHint: testPaymentId
      ? hmacSha256Hex(config.keySecret, `${order.id}|${testPaymentId}`)
      : undefined,
  };
}

export async function verifySubscriptionPayment(
  ownerId: string,
  payload: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  },
): Promise<ISubscription> {
  const sub = await getOrCreateSubscriptionDoc(ownerId);

  // A payment activates a plan once only, even if a later plan change is pending.
  if (sub.gatewayPaymentId === payload.razorpayPaymentId) {
    return sub;
  }

  if (!sub.pendingPlanId) {
    throw new AppError(
      'No pending subscription payment to verify',
      409,
      'SUBSCRIPTION_ALREADY_PROCESSED',
    );
  }

  if (!sub.gatewayOrderId || sub.gatewayOrderId !== payload.razorpayOrderId) {
    throw new AppError(
      'Subscription order reference mismatch',
      400,
      'SUBSCRIPTION_ORDER_MISMATCH',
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
    sub.lastPaymentError = 'Invalid payment signature';
    await sub.save();
    throw new AppError('Invalid subscription payment signature', 400, 'INVALID_PAYMENT_SIGNATURE');
  }

  const targetPlan = (sub.pendingPlanId && sub.pendingPlanId !== 'free'
    ? sub.pendingPlanId
    : 'growth') as PlanId;
  const interval = sub.pendingInterval ?? 'monthly';
  const def = getPlanDefinition(targetPlan);
  const expectedPaise =
    interval === 'yearly' ? def.priceYearlyPaise : def.priceMonthlyPaise;

  if (!config.isSimulatedTest) {
    const rzPayment = await fetchRazorpayGatewayPayment(payload.razorpayPaymentId);
    if (
      rzPayment.order_id !== sub.gatewayOrderId ||
      rzPayment.amount !== expectedPaise ||
      !['captured', 'authorized'].includes(rzPayment.status)
    ) {
      throw new AppError(
        'Gateway subscription payment verification mismatch',
        400,
        'PAYMENT_VERIFICATION_FAILED',
      );
    }
    // Authorized money is not collected yet; the payment.captured webhook activates the plan.
    if (rzPayment.status !== 'captured') {
      throw new AppError(
        'Payment is awaiting capture. Your plan starts as soon as it is captured.',
        409,
        'PAYMENT_NOT_CAPTURED',
      );
    }
  }

  return activateSubscription(sub, ownerId, payload.razorpayPaymentId, payload.razorpayOrderId);
}

/** Grants the paid-for pending plan. Callers must have verified that the money was captured. */
async function activateSubscription(
  sub: ISubscription,
  ownerId: string,
  paymentId: string,
  gatewayOrderId: string,
): Promise<ISubscription> {
  const targetPlan = (sub.pendingPlanId && sub.pendingPlanId !== 'free'
    ? sub.pendingPlanId
    : 'growth') as PlanId;
  const interval = sub.pendingInterval ?? 'monthly';
  const def = getPlanDefinition(targetPlan);
  const expectedPaise =
    interval === 'yearly' ? def.priceYearlyPaise : def.priceMonthlyPaise;

  const now = new Date();
  const periodDays = interval === 'yearly' ? 365 : 30;
  const periodEnd = new Date(now.getTime() + periodDays * 86_400_000);

  sub.planId = targetPlan;
  sub.billingInterval = interval;
  sub.status = 'active';
  sub.currentPeriodStart = now;
  sub.currentPeriodEnd = periodEnd;
  sub.pendingPlanId = null;
  sub.pendingInterval = null;
  sub.gatewayOrderId = null; // the signed order is spent
  sub.scheduledPlanId = null; // a paid plan replaces any earlier schedule
  sub.scheduledInterval = null;
  sub.cancelAtPeriodEnd = false;
  sub.gatewayPaymentId = paymentId;
  sub.lastPaymentAmount = Math.round(expectedPaise / 100);
  sub.lastPaymentError = null;
  await sub.save();

  await syncOwnerTenantsPlan(ownerId, targetPlan);

  if (mongoose.connection.readyState === 1) {
    const ownerTenant = await TenantModel.findOne({ ownerId: new Types.ObjectId(ownerId) })
      .select('_id')
      .lean()
      .exec();
    if (ownerTenant) {
      void notifyOwnerEvent({
        tenantId: String(ownerTenant._id),
        ownerId,
        kind: 'subscription_expiry',
        title: `Subscription activated: ${def.name} (${interval})`,
        body: `Your ${def.name} subscription is active until ${periodEnd.toLocaleDateString('en-IN')}.`,
        link: '/subscriptions',
        sendEmail: true,
      }).catch(() => undefined);
    }
  }

  logPaymentEvent({
    eventType: 'subscription.activated',
    status: 'success',
    amount: sub.lastPaymentAmount,
    gatewayOrderId,
    gatewayPaymentId: paymentId,
    message: `Subscription activated for ${targetPlan} (${interval})`,
  });

  return sub;
}

/**
 * Activates a plan from a signature-verified webhook, so a payment still counts if the
 * merchant's browser closed before calling verify. Returns false if nothing matched.
 */
export async function confirmSubscriptionFromWebhook(
  gatewayOrderId: string,
  paymentId: string,
  amountPaise: number,
): Promise<boolean> {
  if (mongoose.connection.readyState !== 1) return false;
  const sub = await SubscriptionModel.findOne({ gatewayOrderId }).exec();
  if (!sub || !sub.pendingPlanId || sub.gatewayPaymentId === paymentId) return false;
  const def = getPlanDefinition(sub.pendingPlanId);
  const expected = sub.pendingInterval === 'yearly' ? def.priceYearlyPaise : def.priceMonthlyPaise;
  if (amountPaise !== expected) {
    logPaymentEvent({
      eventType: 'webhook.subscription_amount_mismatch',
      status: 'warning',
      gatewayOrderId,
      gatewayPaymentId: paymentId,
      message: `Expected ${expected} paise, got ${amountPaise}`,
    });
    return false;
  }
  await activateSubscription(sub, String(sub.ownerId), paymentId, gatewayOrderId);
  return true;
}

export async function changeSubscriptionPlan(
  ownerId: string,
  targetPlanId: 'growth' | 'pro' | 'enterprise',
  targetInterval: BillingInterval,
) {
  const sub = await getOrCreateSubscriptionDoc(ownerId);
  const effective = effectivePlanFromSubscription(sub);

  if (effective === 'free' || (sub.status !== 'active' && sub.status !== 'past_due')) {
    throw new AppError(
      'No active paid subscription to change. Start a checkout instead.',
      400,
      'NO_ACTIVE_SUBSCRIPTION',
    );
  }

  const fromDef = getPlanDefinition(sub.planId);
  const toDef = getPlanDefinition(targetPlanId);
  const upgrade = isPlanUpgrade(
    fromDef,
    sub.billingInterval,
    toDef,
    targetInterval,
  );

  // Upgrades are granted only by verifySubscriptionPayment, after checkout.
  if (upgrade) {
    return { applied: 'payment_required' as const, subscription: sub };
  }

  // Choosing the current plan again withdraws a scheduled change.
  const keep = sub.planId === targetPlanId && sub.billingInterval === targetInterval;
  sub.scheduledPlanId = keep ? null : targetPlanId;
  sub.scheduledInterval = keep ? null : targetInterval;
  sub.pendingPlanId = null;
  sub.pendingInterval = null;
  sub.gatewayOrderId = null; // no earlier checkout signature can apply this change
  await sub.save();
  return { applied: 'renewal' as const, subscription: sub };
}

export async function cancelOwnerSubscription(ownerId: string): Promise<ISubscription> {
  const sub = await getOrCreateSubscriptionDoc(ownerId);

  if (sub.status === 'trialing') {
    sub.status = 'expired';
    sub.planId = 'free';
    sub.cancelAtPeriodEnd = false;
    await sub.save();
    await syncOwnerTenantsPlan(ownerId, 'free');
    return sub;
  }

  if (sub.status === 'active' || sub.status === 'past_due') {
    sub.status = 'cancelled';
    sub.cancelAtPeriodEnd = true;
    sub.scheduledPlanId = null;
    sub.scheduledInterval = null;
    await sub.save();
    return sub;
  }

  throw new AppError('No active subscription or trial to cancel', 400, 'NOTHING_TO_CANCEL');
}

async function syncOwnerTenantsPlan(ownerId: string, planId: PlanId): Promise<void> {
  if (!Types.ObjectId.isValid(ownerId)) return;
  const mappedTenantPlan =
    planId === 'pro' ? 'pro' : planId === 'enterprise' ? 'enterprise' : planId === 'growth' ? 'growth' : 'free';
  await TenantModel.updateMany(
    { ownerId: new Types.ObjectId(ownerId) },
    { $set: { plan: mappedTenantPlan } },
  ).catch(() => undefined);
}

/**
 * Enforces subscription productLimit for the store owner when creating a new product.
 */
export async function assertPlanLimitForProductCreation(
  tenantId: string,
  options?: { forceCheck?: boolean },
): Promise<void> {
  if (!options?.forceCheck && mongoose.connection.readyState !== 1) return;
  if (!Types.ObjectId.isValid(tenantId)) return;
  const tenant = await TenantModel.findById(tenantId).select('ownerId').lean().exec();
  if (!tenant?.ownerId) return;

  const sub = await SubscriptionModel.findOne({ ownerId: tenant.ownerId }).lean().exec();
  const entitlements = buildEntitlements(sub);

  const activeProducts = await ProductModel.countDocuments({
    tenantId: new Types.ObjectId(tenantId),
    deletedAt: null,
  });

  if (activeProducts >= entitlements.productLimit) {
    throw new AppError(
      `Product limit reached (${entitlements.productLimit}) for your ${entitlements.planName} plan. Upgrade your subscription to add more products.`,
      403,
      'PLAN_PRODUCT_LIMIT_REACHED',
    );
  }
}

/**
 * Enforces subscription monthly orderLimit for the store owner on checkout.
 */
export async function assertPlanLimitForOrderCreation(
  tenantId: string,
  ownerId?: Types.ObjectId | string | null,
  options?: { forceCheck?: boolean },
): Promise<void> {
  if (!options?.forceCheck && mongoose.connection.readyState !== 1) return;
  if (!ownerId || !Types.ObjectId.isValid(String(ownerId))) return;

  const sub = await SubscriptionModel.findOne({
    ownerId: new Types.ObjectId(String(ownerId)),
  })
    .lean()
    .exec();
  const entitlements = buildEntitlements(sub);
  if (entitlements.orderLimit === null) return;

  const monthlyOrders = await OrderModel.countDocuments(
    monthlyOrderFilter(new Types.ObjectId(tenantId)),
  );

  if (monthlyOrders >= entitlements.orderLimit) {
    throw new AppError(
      `This store has reached its monthly order limit (${entitlements.orderLimit}) on the ${entitlements.planName} plan.`,
      403,
      'PLAN_ORDER_LIMIT_REACHED',
    );
  }
}

/** Money returned means no grace period: paid access ends now. */
export async function revokeSubscriptionForRefund(sub: ISubscription): Promise<ISubscription> {
  const now = new Date();
  sub.planId = 'free';
  sub.status = 'expired';
  sub.currentPeriodEnd = now;
  if (sub.trialEndsAt) sub.trialEndsAt = now; // stays set, so the trial cannot be reused
  sub.cancelAtPeriodEnd = false;
  sub.scheduledPlanId = null;
  sub.scheduledInterval = null;
  sub.pendingPlanId = null;
  sub.pendingInterval = null;
  sub.gatewayOrderId = null;
  await sub.save();
  await syncOwnerTenantsPlan(String(sub.ownerId), 'free');
  return sub;
}
