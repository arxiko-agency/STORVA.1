import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { OrderModel, TenantModel, UserModel, WebhookEventModel } from '../src/models';
import { placeCustomerOrder } from '../src/services/checkout.service';
import {
  createPaymentSession,
  processRazorpayWebhook,
  recordPaymentAttemptFailure,
  refundOrder,
  updateOrderPaymentStatus,
  verifyRazorpayOrderPayment,
} from '../src/services/payment.service';
import { signAccessToken } from '../src/utils/auth';
import {
  hmacSha256Hex,
  razorpayModeFor,
  verifyRazorpayOrderSignature,
} from '../src/utils/razorpay';
import { runWithTenantContext } from '../src/utils/tenantContext';

describe('STORVA COD & Online Payment Integration', () => {
  const tenantId = '507f1f77bcf86cd799439011';
  const orderId = '507f1f77bcf86cd799439088';

  it('detects Razorpay test vs live modes and verifies HMAC signatures timing-safely', () => {
    assert.equal(razorpayModeFor('rzp_test_12345'), 'test');
    assert.equal(razorpayModeFor('rzp_live_12345'), 'live');
    assert.equal(razorpayModeFor('invalid_key'), null);

    const sig = hmacSha256Hex('secret_key_123', 'order_123|pay_456');
    assert.equal(verifyRazorpayOrderSignature('order_123', 'pay_456', sig, 'secret_key_123'), true);
    assert.equal(
      verifyRazorpayOrderSignature('order_123', 'pay_456', 'tampered_sig', 'secret_key_123'),
      false,
    );
  });

  it('rejects COD checkout when store has codEnabled=false', async () => {
    const originalTenantFindOne = TenantModel.findOne;
    try {
      (TenantModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: tenantId,
            slug: 'store-a',
            status: 'active',
            settings: { codEnabled: false, onlinePaymentsEnabled: true },
          }),
        });

      await assert.rejects(
        () =>
          placeCustomerOrder('store-a', 'sess_12345678', {
            customer: { fullName: 'Diya', email: 'diya@test.com', phone: '9876543210' },
            shippingAddress: {
              line1: '12 MG Road',
              city: 'Kochi',
              state: 'Kerala',
              postalCode: '682001',
              country: 'India',
            },
            paymentMethod: 'cod',
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 400 && err.code === 'COD_DISABLED',
      );
    } finally {
      TenantModel.findOne = originalTenantFindOne;
    }
  });

  it('creates backend Razorpay order, verifies signature, and rejects tampered signatures', async () => {
    const originalTenantFindOne = TenantModel.findOne;
    const originalOrderFindOne = OrderModel.findOne;

    const fakeOrder = {
      _id: orderId,
      tenantId,
      orderNumber: 'STR-PAY-1',
      orderStatus: 'pending' as const,
      paymentStatus: 'pending' as const,
      paymentMethod: 'online' as const,
      paymentProvider: null as string | null,
      gatewayOrderId: null as string | null,
      gatewayPaymentId: null as string | null,
      paidAt: null as Date | null,
      paymentError: null as string | null,
      confirmedAt: null as Date | null,
      pricing: { total: 500, currency: 'INR' },
      statusHistory: [] as Array<Record<string, unknown>>,
      save: async () => undefined,
    };

    try {
      (TenantModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: tenantId,
            slug: 'store-a',
            status: 'active',
            settings: { codEnabled: true, onlinePaymentsEnabled: true },
          }),
        });
      (OrderModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => fakeOrder });

      const session = await createPaymentSession('store-a', orderId, 'sess_12345678');
      assert.equal(session.amountPaise, 50000);
      assert.equal(session.mode, 'test');
      assert.ok(session.gatewayOrderId.startsWith('order_test_'));
      assert.ok(session.testSignatureHint && session.testPaymentIdHint);

      // Tampered signature must fail with 400 INVALID_PAYMENT_SIGNATURE
      await assert.rejects(
        () =>
          verifyRazorpayOrderPayment('store-a', orderId, 'sess_12345678', {
            razorpayOrderId: session.gatewayOrderId,
            razorpayPaymentId: session.testPaymentIdHint!,
            razorpaySignature: '0'.repeat(64),
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 400 && err.code === 'INVALID_PAYMENT_SIGNATURE',
      );
      assert.equal(fakeOrder.paymentStatus, 'failed');

      // Valid backend-signed payment succeeds and confirms order
      const verified = await verifyRazorpayOrderPayment('store-a', orderId, 'sess_12345678', {
        razorpayOrderId: session.gatewayOrderId,
        razorpayPaymentId: session.testPaymentIdHint!,
        razorpaySignature: session.testSignatureHint!,
      });
      assert.equal(verified.paymentStatus, 'paid');
      assert.equal(verified.orderStatus, 'confirmed');
      assert.equal(verified.gatewayPaymentId, session.testPaymentIdHint);

      // Failure reporting on already-paid order never downgrades it
      const stillPaid = await recordPaymentAttemptFailure('store-a', orderId, 'sess_12345678', {
        reason: 'late error',
      });
      assert.equal(stillPaid.paymentStatus, 'paid');
    } finally {
      TenantModel.findOne = originalTenantFindOne;
      OrderModel.findOne = originalOrderFindOne;
    }
  });

  it('allows Store Owner to mark COD payment paid and rejects customers with 403', async () => {
    const originalOrderFindOne = OrderModel.findOne;
    const fakeOrder = {
      _id: orderId,
      tenantId,
      orderStatus: 'delivered',
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      paidAt: null as Date | null,
      paymentError: null as string | null,
      statusHistory: [] as Array<Record<string, unknown>>,
      save: async () => undefined,
    };

    try {
      (OrderModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => fakeOrder });

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        const updated = await updateOrderPaymentStatus(
          orderId,
          'paid',
          { userId: 'owner-1', role: 'store_owner' },
          'COD collected on delivery',
        );
        assert.equal(updated.paymentStatus, 'paid');
        assert.ok(updated.paidAt instanceof Date);
      });
    } finally {
      OrderModel.findOne = originalOrderFindOne;
    }

    const app = createApp();
    const server: http.Server = app.listen(0);
    const originalUserFindById = UserModel.findById;

    try {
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

      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const res = await fetch(
        `http://127.0.0.1:${address.port}/api/v1/orders/${orderId}/payment-status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${customerToken}`,
          },
          body: JSON.stringify({ paymentStatus: 'paid' }),
        },
      );
      assert.equal(res.status, 403);
    } finally {
      UserModel.findById = originalUserFindById;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('verifies raw-body Razorpay webhook signature and deduplicates event IDs', async () => {
    const originalSecret = env.RAZORPAY_WEBHOOK_SECRET;
    const originalWebhookFindOne = WebhookEventModel.findOne;
    const originalWebhookCreate = WebhookEventModel.create;
    const originalOrderFindOne = OrderModel.findOne;

    const fakeOrder = {
      _id: orderId,
      orderStatus: 'pending',
      paymentStatus: 'pending',
      gatewayOrderId: 'order_rz_1',
      gatewayPaymentId: null as string | null,
      paidAt: null as Date | null,
      confirmedAt: null as Date | null,
      paymentError: null as string | null,
      statusHistory: [] as Array<Record<string, unknown>>,
      save: async () => undefined,
    };

    try {
      (env as { RAZORPAY_WEBHOOK_SECRET: string | undefined }).RAZORPAY_WEBHOOK_SECRET =
        'whsec_test_secret_123';

      const payload = Buffer.from(
        JSON.stringify({
          event: 'payment.captured',
          payload: { payment: { entity: { id: 'pay_rz_1', order_id: 'order_rz_1' } } },
        }),
      );
      const validSig = hmacSha256Hex('whsec_test_secret_123', payload);

      // Invalid signature rejected with 401
      await assert.rejects(
        () => processRazorpayWebhook(payload, 'bad_sig', 'evt_1'),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 401 && err.code === 'INVALID_WEBHOOK_SIGNATURE',
      );

      let seen = false;
      (WebhookEventModel as unknown as { findOne: () => { lean: () => Promise<unknown> } }).findOne =
        () => ({ lean: async () => (seen ? { eventId: 'evt_1' } : null) });
      (WebhookEventModel as unknown as { create: () => Promise<unknown> }).create = async () => {
        seen = true;
        return {};
      };
      (OrderModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => fakeOrder });

      const first = await processRazorpayWebhook(payload, validSig, 'evt_1');
      assert.equal(first.status, 'processed');
      assert.equal(fakeOrder.paymentStatus, 'paid');
      assert.equal(fakeOrder.orderStatus, 'confirmed');

      const second = await processRazorpayWebhook(payload, validSig, 'evt_1');
      assert.equal(second.status, 'duplicate');
    } finally {
      (env as { RAZORPAY_WEBHOOK_SECRET: string | undefined }).RAZORPAY_WEBHOOK_SECRET =
        originalSecret;
      WebhookEventModel.findOne = originalWebhookFindOne;
      WebhookEventModel.create = originalWebhookCreate;
      OrderModel.findOne = originalOrderFindOne;
    }
  });

  it('reconciles refund.processed and payment.failed webhook events', async () => {
    const originalSecret = env.RAZORPAY_WEBHOOK_SECRET;
    const originalWebhookFindOne = WebhookEventModel.findOne;
    const originalWebhookCreate = WebhookEventModel.create;
    const originalOrderFindOne = OrderModel.findOne;

    const paidOrder = {
      _id: orderId,
      tenantId,
      orderStatus: 'delivered',
      paymentStatus: 'paid',
      pricing: { total: 499 },
      gatewayOrderId: 'order_rz_paid',
      gatewayPaymentId: 'pay_rz_paid',
      refund: { status: 'none' },
      refundedAt: null as Date | null,
      statusHistory: [] as Array<Record<string, unknown>>,
      save: async () => undefined,
    };

    const pendingOrder = {
      _id: '507f1f77bcf86cd799439089',
      tenantId,
      orderStatus: 'pending',
      paymentStatus: 'pending',
      pricing: { total: 299 },
      gatewayOrderId: 'order_rz_fail',
      gatewayPaymentId: null as string | null,
      paymentError: null as string | null,
      statusHistory: [] as Array<Record<string, unknown>>,
      save: async () => undefined,
    };

    try {
      (env as { RAZORPAY_WEBHOOK_SECRET: string | undefined }).RAZORPAY_WEBHOOK_SECRET =
        'whsec_test_secret_123';
      (WebhookEventModel as unknown as { findOne: () => { lean: () => Promise<unknown> } }).findOne =
        () => ({ lean: async () => null });
      (WebhookEventModel as unknown as { create: () => Promise<unknown> }).create = async () => ({});

      (OrderModel as unknown as { findOne: (q: Record<string, unknown>) => { exec: () => Promise<unknown> } }).findOne =
        (q) => ({
          exec: async () =>
            q['gatewayPaymentId'] === 'pay_rz_paid'
              ? paidOrder
              : q['gatewayOrderId'] === 'order_rz_fail'
                ? pendingOrder
                : null,
        });

      const refundPayload = Buffer.from(
        JSON.stringify({
          event: 'refund.processed',
          payload: {
            refund: {
              entity: {
                id: 'rfnd_rz_1',
                payment_id: 'pay_rz_paid',
                amount: 49900,
                status: 'processed',
                notes: { reason: 'Customer return' },
              },
            },
          },
        }),
      );
      const refundSig = hmacSha256Hex('whsec_test_secret_123', refundPayload);
      const refundRes = await processRazorpayWebhook(refundPayload, refundSig, 'evt_rf_1');
      assert.equal(refundRes.status, 'processed');
      assert.equal(paidOrder.paymentStatus, 'refunded');
      assert.equal(paidOrder.orderStatus, 'refunded');
      assert.equal((paidOrder.refund as { gatewayRefundId?: string }).gatewayRefundId, 'rfnd_rz_1');

      const failPayload = Buffer.from(
        JSON.stringify({
          event: 'payment.failed',
          payload: {
            payment: {
              entity: {
                id: 'pay_rz_fail',
                order_id: 'order_rz_fail',
                error_description: 'Insufficient funds',
              },
            },
          },
        }),
      );
      const failSig = hmacSha256Hex('whsec_test_secret_123', failPayload);
      const failRes = await processRazorpayWebhook(failPayload, failSig, 'evt_fail_1');
      assert.equal(failRes.status, 'processed');
      assert.equal(pendingOrder.paymentStatus, 'failed');
      assert.equal(pendingOrder.paymentError, 'Insufficient funds');
    } finally {
      (env as { RAZORPAY_WEBHOOK_SECRET: string | undefined }).RAZORPAY_WEBHOOK_SECRET =
        originalSecret;
      WebhookEventModel.findOne = originalWebhookFindOne;
      WebhookEventModel.create = originalWebhookCreate;
      OrderModel.findOne = originalOrderFindOne;
    }
  });

  it('processes refunds, prevents duplicate refunds, and enforces RBAC on /orders/:orderId/refund', async () => {
    const originalOrderFindOne = OrderModel.findOne;
    const paidOnlineOrder = {
      _id: orderId,
      tenantId,
      orderStatus: 'delivered',
      paymentMethod: 'online',
      paymentStatus: 'paid',
      gatewayPaymentId: 'pay_test_123',
      pricing: { total: 599, currency: 'INR' },
      refund: { status: 'none' as string },
      refundedAt: null as Date | null,
      statusHistory: [] as Array<Record<string, unknown>>,
      save: async () => undefined,
    };

    try {
      (OrderModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => paidOnlineOrder });

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        const refunded = await refundOrder(
          orderId,
          { reason: 'Damaged item' },
          { userId: 'owner-1', role: 'store_owner' },
        );
        assert.equal(refunded.paymentStatus, 'refunded');
        assert.equal(refunded.orderStatus, 'refunded');
        assert.equal(refunded.refund?.status, 'processed');
        assert.ok(refunded.refund?.gatewayRefundId?.startsWith('rfnd_test_'));

        // Duplicate refund must be blocked with 409
        await assert.rejects(
          () =>
            refundOrder(
              orderId,
              { reason: 'Retry' },
              { userId: 'owner-1', role: 'store_owner' },
            ),
          (err: { statusCode?: number; code?: string }) =>
            err.statusCode === 409 && err.code === 'REFUND_ALREADY_PROCESSED',
        );
      });
    } finally {
      OrderModel.findOne = originalOrderFindOne;
    }

    const app = createApp();
    const server: http.Server = app.listen(0);
    const originalUserFindById = UserModel.findById;

    try {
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

      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const res = await fetch(
        `http://127.0.0.1:${address.port}/api/v1/orders/${orderId}/refund`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${customerToken}`,
          },
          body: JSON.stringify({ reason: 'Unauthorized attempt' }),
        },
      );
      assert.equal(res.status, 403);
    } finally {
      UserModel.findById = originalUserFindById;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
