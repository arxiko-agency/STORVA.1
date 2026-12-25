import { BillingInterval, PlanId } from '../models';

export type PlanFeature = 'basic_ai' | 'image_ai' | 'marketing_ai' | 'recommendations';

export interface StorvaPlanDefinition {
  id: PlanId;
  name: string;
  priceMonthlyInr: number;
  priceYearlyInr: number;
  priceMonthlyPaise: number;
  priceYearlyPaise: number;
  productLimit: number;
  orderLimit: number | null;
  storageMb: number;
  aiCreditsMonthly: number; // 0 = locked, -1 = unlimited
  trialDays: number;
  features: PlanFeature[];
  summary: string;
  recommended?: boolean;
}

export const PAST_DUE_GRACE_DAYS = 7;

/**
 * Canonical STORVA subscription plans migrated from storva.online-main/src/lib/plans.ts.
 */
export const STORVA_PLANS: StorvaPlanDefinition[] = [
  {
    id: 'free',
    name: 'Free',
    priceMonthlyInr: 0,
    priceYearlyInr: 0,
    priceMonthlyPaise: 0,
    priceYearlyPaise: 0,
    productLimit: 25,
    orderLimit: 50,
    storageMb: 100,
    aiCreditsMonthly: 0,
    trialDays: 0,
    features: [],
    summary: 'Basic store creation and storefront for starting out.',
  },
  {
    id: 'growth',
    name: 'Growth',
    priceMonthlyInr: 249,
    priceYearlyInr: 2490,
    priceMonthlyPaise: 24900,
    priceYearlyPaise: 249000,
    productLimit: 100,
    orderLimit: 500,
    storageMb: 1024,
    aiCreditsMonthly: 500,
    trialDays: 14,
    features: ['basic_ai', 'image_ai', 'marketing_ai'],
    summary: 'Built for growing stores with 500 monthly AI Studio credits.',
  },
  {
    id: 'pro',
    name: 'Premium',
    priceMonthlyInr: 899,
    priceYearlyInr: 8990,
    priceMonthlyPaise: 89900,
    priceYearlyPaise: 899000,
    productLimit: 1000,
    orderLimit: 5000,
    storageMb: 10240,
    aiCreditsMonthly: -1,
    trialDays: 14,
    features: ['basic_ai', 'image_ai', 'marketing_ai', 'recommendations'],
    summary: 'Unlimited AI Studio, advanced analytics, and full customization.',
    recommended: true,
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    priceMonthlyInr: 2499,
    priceYearlyInr: 24990,
    priceMonthlyPaise: 249900,
    priceYearlyPaise: 2499000,
    productLimit: 10000,
    orderLimit: null,
    storageMb: 51200,
    aiCreditsMonthly: -1,
    trialDays: 0,
    features: ['basic_ai', 'image_ai', 'marketing_ai', 'recommendations'],
    summary: 'Everything in Premium with high-volume scale and 50 GB storage.',
  },
];

export function getPlanDefinition(planId: string | null | undefined): StorvaPlanDefinition {
  const found = STORVA_PLANS.find((p) => p.id === planId);
  return found ?? STORVA_PLANS[0]!;
}

export function effectivePlanFromSubscription(
  sub: {
    planId?: string | null;
    status?: string | null;
    trialEndsAt?: Date | string | null;
    currentPeriodEnd?: Date | string | null;
  } | null | undefined,
  nowMs = Date.now(),
): PlanId {
  if (!sub || !sub.planId || sub.planId === 'free') return 'free';
  const status = (sub.status ?? '').toLowerCase();
  const planId = (STORVA_PLANS.some((p) => p.id === sub.planId) ? sub.planId : 'free') as PlanId;

  if (status === 'trialing') {
    const end = sub.trialEndsAt ? new Date(sub.trialEndsAt).getTime() : 0;
    return end > nowMs ? planId : 'free';
  }
  if (status === 'active') {
    if (!sub.currentPeriodEnd) return planId;
    return new Date(sub.currentPeriodEnd).getTime() > nowMs ? planId : 'free';
  }
  if (status === 'cancelled') {
    const end = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).getTime() : 0;
    return end > nowMs ? planId : 'free';
  }
  if (status === 'past_due') {
    const end = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).getTime() : 0;
    return end + PAST_DUE_GRACE_DAYS * 86_400_000 > nowMs ? planId : 'free';
  }
  return 'free';
}

export function monthlyEquivalentPaise(
  plan: Pick<StorvaPlanDefinition, 'priceMonthlyPaise' | 'priceYearlyPaise'>,
  interval: BillingInterval,
): number {
  return interval === 'yearly' ? plan.priceYearlyPaise / 12 : plan.priceMonthlyPaise;
}

export function isPlanUpgrade(
  from: Pick<StorvaPlanDefinition, 'priceMonthlyPaise' | 'priceYearlyPaise'>,
  fromInterval: BillingInterval,
  to: Pick<StorvaPlanDefinition, 'priceMonthlyPaise' | 'priceYearlyPaise'>,
  toInterval: BillingInterval,
): boolean {
  return monthlyEquivalentPaise(to, toInterval) > monthlyEquivalentPaise(from, fromInterval);
}
