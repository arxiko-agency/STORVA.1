import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import { ProductModel, SubscriptionModel, TenantModel, UserModel } from '../src/models';
import {
  assertPlanLimitForProductCreation,
  cancelOwnerSubscription,
  changeSubscriptionPlan,
  createSubscriptionCheckout,
  startPlanTrial,
  verifySubscriptionPayment,
} from '../src/services/subscription.service';
import { signAccessToken } from '../src/utils/auth';
import { effectivePlanFromSubscription, STORVA_PLANS } from '../src/utils/plans';

describe('STORVA Subscription Management & Plan Limits', () => {
  const ownerId = '507f1f77bcf86cd799439011';
  const tenantId = '507f1f77bcf86cd799439012';

  it('defines canonical STORVA plans and resolves effective plan with grace period', () => {
    assert.deepEqual(
      STORVA_PLANS.map((p) => p.id),
      ['free', 'growth', 'pro', 'enterprise'],
    );
    assert.equal(STORVA_PLANS.find((p) => p.id === 'growth')?.priceMonthlyInr, 249);
    assert.equal(STORVA_PLANS.find((p) => p.id === 'pro')?.priceMonthlyInr, 899);

    const future = new Date(Date.now() + 86_400_000 * 5);
    const past2Days = new Date(Date.now() - 86_400_000 * 2);
    const past10Days = new Date(Date.now() - 86_400_000 * 10);

    assert.equal(
      effectivePlanFromSubscription({ planId: 'pro', status: 'active', currentPeriodEnd: future }),
      'pro',
    );
    assert.equal(
      effectivePlanFromSubscription({ planId: 'pro', status: 'cancelled', currentPeriodEnd: future }),
      'pro',
    );
    assert.equal(
      effectivePlanFromSubscription({ planId: 'growth', status: 'past_due', currentPeriodEnd: past2Days }),
      'growth',
    );
    assert.equal(
      effectivePlanFromSubscription({ planId: 'growth', status: 'past_due', currentPeriodEnd: past10Days }),
      'free',
    );
  });

  it('supports trial activation, Razorpay checkout verification, upgrade/downgrade, and cancellation', async () => {
    const originalSubFindOne = SubscriptionModel.findOne;
    const originalTenantUpdateMany = TenantModel.updateMany;

    const fakeSub = {
      _id: '507f1f77bcf86cd799439077',
      ownerId,
      planId: 'free' as string,
      billingInterval: 'monthly' as 'monthly' | 'yearly',
      status: 'free' as string,
      trialEndsAt: null as Date | null,
      currentPeriodStart: null as Date | null,
      currentPeriodEnd: null as Date | null,
      pendingPlanId: null as string | null,
      pendingInterval: null as 'monthly' | 'yearly' | null,
      cancelAtPeriodEnd: false,
      gatewayOrderId: null as string | null,
      gatewayPaymentId: null as string | null,
      lastPaymentAmount: null as number | null,
      lastPaymentError: null as string | null,
      save: async () => undefined,
    };

    try {
      (SubscriptionModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => fakeSub });
      (TenantModel as unknown as { updateMany: () => Promise<unknown> }).updateMany = async () => ({});

      // Start 14-day Growth trial
      const trialing = await startPlanTrial(ownerId, 'growth');
      assert.equal(trialing.status, 'trialing');
      assert.equal(trialing.planId, 'growth');
      assert.ok(trialing.trialEndsAt instanceof Date);

      // Cannot start duplicate trial
      await assert.rejects(
        () => startPlanTrial(ownerId, 'pro'),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 409 && err.code === 'SUBSCRIPTION_ALREADY_ACTIVE',
      );

      // Checkout & verify Premium (pro) yearly
      const checkout = await createSubscriptionCheckout(ownerId, 'pro', 'yearly');
      assert.equal(checkout.amountPaise, 899000);
      assert.ok(checkout.isSimulatedTest && checkout.testSignatureHint && checkout.testPaymentIdHint);

      // Tampered signature rejected
      await assert.rejects(
        () =>
          verifySubscriptionPayment(ownerId, {
            razorpayOrderId: checkout.gatewayOrderId,
            razorpayPaymentId: checkout.testPaymentIdHint!,
            razorpaySignature: 'tampered_sig',
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 400 && err.code === 'INVALID_PAYMENT_SIGNATURE',
      );

      // Valid signature activates subscription
      const active = await verifySubscriptionPayment(ownerId, {
        razorpayOrderId: checkout.gatewayOrderId,
        razorpayPaymentId: checkout.testPaymentIdHint!,
        razorpaySignature: checkout.testSignatureHint!,
      });
      assert.equal(active.status, 'active');
      assert.equal(active.planId, 'pro');
      assert.equal(active.billingInterval, 'yearly');

      // Upgrade requires payment and grants nothing by itself
      const upg = await changeSubscriptionPlan(ownerId, 'enterprise', 'monthly');
      assert.equal(upg.applied, 'payment_required');
      assert.equal(fakeSub.planId, 'pro');

      // Downgrade to Growth schedules for renewal
      const dng = await changeSubscriptionPlan(ownerId, 'growth', 'monthly');
      assert.equal(dng.applied, 'renewal');
      assert.equal((fakeSub as { scheduledPlanId?: string }).scheduledPlanId, 'growth');

      // Cancellation sets cancelAtPeriodEnd=true
      const cancelled = await cancelOwnerSubscription(ownerId);
      assert.equal(cancelled.status, 'cancelled');
      assert.equal(cancelled.cancelAtPeriodEnd, true);
    } finally {
      SubscriptionModel.findOne = originalSubFindOne;
      TenantModel.updateMany = originalTenantUpdateMany;
    }
  });

  it('enforces Free plan product limit (25 products)', async () => {
    const originalTenantFindById = TenantModel.findById;
    const originalSubFindOne = SubscriptionModel.findOne;
    const originalProductCount = ProductModel.countDocuments;

    try {
      (TenantModel as unknown as { findById: () => { select: () => { lean: () => { exec: () => Promise<unknown> } } } }).findById =
        () => ({ select: () => ({ lean: () => ({ exec: async () => ({ ownerId }) }) }) });
      (SubscriptionModel as unknown as { findOne: () => { lean: () => { exec: () => Promise<unknown> } } }).findOne =
        () => ({ lean: () => ({ exec: async () => ({ planId: 'free', status: 'free' }) }) });
      (ProductModel as unknown as { countDocuments: () => Promise<number> }).countDocuments =
        async () => 25;

      await assert.rejects(
        () => assertPlanLimitForProductCreation(tenantId, { forceCheck: true }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 403 && err.code === 'PLAN_PRODUCT_LIMIT_REACHED',
      );
    } finally {
      TenantModel.findById = originalTenantFindById;
      SubscriptionModel.findOne = originalSubFindOne;
      ProductModel.countDocuments = originalProductCount;
    }
  });

  it('serves public /subscriptions/plans and protects /subscriptions/current with RBAC', async () => {
    const app = createApp();
    const server: http.Server = app.listen(0);
    const originalUserFindById = UserModel.findById;

    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');

      const plansRes = await fetch(`http://127.0.0.1:${address.port}/api/v1/subscriptions/plans`);
      assert.equal(plansRes.status, 200);
      const plansJson = (await plansRes.json()) as { data: Array<{ id: string }> };
      assert.equal(plansJson.data.length, 4);

      (UserModel as unknown as { findById: () => Promise<unknown> }).findById = async () => ({
        _id: 'cust-1',
        email: 'cust@storva.test',
        fullName: 'Cust',
        role: 'customer',
        status: 'active',
        tenantId: null,
      });
      const customerToken = signAccessToken({
        sub: 'cust-1',
        email: 'cust@storva.test',
        role: 'customer',
        tenantId: null,
      });

      const forbidden = await fetch(
        `http://127.0.0.1:${address.port}/api/v1/subscriptions/current`,
        { headers: { Authorization: `Bearer ${customerToken}` } },
      );
      assert.equal(forbidden.status, 403);
    } finally {
      UserModel.findById = originalUserFindById;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
