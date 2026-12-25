export type PlanId = 'free' | 'growth' | 'pro' | 'enterprise';
export type BillingInterval = 'monthly' | 'yearly';
export type SubscriptionStatus =
  | 'free'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'cancelled'
  | 'expired';

export interface StorvaPlan {
  id: PlanId;
  name: string;
  priceMonthlyInr: number;
  priceYearlyInr: number;
  priceMonthlyPaise: number;
  priceYearlyPaise: number;
  productLimit: number;
  orderLimit: number | null;
  storageMb: number;
  aiCreditsMonthly: number;
  trialDays: number;
  features: string[];
  summary: string;
  recommended?: boolean;
}

export interface SubscriptionRecord {
  id: string;
  ownerId: string;
  planId: PlanId;
  billingInterval: BillingInterval;
  status: SubscriptionStatus;
  trialEndsAt?: string | null;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  pendingPlanId?: PlanId | null;
  pendingInterval?: BillingInterval | null;
  scheduledPlanId?: PlanId | null;
  scheduledInterval?: BillingInterval | null;
  cancelAtPeriodEnd: boolean;
}

export interface SubscriptionOverview {
  subscription: SubscriptionRecord;
  entitlements: {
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
  };
  usage: {
    products: number;
    ordersThisMonth: number;
  };
  plans: StorvaPlan[];
  /** False while the server has no AI key. */
  aiAvailable?: boolean;
}

export interface SubscriptionCheckoutSession {
  subscriptionId: string;
  planId: PlanId;
  planName: string;
  interval: BillingInterval;
  keyId: string;
  gatewayOrderId: string;
  amountPaise: number;
  currency: string;
  mode: 'test' | 'live';
  isSimulatedTest: boolean;
  testPaymentIdHint?: string;
  testSignatureHint?: string;
}
