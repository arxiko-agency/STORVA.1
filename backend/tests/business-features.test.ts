import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import { CustomerModel, OrderModel, SubscriptionModel, TenantModel, UserModel } from '../src/models';
import { adminUpdateOwnerSubscription } from '../src/services/admin.service';
import { listStoreCustomers } from '../src/services/customer.service';
import { getStoreOrderInvoice } from '../src/services/invoice.service';
import { signAccessToken } from '../src/utils/auth';
import {
  calculateOrderTotals,
  financialYearLabel,
  GST_RATES,
  isValidGstRate,
  rupeesInWords,
} from '../src/utils/pricing';
import { runWithTenantContext } from '../src/utils/tenantContext';

describe('STORVA Shipping, GST, Invoices, Customers & Super Admin', () => {
  const tenantId = '507f1f77bcf86cd799439011';
  const orderId = '507f1f77bcf86cd799439088';

  it('calculates shipping zones, shipping methods, and free-shipping threshold', () => {
    const quote = calculateOrderTotals({
      subtotal: 400,
      shippingFee: 50,
      shippingState: 'Kerala',
      shippingZones: [
        { state: 'Kerala', rate: 30, cod: false, deliver: true },
        { state: 'Ladakh', rate: 150, cod: false, deliver: false },
      ],
    });
    assert.equal(quote.shippingFee, 30);
    assert.equal(quote.deliverable, true);
    assert.equal(quote.codAllowedForZone, false);

    const express = calculateOrderTotals({
      subtotal: 400,
      shippingMethodId: 'express',
      shippingMethods: [
        { id: 'standard', name: 'Standard', rate: 40, enabled: true },
        { id: 'express', name: 'Express', rate: 120, enabled: true },
      ],
    });
    assert.equal(express.shippingFee, 120);
    assert.equal(express.shippingMethod, 'express');

    const blocked = calculateOrderTotals({
      subtotal: 400,
      shippingState: 'Ladakh',
      shippingZones: [{ state: 'Ladakh', rate: 150, cod: false, deliver: false }],
    });
    assert.equal(blocked.deliverable, false);
  });

  it('computes CGST/SGST (intra-state) vs IGST (inter-state), inclusive GST, and validates GST rates', () => {
    assert.deepEqual([...GST_RATES], [0, 0.25, 3, 5, 12, 18, 28]);
    assert.equal(isValidGstRate(18), true);
    assert.equal(isValidGstRate(15), false);

    const intra = calculateOrderTotals({
      subtotal: 1000,
      shippingFee: 0,
      gstEnabled: true,
      gstRate: 18,
      pricesIncludeGst: false,
      businessState: 'Kerala',
      shippingState: 'Kerala',
    });
    assert.equal(intra.cgst, 90);
    assert.equal(intra.sgst, 90);
    assert.equal(intra.igst, 0);
    assert.equal(intra.total, 1180);

    const inter = calculateOrderTotals({
      subtotal: 1000,
      shippingFee: 0,
      gstEnabled: true,
      gstRate: 18,
      pricesIncludeGst: false,
      businessState: 'Kerala',
      shippingState: 'Karnataka',
    });
    assert.equal(inter.cgst, 0);
    assert.equal(inter.sgst, 0);
    assert.equal(inter.igst, 180);

    assert.equal(financialYearLabel(new Date('2026-05-10T10:00:00Z')), '2026-27');
    assert.equal(rupeesInWords(1180), 'Rupees One Thousand One Hundred Eighty Only');
  });

  it('generates GST invoice with seller GSTIN and CGST/SGST breakdown', async () => {
    const originalOrderFindOne = OrderModel.findOne;
    const originalTenantFindById = TenantModel.findById;

    try {
      (OrderModel as unknown as { findOne: () => { lean: () => { exec: () => Promise<unknown> } } }).findOne =
        () => ({
          lean: () => ({
            exec: async () => ({
              _id: orderId,
              tenantId,
              orderNumber: 'STR-101',
              orderStatus: 'confirmed',
              paymentMethod: 'online',
              paymentStatus: 'paid',
              createdAt: new Date('2026-05-10T10:00:00Z'),
              customer: { fullName: 'Asha', email: 'asha@test.com', phone: '9876543210' },
              shippingAddress: {
                line1: '12 MG Road',
                city: 'Kochi',
                state: 'Kerala',
                postalCode: '682001',
                country: 'India',
              },
              items: [{ name: 'Tea', sku: 'TEA-1', quantity: 2, unitPrice: 500, lineTotal: 1000 }],
              pricing: {
                subtotal: 1000,
                discountAmount: 0,
                shippingFee: 0,
                taxRate: 18,
                taxAmount: 180,
                cgst: 90,
                sgst: 90,
                igst: 0,
                total: 1180,
                currency: 'INR',
              },
            }),
          }),
        });
      (TenantModel as unknown as { findById: () => { lean: () => { exec: () => Promise<unknown> } } }).findById =
        () => ({
          lean: () => ({
            exec: async () => ({
              _id: tenantId,
              name: 'Malabar Brews',
              settings: {
                legalBusinessName: 'Malabar Brews Pvt Ltd',
                gstin: '32AABCU9603R1ZM',
                state: 'Kerala',
                invoicePrefix: 'MB',
              },
            }),
          }),
        });

      await runWithTenantContext({ tenantId, tenantSlug: 'malabar-brews' }, async () => {
        const inv = await getStoreOrderInvoice(orderId);
        assert.equal(inv.invoiceNumber, 'MB-2026-27-STR-101');
        assert.equal(inv.seller.gstin, '32AABCU9603R1ZM');
        assert.equal(inv.taxBreakdown.cgst, 90);
        assert.equal(inv.taxBreakdown.sgst, 90);
      });
    } finally {
      OrderModel.findOne = originalOrderFindOne;
      TenantModel.findById = originalTenantFindById;
    }
  });

  it('scopes customer listing to active tenant and restricts /api/v1/admin to super_admin', async () => {
    const originalCustomerFind = CustomerModel.find;
    const originalCustomerCount = CustomerModel.countDocuments;
    let capturedTenantId = '';

    try {
      (CustomerModel as unknown as {
        find: (q: Record<string, unknown>) => {
          sort: () => { skip: () => { limit: () => { exec: () => Promise<unknown[]> } } };
        };
      }).find = (q) => {
        capturedTenantId = String(q['tenantId']);
        return {
          sort: () => ({ skip: () => ({ limit: () => ({ exec: async () => [] }) }) }),
        };
      };
      (CustomerModel as unknown as { countDocuments: () => Promise<number> }).countDocuments =
        async () => 0;

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        const res = await listStoreCustomers({ search: 'asha' });
        assert.equal(capturedTenantId, tenantId);
        assert.equal(res.items.length, 0);
      });
    } finally {
      CustomerModel.find = originalCustomerFind;
      CustomerModel.countDocuments = originalCustomerCount;
    }

    const app = createApp();
    const server: http.Server = app.listen(0);
    const originalUserFindById = UserModel.findById;

    try {
      (UserModel as unknown as { findById: () => Promise<unknown> }).findById = async () => ({
        _id: 'owner-1',
        email: 'owner@storva.test',
        fullName: 'Owner',
        role: 'store_owner',
        status: 'active',
        tenantId: null,
      });
      const ownerToken = signAccessToken({
        sub: 'owner-1',
        email: 'owner@storva.test',
        role: 'store_owner',
        tenantId: null,
      });

      const address = server.address();
      assert.ok(address && typeof address === 'object');

      const unauthCustomers = await fetch(`http://127.0.0.1:${address.port}/api/v1/customers`);
      assert.equal(unauthCustomers.status, 401);

      const unauthAdmin = await fetch(`http://127.0.0.1:${address.port}/api/v1/admin/overview`);
      assert.equal(unauthAdmin.status, 401);

      const res = await fetch(`http://127.0.0.1:${address.port}/api/v1/admin/overview`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(res.status, 403);
    } finally {
      UserModel.findById = originalUserFindById;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('allows Super Admin to update owner subscription plan & status', async () => {
    const originalSubUpdate = SubscriptionModel.findOneAndUpdate;
    const originalTenantUpdateMany = TenantModel.updateMany;

    try {
      (SubscriptionModel as unknown as {
        findOneAndUpdate: () => { exec: () => Promise<unknown> };
      }).findOneAndUpdate = () => ({
        exec: async () => ({
          ownerId: tenantId,
          planId: 'pro',
          status: 'active',
        }),
      });
      (TenantModel as unknown as { updateMany: () => Promise<unknown> }).updateMany = async () => ({});

      const updated = await adminUpdateOwnerSubscription(tenantId, {
        planId: 'pro',
        status: 'active',
      });
      assert.equal(updated.planId, 'pro');
      assert.equal(updated.status, 'active');
    } finally {
      SubscriptionModel.findOneAndUpdate = originalSubUpdate;
      TenantModel.updateMany = originalTenantUpdateMany;
    }
  });
});
