import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import { CartModel, OrderModel, ProductModel, TenantModel } from '../src/models';
import { addItemToCart, removeCartItem, updateCartItemQuantity, validateSessionKey } from '../src/services/cart.service';
import { placeCustomerOrder } from '../src/services/checkout.service';
import { calculateOrderTotals } from '../src/utils/pricing';

describe('STORVA Shopping Cart & Customer Checkout', () => {
  const tenantId = '507f1f77bcf86cd799439011';
  const productId = '507f1f77bcf86cd799439022';

  it('calculates subtotal, shipping, free-shipping threshold, GST tax, and final total on server', () => {
    const withShippingAndGst = calculateOrderTotals({
      subtotal: 1000,
      shippingFee: 100,
      freeShippingAbove: 1500,
      gstRate: 18,
      currency: 'INR',
    });
    assert.equal(withShippingAndGst.subtotal, 1000);
    assert.equal(withShippingAndGst.shippingFee, 100);
    assert.equal(withShippingAndGst.taxAmount, 198);
    assert.equal(withShippingAndGst.total, 1298);

    const freeShipping = calculateOrderTotals({
      subtotal: 2000,
      shippingFee: 100,
      freeShippingAbove: 1500,
      gstRate: 18,
      currency: 'INR',
    });
    assert.equal(freeShipping.shippingFee, 0);
    assert.equal(freeShipping.taxAmount, 360);
    assert.equal(freeShipping.total, 2360);
  });

  it('validates cart session keys and rejects out-of-stock or insufficient-stock additions', async () => {
    assert.throws(() => validateSessionKey(''), { message: /x-cart-session/i });
    assert.throws(() => validateSessionKey('bad key!'), { message: /x-cart-session/i });
    assert.equal(validateSessionKey('sess_12345678'), 'sess_12345678');

    const originalTenantFindOne = TenantModel.findOne;
    const originalProductFindOne = ProductModel.findOne;

    try {
      (TenantModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: tenantId,
            slug: 'store-a',
            status: 'active',
            settings: { currency: 'INR' },
          }),
        });

      // Out-of-stock product
      (ProductModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: productId,
            tenantId,
            isActive: true,
            status: 'active',
            isAvailable: false,
            trackInventory: true,
            stockQuantity: 0,
          }),
        });

      await assert.rejects(
        () => addItemToCart('store-a', 'sess_12345678', productId, 1),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 409 && err.code === 'OUT_OF_STOCK',
      );

      // Cross-tenant / missing product returns 404
      (ProductModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => null });

      await assert.rejects(
        () => addItemToCart('store-a', 'sess_12345678', productId, 1),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 404 && err.code === 'PRODUCT_NOT_FOUND',
      );
    } finally {
      TenantModel.findOne = originalTenantFindOne;
      ProductModel.findOne = originalProductFindOne;
    }
  });

  it('places order using DB product prices, deducts stock, and clears cart', async () => {
    const originalTenantFindOne = TenantModel.findOne;
    const originalCartFindOne = CartModel.findOne;
    const originalCartDeleteOne = CartModel.deleteOne;
    const originalProductFind = ProductModel.find;
    const originalProductFindOneAndUpdate = ProductModel.findOneAndUpdate;
    const originalOrderCreate = OrderModel.create;

    let cartCleared = false;
    let recordedTotal = 0;

    try {
      (TenantModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: tenantId,
            name: 'Store A',
            slug: 'store-a',
            domain: 'store-a.storva.online',
            status: 'active',
            settings: { currency: 'INR', shippingFee: 50, freeShippingAbove: 1000, gstRate: 18 },
          }),
        });

      (CartModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            items: [{ productId, quantity: 2 }],
          }),
        });

      (ProductModel as unknown as { find: () => { exec: () => Promise<unknown[]> } }).find = () => ({
        exec: async () => [
          {
            _id: productId,
            sku: 'SKU-1',
            name: 'Herbal Tea',
            slug: 'herbal-tea',
            price: 400,
            salePrice: 300,
            images: [],
            stockQuantity: 10,
            trackInventory: true,
            isAvailable: true,
            isActive: true,
            status: 'active',
          },
        ],
      });

      (ProductModel as unknown as { findOneAndUpdate: () => Promise<unknown> }).findOneAndUpdate =
        async () => ({
          trackInventory: true,
          stockQuantity: 8,
          isAvailable: true,
        });

      (OrderModel as unknown as { create: (doc: Record<string, unknown>) => Promise<unknown> }).create =
        async (doc) => {
          const pricing = doc['pricing'] as { total: number };
          recordedTotal = pricing.total;
          return { _id: 'ord-1', ...doc };
        };

      (CartModel as unknown as { deleteOne: () => { exec: () => Promise<unknown> } }).deleteOne =
        () => ({
          exec: async () => {
            cartCleared = true;
            return { deletedCount: 1 };
          },
        });

      const order = await placeCustomerOrder('store-a', 'sess_12345678', {
        customer: { fullName: 'Diya Nair', email: 'diya@test.com', phone: '+91 9876543210' },
        shippingAddress: {
          line1: '12 MG Road',
          city: 'Kochi',
          state: 'Kerala',
          postalCode: '682001',
          country: 'India',
        },
        sameAsShipping: true,
        paymentMethod: 'cod',
      });

      // 2 * 300 (salePrice) = 600 subtotal + 50 shipping = 650 + 18% GST (117) = 767
      assert.equal(recordedTotal, 767);
      assert.equal(order.orderStatus, 'confirmed');
      assert.equal(cartCleared, true);
    } finally {
      TenantModel.findOne = originalTenantFindOne;
      CartModel.findOne = originalCartFindOne;
      CartModel.deleteOne = originalCartDeleteOne;
      ProductModel.find = originalProductFind;
      ProductModel.findOneAndUpdate = originalProductFindOneAndUpdate;
      OrderModel.create = originalOrderCreate;
    }
  });

  it('validates checkout payload and rejects invalid customer/address fields with 400', async () => {
    const app = createApp();
    const server: http.Server = app.listen(0);

    try {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const res = await fetch(`http://127.0.0.1:${address.port}/api/v1/storefront/store-a/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-cart-session': 'sess_12345678' },
        body: JSON.stringify({ customer: { fullName: 'A', email: 'not-email', phone: '12' } }),
      });
      assert.equal(res.status, 400);
      const body = (await res.json()) as { success: boolean; error: { code: string } };
      assert.equal(body.success, false);
      assert.equal(body.error.code, 'VALIDATION_ERROR');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('updates and removes cart items and rejects quantities exceeding available stock', async () => {
    const originalTenantFindOne = TenantModel.findOne;
    const originalCartFindOne = CartModel.findOne;
    const originalProductFindOne = ProductModel.findOne;
    const originalProductFind = ProductModel.find;

    const fakeCart = {
      items: [{ productId, quantity: 1 }],
      save: async () => undefined,
    };

    try {
      (TenantModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: tenantId,
            slug: 'store-a',
            status: 'active',
            settings: { currency: 'INR' },
          }),
        });

      (CartModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => fakeCart });

      (ProductModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: productId,
            sku: 'SKU-1',
            name: 'Herbal Tea',
            slug: 'herbal-tea',
            price: 300,
            images: [],
            isActive: true,
            status: 'active',
            isAvailable: true,
            trackInventory: true,
            stockQuantity: 3,
          }),
        });

      (ProductModel as unknown as { find: () => { exec: () => Promise<unknown[]> } }).find =
        () => ({
          exec: async () => [
            {
              _id: productId,
              sku: 'SKU-1',
              name: 'Herbal Tea',
              slug: 'herbal-tea',
              price: 300,
              images: [],
              isActive: true,
              status: 'active',
              isAvailable: true,
              trackInventory: true,
              stockQuantity: 3,
            },
          ],
        });

      // Exceeding stock fails with 409 INSUFFICIENT_STOCK
      await assert.rejects(
        () => updateCartItemQuantity('store-a', 'sess_12345678', productId, 5),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 409 && err.code === 'INSUFFICIENT_STOCK',
      );

      // Valid quantity update succeeds
      const updated = await updateCartItemQuantity('store-a', 'sess_12345678', productId, 3);
      assert.equal(updated.itemCount, 3);
      assert.equal(updated.subtotal, 900);

      // Remove item clears it from cart
      const removed = await removeCartItem('store-a', 'sess_12345678', productId);
      assert.equal(removed.items.length, 0);
      assert.equal(removed.subtotal, 0);
    } finally {
      TenantModel.findOne = originalTenantFindOne;
      CartModel.findOne = originalCartFindOne;
      ProductModel.findOne = originalProductFindOne;
      ProductModel.find = originalProductFind;
    }
  });

  it('prevents duplicate order submission when same idempotencyKey is reused and ignores client pricing', async () => {
    const originalTenantFindOne = TenantModel.findOne;
    const originalOrderFindOne = OrderModel.findOne;
    const originalOrderCreate = OrderModel.create;

    let createCalled = false;

    try {
      (TenantModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: tenantId,
            name: 'Store A',
            slug: 'store-a',
            domain: 'store-a.storva.online',
            status: 'active',
            settings: { currency: 'INR', shippingFee: 50, gstRate: 18 },
          }),
        });

      (OrderModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: 'ord-existing',
            orderNumber: 'STR-EXISTING',
            idempotencyKey: 'idem-key-1',
            orderStatus: 'confirmed',
            pricing: { total: 767 },
          }),
        });

      (OrderModel as unknown as { create: () => Promise<unknown> }).create = async () => {
        createCalled = true;
        return {};
      };

      const order = await placeCustomerOrder('store-a', 'sess_12345678', {
        customer: { fullName: 'Diya Nair', email: 'diya@test.com', phone: '+91 9876543210' },
        shippingAddress: {
          line1: '12 MG Road',
          city: 'Kochi',
          state: 'Kerala',
          postalCode: '682001',
          country: 'India',
        },
        sameAsShipping: true,
        paymentMethod: 'cod',
        idempotencyKey: 'idem-key-1',
        // Attempted price tampering
        ...({ pricing: { total: 1 } } as Record<string, unknown>),
      });

      assert.equal(order.orderNumber, 'STR-EXISTING');
      assert.equal(createCalled, false);
    } finally {
      TenantModel.findOne = originalTenantFindOne;
      OrderModel.findOne = originalOrderFindOne;
      OrderModel.create = originalOrderCreate;
    }
  });
});
