import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import { CouponModel, UserModel } from '../src/models';
import {
  computeStoreCouponDiscount,
  createStoreCoupon,
  validateStoreCouponForOrder,
} from '../src/services/coupon.service';
import { signAccessToken } from '../src/utils/auth';
import { calculateOrderTotals } from '../src/utils/pricing';
import { runWithTenantContext } from '../src/utils/tenantContext';

describe('STORVA Store Coupon Management', () => {
  const tenantA = '507f1f77bcf86cd799439011';
  const tenantB = '507f1f77bcf86cd799439022';

  it('computes percentage (with max cap) and fixed-amount discounts accurately', () => {
    const pct = computeStoreCouponDiscount({
      subtotal: 1000,
      discountType: 'percent',
      discountValue: 20,
      maxDiscountAmount: 150,
    });
    assert.equal(pct, 150);

    const fixed = computeStoreCouponDiscount({
      subtotal: 300,
      discountType: 'fixed',
      discountValue: 500,
    });
    assert.equal(fixed, 300);

    const totals = calculateOrderTotals({
      subtotal: 1000,
      discountAmount: 150,
      couponCode: 'SAVE150',
      shippingFee: 50,
      gstRate: 18,
    });
    assert.equal(totals.discountAmount, 150);
    assert.equal(totals.taxAmount, 162); // 18% of (850 + 50)
    assert.equal(totals.total, 1062);
  });

  it('rejects duplicate coupon codes within the same store and isolates by tenant', async () => {
    const originalFindOne = CouponModel.findOne;
    const originalCreate = CouponModel.create;

    try {
      (CouponModel as unknown as { findOne: () => { lean: () => Promise<unknown> } }).findOne =
        () => ({ lean: async () => ({ code: 'WELCOME10' }) });

      await runWithTenantContext({ tenantId: tenantA, tenantSlug: 'store-a' }, async () => {
        await assert.rejects(
          () =>
            createStoreCoupon(
              { code: 'welcome10', discountType: 'percent', discountValue: 10 },
              'owner-1',
            ),
          (err: { statusCode?: number; code?: string }) =>
            err.statusCode === 409 && err.code === 'DUPLICATE_COUPON_CODE',
        );
      });

      (CouponModel as unknown as { findOne: () => { lean: () => Promise<unknown> } }).findOne =
        () => ({ lean: async () => null });
      (CouponModel as unknown as { create: (doc: Record<string, unknown>) => Promise<unknown> }).create =
        async (doc) => doc;

      await runWithTenantContext({ tenantId: tenantB, tenantSlug: 'store-b' }, async () => {
        const created = await createStoreCoupon(
          { code: ' welcome10 ', discountType: 'percent', discountValue: 10 },
          'owner-2',
        );
        assert.equal(created.code, 'WELCOME10');
        assert.equal(String(created.tenantId), tenantB);
      });
    } finally {
      CouponModel.findOne = originalFindOne;
      CouponModel.create = originalCreate;
    }
  });

  it('prevents expired, deactivated, usage-exhausted, and below-min-order coupons', async () => {
    const originalFindOne = CouponModel.findOne;

    try {
      const baseCoupon = {
        _id: '507f1f77bcf86cd799439099',
        code: 'FEST20',
        discountType: 'percent' as const,
        discountValue: 20,
        minOrderAmount: 500,
        maxDiscountAmount: 200,
        usageLimit: 5,
        usedCount: 0,
        isActive: true,
        expiresAt: new Date(Date.now() + 86_400_000),
      };

      // Inactive
      (CouponModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => ({ ...baseCoupon, isActive: false }) });
      await assert.rejects(
        () => validateStoreCouponForOrder(tenantA, 'FEST20', 800),
        (err: { code?: string }) => err.code === 'COUPON_INACTIVE',
      );

      // Expired
      (CouponModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({ ...baseCoupon, expiresAt: new Date(Date.now() - 10_000) }),
        });
      await assert.rejects(
        () => validateStoreCouponForOrder(tenantA, 'FEST20', 800),
        (err: { code?: string }) => err.code === 'COUPON_EXPIRED',
      );

      // Usage limit reached
      (CouponModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => ({ ...baseCoupon, usedCount: 5 }) });
      await assert.rejects(
        () => validateStoreCouponForOrder(tenantA, 'FEST20', 800),
        (err: { code?: string }) => err.code === 'COUPON_USAGE_LIMIT_REACHED',
      );

      // Minimum order value not met
      (CouponModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => baseCoupon });
      await assert.rejects(
        () => validateStoreCouponForOrder(tenantA, 'FEST20', 300),
        (err: { code?: string }) => err.code === 'COUPON_MIN_ORDER_NOT_MET',
      );

      // Valid
      const valid = await validateStoreCouponForOrder(tenantA, 'fest20', 800);
      assert.equal(valid.discountAmount, 160);
    } finally {
      CouponModel.findOne = originalFindOne;
    }
  });

  it('protects /api/v1/coupons with authentication and RBAC', async () => {
    const app = createApp();
    const server: http.Server = app.listen(0);
    const originalUserFindById = UserModel.findById;

    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');

      const unauth = await fetch(`http://127.0.0.1:${address.port}/api/v1/coupons`);
      assert.equal(unauth.status, 401);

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

      const forbidden = await fetch(`http://127.0.0.1:${address.port}/api/v1/coupons`, {
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      assert.equal(forbidden.status, 403);
    } finally {
      UserModel.findById = originalUserFindById;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
