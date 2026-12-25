import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, it } from 'node:test';
import express from 'express';
import mongoose from 'mongoose';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { UPLOAD_ROOT_DIR } from '../src/config/upload';
import { authRateLimiter } from '../src/middleware/rateLimiter';
import {
  OrderModel,
  ProductModel,
  RefreshTokenModel,
  TenantModel,
  UserModel,
  WebhookEventModel,
} from '../src/models';
import { updateAccountProfile } from '../src/services/auth.service';
import { processRazorpayWebhook } from '../src/services/payment.service';
import { hashPassword, signAccessToken, verifyAccessToken } from '../src/utils/auth';
import { hmacSha256Hex, verifyRazorpayOrderSignature } from '../src/utils/razorpay';
import { runWithTenantContext } from '../src/utils/tenantContext';

describe('STORVA Security Audit Suite', () => {
  const tenantA = '507f1f77bcf86cd799439011';
  const tenantB = '507f1f77bcf86cd799439022';

  it('rejects tampered or malformed JWT access tokens', () => {
    const token = signAccessToken({
      sub: 'user-1',
      email: 'owner@storva.test',
      role: 'store_owner',
      tenantId: tenantA,
    });
    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.tampered_sig`;

    assert.throws(
      () => verifyAccessToken(tampered),
      (err: { statusCode?: number; code?: string }) => err.statusCode === 401,
    );
  });

  it('never selects User passwordHash by default and keeps global sanitizeFilter off', () => {
    createApp();
    assert.equal(mongoose.get('sanitizeFilter'), false);
    assert.equal(mongoose.get('strictQuery'), true);
    const pwPath = UserModel.schema.path('passwordHash') as unknown as {
      options?: { select?: boolean };
    };
    assert.equal(pwPath.options?.select, false);
  });

  it('blocks cross-tenant queries and tenantId reassignment via tenantScopedPlugin', async () => {
    await runWithTenantContext({ tenantId: tenantA, tenantSlug: 'store-a' }, async () => {
      await assert.rejects(
        () => ProductModel.find({ tenantId: tenantB }).exec(),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 403 && err.code === 'CROSS_TENANT_ACCESS_DENIED',
      );

      await assert.rejects(
        () =>
          ProductModel.updateOne(
            { _id: '507f1f77bcf86cd799439099' },
            { $set: { tenantId: tenantB } },
          ).exec(),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 403 && err.code === 'CROSS_TENANT_ACCESS_DENIED',
      );
    });
  });

  it('enforces security headers, rejects NoSQL-style x-tenant-id, and prevents RBAC bypass', async () => {
    const app = createApp();
    const server: http.Server = app.listen(0);
    const origUserFind = UserModel.findById;
    const origTenantFind = TenantModel.findOne;

    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const base = `http://127.0.0.1:${address.port}`;

      // Security headers + NoSQL-style x-tenant-id rejected with 400
      const injRes = await fetch(`${base}/api/v1/health`, {
        headers: { 'x-tenant-id': '{"$ne":null}' },
      });
      assert.equal(injRes.status, 400);
      assert.equal(injRes.headers.get('x-frame-options'), 'DENY');
      assert.equal(injRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(injRes.headers.get('x-powered-by'), null);
      assert.ok(injRes.headers.get('cache-control')?.includes('no-store'));

      // Customer cannot access store_owner or super_admin endpoints
      (UserModel as unknown as { findById: () => Promise<unknown> }).findById = async () => ({
        _id: 'cust-1',
        email: 'cust@storva.test',
        fullName: 'Cust',
        role: 'customer',
        status: 'active',
        tenantId: null,
      });
      const custToken = signAccessToken({
        sub: 'cust-1',
        email: 'cust@storva.test',
        role: 'customer',
        tenantId: null,
      });

      const ownerRoute = await fetch(`${base}/api/v1/coupons`, {
        headers: { Authorization: `Bearer ${custToken}` },
      });
      assert.equal(ownerRoute.status, 403);

      const adminRoute = await fetch(`${base}/api/v1/admin/overview`, {
        headers: { Authorization: `Bearer ${custToken}` },
      });
      assert.equal(adminRoute.status, 403);

      // Store owner cannot access another store's tenant context
      (UserModel as unknown as { findById: () => Promise<unknown> }).findById = async () => ({
        _id: 'owner-a',
        email: 'a@storva.test',
        fullName: 'Owner A',
        role: 'store_owner',
        status: 'active',
        tenantId: tenantA,
      });
      (TenantModel as unknown as { findOne: () => Promise<unknown> }).findOne = async () => ({
        _id: tenantB,
        slug: 'store-b',
        ownerId: 'owner-b',
        status: 'active',
      });
      const ownerAToken = signAccessToken({
        sub: 'owner-a',
        email: 'a@storva.test',
        role: 'store_owner',
        tenantId: tenantA,
      });

      const crossTenantRes = await fetch(`${base}/api/v1/orders`, {
        headers: {
          Authorization: `Bearer ${ownerAToken}`,
          'x-tenant-slug': 'store-b',
        },
      });
      assert.equal(crossTenantRes.status, 403);
    } finally {
      UserModel.findById = origUserFind;
      TenantModel.findOne = origTenantFind;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects forged Razorpay signatures and webhook payloads', async () => {
    assert.equal(
      verifyRazorpayOrderSignature('order_1', 'pay_1', 'forged_sig', 'secret_123'),
      false,
    );

    const origSecret = env.RAZORPAY_WEBHOOK_SECRET;
    try {
      (env as { RAZORPAY_WEBHOOK_SECRET?: string }).RAZORPAY_WEBHOOK_SECRET = 'whsec_audit';
      await assert.rejects(
        () =>
          processRazorpayWebhook(
            Buffer.from(JSON.stringify({ event: 'payment.captured' })),
            'forged_webhook_sig',
            'evt_audit_1',
          ),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 401 && err.code === 'INVALID_WEBHOOK_SIGNATURE',
      );
    } finally {
      (env as { RAZORPAY_WEBHOOK_SECRET?: string }).RAZORPAY_WEBHOOK_SECRET = origSecret;
    }
  });

  it('blocks cross-tenant access to products, customers, and settings, and strips NoSQL operators', async () => {
    const app = createApp();
    const server: http.Server = app.listen(0);
    const origUserFind = UserModel.findById;
    const origTenantFind = TenantModel.findOne;

    try {
      (UserModel as unknown as { findById: () => Promise<unknown> }).findById = async () => ({
        _id: 'owner-a',
        email: 'a@storva.test',
        fullName: 'Owner A',
        role: 'store_owner',
        status: 'active',
        tenantId: tenantA,
      });
      (TenantModel as unknown as { findOne: () => Promise<unknown> }).findOne = async () => ({
        _id: tenantB,
        slug: 'store-b',
        ownerId: 'owner-b',
        status: 'active',
      });

      const ownerAToken = signAccessToken({
        sub: 'owner-a',
        email: 'a@storva.test',
        role: 'store_owner',
        tenantId: tenantA,
      });

      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const base = `http://127.0.0.1:${address.port}`;

      for (const path of ['/api/v1/products', '/api/v1/customers', '/api/v1/tenants/current']) {
        const res = await fetch(`${base}${path}`, {
          headers: {
            Authorization: `Bearer ${ownerAToken}`,
            'x-tenant-slug': 'store-b',
          },
        });
        assert.equal(res.status, 403, `Expected 403 cross-tenant block for ${path}`);
      }

      // NoSQL operator injection in Google login body is stripped and rejected cleanly
      const loginRes = await fetch(`${base}/api/v1/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: { $ne: null } }),
      });
      assert.equal(loginRes.status, 400);
    } finally {
      UserModel.findById = origUserFind;
      TenantModel.findOne = origTenantFind;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('strips sensitive auth fields from UserModel JSON serialization', () => {
    const user = new UserModel({
      email: 'dbsec@storva.test',
      fullName: 'DB Security User',
      role: 'store_owner',
      passwordHash: '$2a$12$sensitivehashvalue',
      failedLoginAttempts: 4,
      lockUntil: new Date(Date.now() + 60_000),
    });

    const serialized = user.toJSON() as unknown as Record<string, unknown>;
    assert.equal(serialized['passwordHash'], undefined);
    assert.equal(serialized['failedLoginAttempts'], undefined);
    assert.equal(serialized['lockUntil'], undefined);
    assert.equal(serialized['email'], 'dbsec@storva.test');
  });

  it('rejects spoofed image uploads whose magic bytes do not match declared MIME type', async () => {
    const app = createApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));

    const origUserFind = UserModel.findById;
    const origTenantFind = TenantModel.findOne;
    const tenantUploadDir = path.join(UPLOAD_ROOT_DIR, 'tenants', tenantA);

    try {
      (UserModel as unknown as Record<string, unknown>)['findById'] = async () => ({
        _id: 'owner-a',
        email: 'a@storva.test',
        role: 'store_owner',
        status: 'active',
        tenantId: tenantA,
      });
      (TenantModel as unknown as Record<string, unknown>)['findOne'] = async () => ({
        _id: tenantA,
        slug: 'store-a',
        ownerId: 'owner-a',
        status: 'active',
      });

      const token = signAccessToken({
        sub: 'owner-a',
        email: 'a@storva.test',
        role: 'store_owner',
        tenantId: tenantA,
      });

      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const form = new FormData();
      form.append(
        'images',
        new Blob(['<script>alert(1)</script>'], { type: 'image/png' }),
        'malicious.png',
      );

      const res = await fetch(`http://127.0.0.1:${address.port}/api/v1/uploads/product-images`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-tenant-slug': 'store-a',
        },
        body: form,
      });

      assert.equal(res.status, 400);
      const json = (await res.json()) as { error?: { code?: string } };
      assert.equal(json.error?.code, 'INVALID_IMAGE_CONTENT');

      if (fs.existsSync(tenantUploadDir)) {
        assert.equal(fs.readdirSync(tenantUploadDir).length, 0);
      }
    } finally {
      UserModel.findById = origUserFind;
      TenantModel.findOne = origTenantFind;
      fs.rmSync(tenantUploadDir, { recursive: true, force: true });
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects webhook payment capture when paid amount does not match order total', async () => {
    const origSecret = env.RAZORPAY_WEBHOOK_SECRET;
    const origWebhookFind = WebhookEventModel.findOne;
    const origWebhookCreate = WebhookEventModel.create;
    const origOrderFindOne = OrderModel.findOne;
    let savedCalled = false;

    try {
      (env as Record<string, unknown>)['RAZORPAY_WEBHOOK_SECRET'] = 'whsec_test_amount_check';
      (WebhookEventModel as unknown as Record<string, unknown>)['findOne'] = () => ({
        lean: async () => null,
      });
      (WebhookEventModel as unknown as Record<string, unknown>)['create'] = async () => ({});
      (OrderModel as unknown as Record<string, unknown>)['findOne'] = () => ({
        exec: async () => ({
          _id: '507f1f77bcf86cd799439099',
          tenantId: tenantA,
          pricing: { total: 1000 },
          paymentStatus: 'pending',
          orderStatus: 'pending',
          statusHistory: [],
          save: async () => {
            savedCalled = true;
          },
        }),
      });

      const payload = Buffer.from(
        JSON.stringify({
          event: 'payment.captured',
          payload: {
            payment: {
              entity: {
                id: 'pay_tampered_1',
                order_id: 'order_rz_tampered_1',
                amount: 100, // 1 INR instead of 1000 INR (100000 paise)
              },
            },
          },
        }),
        'utf8',
      );
      const sig = hmacSha256Hex('whsec_test_amount_check', payload);

      const res = await processRazorpayWebhook(payload, sig, 'evt_tampered_amount_1');
      assert.equal(res.status, 'processed');
      assert.equal(savedCalled, false);
    } finally {
      (env as Record<string, unknown>)['RAZORPAY_WEBHOOK_SECRET'] = origSecret;
      WebhookEventModel.findOne = origWebhookFind;
      WebhookEventModel.create = origWebhookCreate;
      OrderModel.findOne = origOrderFindOne;
    }
  });

  it('enforces authRateLimiter and returns 429 AUTH_RATE_LIMIT_EXCEEDED when limit is exceeded', async () => {
    const rateApp = express();
    rateApp.set('trust proxy', 1);
    rateApp.post('/test-auth', authRateLimiter, (_req, res) => {
      res.status(200).json({ ok: true });
    });

    const server = http.createServer(rateApp);
    await new Promise<void>((resolve) => server.listen(0, resolve));

    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const url = `http://127.0.0.1:${address.port}/test-auth`;

      let lastStatus = 200;
      let lastBody: { error?: { code?: string } } = {};
      for (let i = 0; i < 51; i += 1) {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'X-Forwarded-For': '203.0.113.99' },
        });
        lastStatus = res.status;
        if (lastStatus === 429) {
          lastBody = (await res.json()) as { error?: { code?: string } };
          break;
        }
      }

      assert.equal(lastStatus, 429);
      assert.equal(lastBody.error?.code, 'AUTH_RATE_LIMIT_EXCEEDED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
