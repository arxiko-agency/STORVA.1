import mongoose, { Types } from 'mongoose';
import {
  CustomerModel,
  OrderModel,
  PlanId,
  SubscriptionModel,
  SubscriptionStatus,
  TenantModel,
  TenantStatus,
  UserModel,
} from '../models';
import { AppError } from '../utils/AppError';
import { STORVA_PLANS } from '../utils/plans';
import { revokeSubscriptionForRefund } from './subscription.service';

export async function getPlatformAdminOverview() {
  const [stores, subscriptions, usersCount, customersCount, ordersAgg] = await Promise.all([
    TenantModel.find().sort({ createdAt: -1 }).limit(0).lean().exec(),
    SubscriptionModel.find().lean().exec(),
    UserModel.countDocuments(),
    CustomerModel.countDocuments(),
    OrderModel.aggregate<{ totalOrders: number; totalRevenue: number }>([
      {
        $match: {
          orderStatus: { $ne: 'cancelled' },
          $or: [{ paymentMethod: 'cod' }, { paymentStatus: 'paid' }],
        },
      },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalRevenue: { $sum: { $subtract: ['$pricing.total', { $ifNull: ['$refundedAmount', 0] }] } },
        },
      },
    ]).exec(),
  ]);

  const subByOwner = new Map(subscriptions.map((s) => [String(s.ownerId), s]));
  const orderStats = ordersAgg[0] ?? { totalOrders: 0, totalRevenue: 0 };

  const storeRows = stores.map((s) => {
    const sub = s.ownerId ? subByOwner.get(String(s.ownerId)) : undefined;
    return {
      id: String(s._id),
      ownerId: s.ownerId ? String(s.ownerId) : null,
      name: s.name,
      slug: s.slug,
      domain: s.domain,
      ownerEmail: s.ownerEmail,
      status: s.status,
      planId: sub?.planId ?? s.plan ?? 'free',
      subscriptionStatus: sub?.status ?? 'free',
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      createdAt: s.createdAt,
    };
  });

  const subscriptionBreakdown: Record<PlanId, number> = {
    free: 0,
    growth: 0,
    pro: 0,
    enterprise: 0,
  };
  for (const row of storeRows) {
    const pid = (row.planId in subscriptionBreakdown ? row.planId : 'free') as PlanId;
    subscriptionBreakdown[pid] += 1;
  }

  return {
    metrics: {
      totalUsers: usersCount,
      totalStores: storeRows.length,
      activeStores: storeRows.filter((s) => s.status === 'active').length,
      inactiveStores: storeRows.filter((s) => s.status === 'inactive').length,
      trialStores: storeRows.filter((s) => s.status === 'trial').length,
      suspendedStores: storeRows.filter((s) => s.status === 'suspended').length,
      totalCustomers: customersCount,
      activePaidSubscriptions: storeRows.filter(
        (s) =>
          s.planId !== 'free' &&
          (s.subscriptionStatus === 'active' || s.subscriptionStatus === 'trialing'),
      ).length,
      totalOrders: orderStats.totalOrders,
      platformRevenue: Math.round(orderStats.totalRevenue * 100) / 100,
    },
    subscriptionBreakdown,
    plans: STORVA_PLANS,
    stores: storeRows.slice(0, 200),
  };
}

export async function adminSetStoreStatus(
  storeId: string,
  status: TenantStatus,
) {
  if (!Types.ObjectId.isValid(storeId)) {
    throw new AppError('Invalid store identifier', 400, 'INVALID_STORE_ID');
  }
  const updated = await TenantModel.findByIdAndUpdate(
    storeId,
    { $set: { status } },
    { new: true },
  ).exec();

  if (!updated) {
    throw new AppError('Store not found', 404, 'STORE_NOT_FOUND');
  }
  return updated;
}

export async function adminUpdateOwnerSubscription(
  ownerId: string,
  input: {
    planId: PlanId;
    status: SubscriptionStatus;
    currentPeriodEnd?: string | null;
    refunded?: boolean;
  },
) {
  if (!Types.ObjectId.isValid(ownerId)) {
    throw new AppError('Invalid owner identifier', 400, 'INVALID_OWNER_ID');
  }

  if (input.refunded) {
    const existing = await SubscriptionModel.findOne({ ownerId: new Types.ObjectId(ownerId) }).exec();
    if (!existing) throw new AppError('Subscription not found', 404, 'SUBSCRIPTION_NOT_FOUND');
    return revokeSubscriptionForRefund(existing);
  }

  // A plan or status change keeps any paid or trial time that is still left.
  const current =
    mongoose.connection.readyState === 1
      ? await SubscriptionModel.findOne({ ownerId: new Types.ObjectId(ownerId) }).lean().exec()
      : null;
  const keep = (date: Date | null | undefined, days: number) =>
    date && new Date(date).getTime() > Date.now() ? new Date(date) : new Date(Date.now() + days * 86_400_000);
  const periodEnd = input.currentPeriodEnd
    ? new Date(input.currentPeriodEnd)
    : input.status === 'active'
      ? keep(current?.currentPeriodEnd, 30)
      : (current?.currentPeriodEnd ?? null);
  const trial =
    input.status === 'trialing'
      ? { trialEndsAt: input.currentPeriodEnd ? periodEnd : keep(current?.trialEndsAt, 14) }
      : {};

  if (periodEnd && Number.isNaN(periodEnd.getTime())) {
    throw new AppError('Invalid period end date', 400, 'INVALID_DATE');
  }

  const ownerObjectId = new Types.ObjectId(ownerId);
  const sub = await SubscriptionModel.findOneAndUpdate(
    { ownerId: ownerObjectId },
    {
      $set: {
        planId: input.planId,
        status: input.status,
        currentPeriodEnd: periodEnd,
        ...trial,
        cancelAtPeriodEnd: input.status === 'cancelled',
        scheduledPlanId: null,
        scheduledInterval: null,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).exec();

  await TenantModel.updateMany(
    { ownerId: ownerObjectId },
    { $set: { plan: input.planId } },
  ).catch(() => undefined);

  return sub;
}
