import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import {
  NotificationDeliveryModel,
  NotificationModel,
  NotificationPreferenceModel,
  UserModel,
} from '../src/models';
import {
  listNotifications,
  markNotificationsRead,
  notifyCustomerOrderEmail,
  notifyOwnerEvent,
} from '../src/services/notification.service';
import { signAccessToken } from '../src/utils/auth';
import { isEmailConfigured } from '../src/utils/email';
import { runWithTenantContext } from '../src/utils/tenantContext';

describe('STORVA Notification System & Channels', () => {
  const tenantId = '507f1f77bcf86cd799439011';
  const ownerId = '507f1f77bcf86cd799439012';

  it('detects email configuration strictly from environment variables', () => {
    const origBrevo = env.BREVO_API_KEY;
    const origResend = env.RESEND_API_KEY;
    const origFrom = env.MAIL_FROM;

    try {
      (env as { BREVO_API_KEY?: string; RESEND_API_KEY?: string; MAIL_FROM?: string }).BREVO_API_KEY = undefined;
      (env as { RESEND_API_KEY?: string }).RESEND_API_KEY = undefined;
      (env as { MAIL_FROM?: string }).MAIL_FROM = undefined;
      assert.equal(isEmailConfigured(), false);

      (env as { BREVO_API_KEY?: string; MAIL_FROM?: string }).BREVO_API_KEY = 'xkeysib_test';
      (env as { MAIL_FROM?: string }).MAIL_FROM = 'STORVA <noreply@storva.online>';
      assert.equal(isEmailConfigured(), true);
    } finally {
      (env as { BREVO_API_KEY?: string; RESEND_API_KEY?: string; MAIL_FROM?: string }).BREVO_API_KEY = origBrevo;
      (env as { RESEND_API_KEY?: string }).RESEND_API_KEY = origResend;
      (env as { MAIL_FROM?: string }).MAIL_FROM = origFrom;
    }
  });

  it('creates in-app owner notification with deduplication and logs skipped email when unconfigured', async () => {
    const origPrefsFind = NotificationPreferenceModel.findOne;
    const origNotifFind = NotificationModel.findOne;
    const origNotifCreate = NotificationModel.create;
    const origUserFind = UserModel.findById;
    const origDeliveryCreate = NotificationDeliveryModel.create;

    const createdNotifications: Array<Record<string, unknown>> = [];
    const createdDeliveries: Array<Record<string, unknown>> = [];

    try {
      (NotificationPreferenceModel as unknown as {
        findOne: () => { lean: () => { exec: () => Promise<unknown> } };
      }).findOne = () => ({
        lean: () => ({ exec: async () => ({ newOrderInApp: true, orderAlerts: true, customerEmailUpdates: true }) }),
      });

      let dedupeHit = false;
      (NotificationModel as unknown as {
        findOne: () => { lean: () => { exec: () => Promise<unknown> } };
      }).findOne = () => ({
        lean: () => ({ exec: async () => (dedupeHit ? { _id: 'n1' } : null) }),
      });

      (NotificationModel as unknown as { create: (doc: Record<string, unknown>) => Promise<unknown> }).create =
        async (doc) => {
          dedupeHit = true;
          createdNotifications.push(doc);
          return doc;
        };

      (UserModel as unknown as {
        findById: () => { select: () => { lean: () => { exec: () => Promise<unknown> } } };
      }).findById = () => ({
        select: () => ({ lean: () => ({ exec: async () => ({ email: 'owner@store.test' }) }) }),
      });

      (NotificationDeliveryModel as unknown as { create: (doc: Record<string, unknown>) => Promise<unknown> }).create =
        async (doc) => {
          createdDeliveries.push(doc);
          return doc;
        };

      await notifyOwnerEvent({
        tenantId,
        ownerId,
        kind: 'new_order',
        title: 'New Order #STR-101',
        body: 'Order placed for ₹499',
        dedupeKey: 'new_order:101',
        sendEmail: true,
        forceRun: true,
      });

      assert.equal(createdNotifications.length, 1);
      assert.equal(createdDeliveries.length, 1);
      assert.equal(createdDeliveries[0]?.['status'], 'skipped');

      // Duplicate dedupeKey within 24h should not create a second notification
      await notifyOwnerEvent({
        tenantId,
        ownerId,
        kind: 'new_order',
        title: 'New Order #STR-101',
        body: 'Order placed for ₹499',
        dedupeKey: 'new_order:101',
        sendEmail: true,
        forceRun: true,
      });
      assert.equal(createdNotifications.length, 1);

      // Customer email notification also records delivery safely
      await notifyCustomerOrderEmail({
        tenantId,
        ownerId,
        customerEmail: 'buyer@test.com',
        customerName: 'Buyer',
        orderNumber: 'STR-101',
        statusLabel: 'Shipped',
        storeName: 'Test Store',
        forceRun: true,
      });
      assert.equal(createdDeliveries.length, 2);
      assert.equal(createdDeliveries[1]?.['recipient'], 'buyer@test.com');
    } finally {
      NotificationPreferenceModel.findOne = origPrefsFind;
      NotificationModel.findOne = origNotifFind;
      NotificationModel.create = origNotifCreate;
      UserModel.findById = origUserFind;
      NotificationDeliveryModel.create = origDeliveryCreate;
    }
  });

  it('lists notifications with unreadCount and marks notifications as read', async () => {
    const origFind = NotificationModel.find;
    const origCount = NotificationModel.countDocuments;
    const origUpdateMany = NotificationModel.updateMany;

    try {
      (NotificationModel as unknown as {
        find: () => { sort: () => { limit: () => { exec: () => Promise<unknown[]> } } };
      }).find = () => ({
        sort: () => ({
          limit: () => ({
            exec: async () => [{ _id: '507f1f77bcf86cd799439055', title: 'Low stock', readAt: null }],
          }),
        }),
      });
      (NotificationModel as unknown as { countDocuments: () => Promise<number> }).countDocuments =
        async () => 1;
      (NotificationModel as unknown as {
        updateMany: () => { exec: () => Promise<{ modifiedCount: number }> };
      }).updateMany = () => ({ exec: async () => ({ modifiedCount: 1 }) });

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        const list = await listNotifications(ownerId);
        assert.equal(list.unreadCount, 1);
        assert.equal(list.items.length, 1);

        const marked = await markNotificationsRead(ownerId, ['507f1f77bcf86cd799439055']);
        assert.equal(marked.updated, 1);
      });
    } finally {
      NotificationModel.find = origFind;
      NotificationModel.countDocuments = origCount;
      NotificationModel.updateMany = origUpdateMany;
    }
  });

  it('protects /api/v1/notifications with authentication and RBAC', async () => {
    const app = createApp();
    const server: http.Server = app.listen(0);
    const origUserFind = UserModel.findById;

    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');

      const unauth = await fetch(`http://127.0.0.1:${address.port}/api/v1/notifications`);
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

      const forbidden = await fetch(`http://127.0.0.1:${address.port}/api/v1/notifications`, {
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      assert.equal(forbidden.status, 403);
    } finally {
      UserModel.findById = origUserFind;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
