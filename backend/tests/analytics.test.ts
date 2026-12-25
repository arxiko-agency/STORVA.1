import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import {
  CustomerModel,
  OrderModel,
  ProductModel,
  SubscriptionModel,
  TenantModel,
  UserModel,
} from '../src/models';
import { getPlatformAdminOverview } from '../src/services/admin.service';
import { buildStoreAnalyticsFromData, getStoreAnalytics } from '../src/services/analytics.service';
import { signAccessToken } from '../src/utils/auth';
import { runWithTenantContext } from '../src/utils/tenantContext';

describe('STORVA Analytics Dashboard & Super Admin Analytics', () => {
  const tenantId = '507f1f77bcf86cd799439011';

  it('computes store sales, revenue overview, best-selling products, and sales trends from real order rows', () => {
    const now = Date.now();
    const orders = [
      {
        _id: 'o1',
        orderNumber: 'STR-1',
        customer: { fullName: 'Asha' },
        items: [{ productId: 'p1', sku: 'SKU1', name: 'Tea', quantity: 2, lineTotal: 500 }],
        pricing: { total: 500 },
        orderStatus: 'delivered',
        paymentStatus: 'paid',
        paymentMethod: 'online',
        createdAt: new Date(now),
      },
      {
        _id: 'o2',
        orderNumber: 'STR-2',
        customer: { fullName: 'Ravi' },
        items: [{ productId: 'p1', sku: 'SKU1', name: 'Tea', quantity: 1, lineTotal: 250 }],
        pricing: { total: 250 },
        orderStatus: 'pending',
        paymentStatus: 'pending',
        paymentMethod: 'cod',
        createdAt: new Date(now - 86_400_000),
      },
      {
        _id: 'o3',
        orderNumber: 'STR-3',
        customer: { fullName: 'Meera' },
        items: [{ productId: 'p2', sku: 'SKU2', name: 'Coffee', quantity: 3, lineTotal: 900 }],
        pricing: { total: 900 },
        orderStatus: 'cancelled',
        paymentStatus: 'failed',
        paymentMethod: 'online',
        createdAt: new Date(now),
      },
    ];
    const products = [
      { _id: 'p1', name: 'Tea', sku: 'SKU1', price: 250, stockQuantity: 10, isAvailable: true },
      { _id: 'p2', name: 'Coffee', sku: 'SKU2', price: 300, stockQuantity: 5, isAvailable: true },
    ];

    const report = buildStoreAnalyticsFromData(7, orders, products, now);
    assert.equal(report.summary.totalOrders, 3);
    assert.equal(report.summary.totalSales, 750);
    assert.equal(report.summary.collectedRevenue, 500);
    assert.equal(report.summary.pendingPayments, 250);
    assert.equal(report.summary.pendingOrders, 1);
    assert.equal(report.summary.completedOrders, 1);
    assert.equal(report.summary.cancelledOrders, 1);
    assert.equal(report.salesTrends.length, 7);
    assert.equal(report.bestSellingProducts[0]?.name, 'Tea');
    assert.equal(report.bestSellingProducts[0]?.unitsSold, 3);
    assert.equal(report.recentOrders.length, 3);
  });

  it('scopes getStoreAnalytics strictly to the active tenant', async () => {
    const origOrderFind = OrderModel.find;
    const origProductFind = ProductModel.find;
    let queriedOrderTenant = '';

    try {
      (OrderModel as unknown as {
        find: (q: Record<string, unknown>) => {
          select: () => { sort: () => { lean: () => { exec: () => Promise<unknown[]> } } };
        };
      }).find = (q) => {
        queriedOrderTenant = String(q['tenantId']);
        return {
          select: () => ({ sort: () => ({ lean: () => ({ exec: async () => [] }) }) }),
        };
      };
      (ProductModel as unknown as {
        find: () => { select: () => { lean: () => { exec: () => Promise<unknown[]> } } };
      }).find = () => ({
        select: () => ({ lean: () => ({ exec: async () => [] }) }),
      });

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        const report = await getStoreAnalytics(30);
        assert.equal(queriedOrderTenant, tenantId);
        assert.equal(report.summary.totalOrders, 0);
      });
    } finally {
      OrderModel.find = origOrderFind;
      ProductModel.find = origProductFind;
    }
  });

  it('computes Super Admin platform analytics including active/inactive stores, customers, and subscription breakdown', async () => {
    const origTenantFind = TenantModel.find;
    const origSubFind = SubscriptionModel.find;
    const origUserCount = UserModel.countDocuments;
    const origCustCount = CustomerModel.countDocuments;
    const origOrderAgg = OrderModel.aggregate;

    try {
      (TenantModel as unknown as {
        find: () => { sort: () => { limit: () => { lean: () => { exec: () => Promise<unknown[]> } } } };
      }).find = () => ({
        sort: () => ({
          limit: () => ({
            lean: () => ({
              exec: async () => [
                { _id: 's1', ownerId: 'u1', name: 'A', slug: 'a', domain: 'a.storva.online', ownerEmail: 'a@t.com', status: 'active', plan: 'pro', createdAt: new Date() },
                { _id: 's2', ownerId: 'u2', name: 'B', slug: 'b', domain: 'b.storva.online', ownerEmail: 'b@t.com', status: 'inactive', plan: 'free', createdAt: new Date() },
              ],
            }),
          }),
        }),
      });
      (SubscriptionModel as unknown as {
        find: () => { lean: () => { exec: () => Promise<unknown[]> } };
      }).find = () => ({
        lean: () => ({
          exec: async () => [{ ownerId: 'u1', planId: 'pro', status: 'active', currentPeriodEnd: null }],
        }),
      });
      (UserModel as unknown as { countDocuments: () => Promise<number> }).countDocuments = async () => 5;
      (CustomerModel as unknown as { countDocuments: () => Promise<number> }).countDocuments = async () => 18;
      (OrderModel as unknown as {
        aggregate: () => { exec: () => Promise<Array<{ totalOrders: number; totalRevenue: number }>> };
      }).aggregate = () => ({
        exec: async () => [{ totalOrders: 42, totalRevenue: 19950 }],
      });

      const overview = await getPlatformAdminOverview();
      assert.equal(overview.metrics.totalStores, 2);
      assert.equal(overview.metrics.activeStores, 1);
      assert.equal(overview.metrics.inactiveStores, 1);
      assert.equal(overview.metrics.totalCustomers, 18);
      assert.equal(overview.metrics.totalOrders, 42);
      assert.equal(overview.metrics.platformRevenue, 19950);
      assert.equal(overview.subscriptionBreakdown.pro, 1);
      assert.equal(overview.subscriptionBreakdown.free, 1);
    } finally {
      TenantModel.find = origTenantFind;
      SubscriptionModel.find = origSubFind;
      UserModel.countDocuments = origUserCount;
      CustomerModel.countDocuments = origCustCount;
      OrderModel.aggregate = origOrderAgg;
    }
  });

  it('protects /api/v1/analytics with authentication and RBAC', async () => {
    const app = createApp();
    const server: http.Server = app.listen(0);
    const origUserFind = UserModel.findById;

    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');

      const unauth = await fetch(`http://127.0.0.1:${address.port}/api/v1/analytics`);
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

      const forbidden = await fetch(`http://127.0.0.1:${address.port}/api/v1/analytics`, {
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      assert.equal(forbidden.status, 403);
    } finally {
      UserModel.findById = origUserFind;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('supports weekly/monthly report grouping, empty data state, and rejects invalid date range', async () => {
    const empty = buildStoreAnalyticsFromData(30, [], []);
    assert.equal(empty.summary.totalOrders, 0);
    assert.equal(empty.summary.totalSales, 0);
    assert.equal(empty.bestSellingProducts.length, 0);
    assert.equal(empty.recentOrders.length, 0);

    const now = Date.parse('2026-06-15T12:00:00Z');
    const orders = [
      {
        _id: 'o1',
        orderNumber: 'STR-1',
        customer: { fullName: 'Asha' },
        items: [{ productId: 'p1', sku: 'SKU1', name: 'Tea', quantity: 1, lineTotal: 400 }],
        pricing: { total: 400 },
        orderStatus: 'delivered',
        paymentStatus: 'paid',
        paymentMethod: 'online',
        createdAt: new Date('2026-06-10T10:00:00Z'),
      },
      {
        _id: 'o2',
        orderNumber: 'STR-2',
        customer: { fullName: 'Ravi' },
        items: [{ productId: 'p1', sku: 'SKU1', name: 'Tea', quantity: 2, lineTotal: 800 }],
        pricing: { total: 800 },
        orderStatus: 'confirmed',
        paymentStatus: 'paid',
        paymentMethod: 'online',
        createdAt: new Date('2026-06-14T10:00:00Z'),
      },
    ];
    const monthly = buildStoreAnalyticsFromData(30, orders, [], now, { granularity: 'monthly' });
    assert.ok(monthly.salesTrends.some((t) => t.key === '2026-06' && t.sales === 1200));

    const weekly = buildStoreAnalyticsFromData(30, orders, [], now, { granularity: 'weekly' });
    assert.ok(weekly.salesTrends.length < 30);

    // Invalid date range rejected with 400
    const app = createApp();
    const server: http.Server = app.listen(0);
    const origUserFind = UserModel.findById;
    const origTenantFindOne = TenantModel.findOne;
    try {
      (UserModel as unknown as { findById: () => Promise<unknown> }).findById = async () => ({
        _id: 'owner-1',
        email: 'owner@storva.test',
        fullName: 'Owner',
        role: 'store_owner',
        status: 'active',
        tenantId,
      });
      (TenantModel as unknown as {
        findOne: () => { lean: () => Promise<unknown> };
      }).findOne = () => ({
        lean: async () => ({
          _id: tenantId,
          slug: 'store-a',
          status: 'active',
          ownerId: 'owner-1',
        }),
      });
      const ownerToken = signAccessToken({
        sub: 'owner-1',
        email: 'owner@storva.test',
        role: 'store_owner',
        tenantId,
      });
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const badDates = await fetch(
        `http://127.0.0.1:${address.port}/api/v1/analytics?from=2026-06-20&to=2026-06-01`,
        { headers: { Authorization: `Bearer ${ownerToken}` } },
      );
      assert.equal(badDates.status, 400);
    } finally {
      UserModel.findById = origUserFind;
      TenantModel.findOne = origTenantFindOne;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
