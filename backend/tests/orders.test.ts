import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import { OrderModel, ProductModel, TenantModel, UserModel } from '../src/models';
import {
  cancelCustomerStorefrontOrder,
  getStoreOrderById,
  updateStoreOrderStatus,
} from '../src/services/order.service';
import { signAccessToken } from '../src/utils/auth';
import {
  canCustomerCancelOrder,
  canTransitionOrderStatus,
  ORDER_STATUSES,
} from '../src/utils/orderRules';
import { runWithTenantContext } from '../src/utils/tenantContext';

describe('STORVA Order Management & Status Workflow', () => {
  const tenantId = '507f1f77bcf86cd799439011';
  const orderId = '507f1f77bcf86cd799439088';

  it('supports all 7 order statuses and enforces valid status transitions', () => {
    assert.deepEqual(ORDER_STATUSES, [
      'pending',
      'confirmed',
      'processing',
      'shipped',
      'delivered',
      'cancelled',
      'refunded',
    ]);

    assert.equal(canTransitionOrderStatus('pending', 'confirmed'), true);
    assert.equal(canTransitionOrderStatus('confirmed', 'processing'), true);
    assert.equal(canTransitionOrderStatus('processing', 'shipped'), true);
    assert.equal(canTransitionOrderStatus('shipped', 'delivered'), true);
    assert.equal(canTransitionOrderStatus('delivered', 'refunded'), true);

    assert.equal(canTransitionOrderStatus('delivered', 'cancelled'), false);
    assert.equal(canTransitionOrderStatus('refunded', 'confirmed'), false);

    assert.equal(canCustomerCancelOrder('pending'), true);
    assert.equal(canCustomerCancelOrder('confirmed'), true);
    assert.equal(canCustomerCancelOrder('processing'), true);
    assert.equal(canCustomerCancelOrder('shipped'), false);
    assert.equal(canCustomerCancelOrder('delivered'), false);
  });

  it('updates order status, records statusHistory, and restores stock on cancellation', async () => {
    const originalOrderFindOne = OrderModel.findOne;
    const originalProductUpdateOne = ProductModel.updateOne;

    let restoredStockQty = 0;

    const fakeOrder = {
      _id: orderId,
      tenantId,
      orderNumber: 'STR-1001',
      orderStatus: 'confirmed' as const,
      paymentStatus: 'pending' as const,
      items: [{ productId: '507f1f77bcf86cd799439022', quantity: 3 }],
      statusHistory: [] as Array<Record<string, unknown>>,
      tracking: { courier: null, trackingNumber: null, trackingUrl: null },
      save: async () => undefined,
    };

    try {
      (OrderModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => fakeOrder });
      (ProductModel as unknown as { updateOne: (_q: unknown, u: { $inc: { stockQuantity: number } }) => Promise<unknown> }).updateOne =
        async (_q, u) => {
          restoredStockQty += u.$inc.stockQuantity;
          return { modifiedCount: 1 };
        };

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        const processing = await updateStoreOrderStatus(
          orderId,
          'processing',
          { userId: 'owner-1', role: 'store_owner' },
          { note: 'Packing items', courier: 'Delhivery', trackingNumber: 'DLV123' },
        );
        assert.equal(processing.orderStatus, 'processing');
        assert.equal(processing.tracking.courier, 'Delhivery');
        assert.equal(processing.statusHistory.length, 1);

        const cancelled = await updateStoreOrderStatus(
          orderId,
          'cancelled',
          { userId: 'owner-1', role: 'store_owner' },
          { note: 'Out of region' },
        );
        assert.equal(cancelled.orderStatus, 'cancelled');
        assert.equal(restoredStockQty, 3);
        assert.equal(cancelled.statusHistory.length, 2);
      });
    } finally {
      OrderModel.findOne = originalOrderFindOne;
      ProductModel.updateOne = originalProductUpdateOne;
    }
  });

  it('prevents customer from cancelling shipped orders and enforces tenant isolation', async () => {
    const originalTenantFindOne = TenantModel.findOne;
    const originalOrderFindOne = OrderModel.findOne;

    try {
      (TenantModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({ _id: tenantId, slug: 'store-a', status: 'active' }),
        });

      (OrderModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: orderId,
            tenantId,
            orderStatus: 'shipped',
            items: [],
            statusHistory: [],
          }),
        });

      await assert.rejects(
        () => cancelCustomerStorefrontOrder('store-a', orderId, 'sess_12345678', null, 'Changed mind'),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 409 && err.code === 'ORDER_CANNOT_BE_CANCELLED',
      );

      // Cross-tenant lookup returns 404
      (OrderModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => null });

      await runWithTenantContext(
        { tenantId: '507f1f77bcf86cd799439099', tenantSlug: 'store-b' },
        async () => {
          await assert.rejects(
            () => getStoreOrderById(orderId),
            (err: { statusCode?: number; code?: string }) =>
              err.statusCode === 404 && err.code === 'ORDER_NOT_FOUND',
          );
        },
      );
    } finally {
      TenantModel.findOne = originalTenantFindOne;
      OrderModel.findOne = originalOrderFindOne;
    }
  });

  it('protects /api/v1/orders endpoints with authentication and RBAC', async () => {
    const app = createApp();
    const server: http.Server = app.listen(0);
    const originalFindById = UserModel.findById;

    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');

      const unauth = await fetch(`http://127.0.0.1:${address.port}/api/v1/orders`);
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

      const forbidden = await fetch(`http://127.0.0.1:${address.port}/api/v1/orders`, {
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      assert.equal(forbidden.status, 403);
    } finally {
      UserModel.findById = originalFindById;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
