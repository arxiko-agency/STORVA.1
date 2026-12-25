import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_SIZE_BYTES,
  UPLOAD_ROOT_DIR,
} from '../src/config/upload';
import { CategoryModel, ProductModel, TenantModel, UserModel } from '../src/models';
import { createCategory } from '../src/services/category.service';
import {
  createProduct,
  deductStockForOrder,
  getProductById,
  safeDeleteProduct,
  updateProduct,
  updateProductInventory,
} from '../src/services/product.service';
import { signAccessToken } from '../src/utils/auth';
import { runWithTenantContext } from '../src/utils/tenantContext';

async function requestJson(
  server: http.Server,
  path: string,
  method = 'GET',
  headers: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const res = await fetch(`http://127.0.0.1:${address.port}${path}`, { method, headers });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

describe('STORVA Product, Category & Inventory Management', () => {
  const tenantId = '507f1f77bcf86cd799439011';

  it('rejects salePrice exceeding regular price and duplicate SKUs within a store', async () => {
    const originalFindOne = ProductModel.findOne;

    try {
      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        await assert.rejects(
          () =>
            createProduct({
              name: 'Serum',
              sku: 'SRM-01',
              price: 500,
              salePrice: 600,
            }),
          (err: { code?: string }) => err.code === 'SALE_PRICE_EXCEEDS_REGULAR',
        );

        (ProductModel as unknown as { findOne: () => { lean: () => Promise<unknown> } }).findOne =
          () => ({ lean: async () => ({ skuLower: 'srm-01' }) });

        await assert.rejects(
          () =>
            createProduct({
              name: 'Serum',
              sku: 'SRM-01',
              price: 500,
            }),
          (err: { statusCode?: number; code?: string }) =>
            err.statusCode === 409 && err.code === 'DUPLICATE_SKU',
        );
      });
    } finally {
      ProductModel.findOne = originalFindOne;
    }
  });

  it('blocks assigning categories from another tenant', async () => {
    const originalFindOne = ProductModel.findOne;
    const originalCountDocuments = CategoryModel.countDocuments;

    try {
      (ProductModel as unknown as { findOne: () => { lean: () => Promise<unknown> } }).findOne =
        () => ({ lean: async () => null });
      (CategoryModel as unknown as { countDocuments: () => Promise<number> }).countDocuments =
        async () => 0;

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        await assert.rejects(
          () =>
            createProduct({
              name: 'Cleanser',
              sku: 'CLN-01',
              price: 399,
              categoryIds: ['507f1f77bcf86cd799439099'],
            }),
          (err: { statusCode?: number; code?: string }) =>
            err.statusCode === 403 && err.code === 'CROSS_TENANT_CATEGORY_DENIED',
        );
      });
    } finally {
      ProductModel.findOne = originalFindOne;
      CategoryModel.countDocuments = originalCountDocuments;
    }
  });

  it('updates inventory availability automatically and performs safe soft-delete', async () => {
    const originalFindOne = ProductModel.findOne;
    const fakeProduct = {
      _id: '507f1f77bcf86cd799439022',
      tenantId,
      name: 'Lip Balm',
      stockQuantity: 10,
      lowStockThreshold: 2,
      trackInventory: true,
      isAvailable: true,
      isActive: true,
      status: 'active',
      deletedAt: null as Date | null,
      save: async () => undefined,
    };

    try {
      (ProductModel as unknown as { findOne: () => Promise<unknown> }).findOne = async () =>
        fakeProduct;

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        const outOfStock = await updateProductInventory('507f1f77bcf86cd799439022', {
          stockQuantity: 0,
        });
        assert.equal(outOfStock.stockQuantity, 0);
        assert.equal(outOfStock.isAvailable, false);

        const deleted = await safeDeleteProduct('507f1f77bcf86cd799439022');
        assert.equal(deleted.deletedId, '507f1f77bcf86cd799439022');
        assert.ok(fakeProduct.deletedAt instanceof Date);
        assert.equal(fakeProduct.isActive, false);
        assert.equal(fakeProduct.status, 'archived');
      });
    } finally {
      ProductModel.findOne = originalFindOne;
    }
  });

  it('prevents duplicate category names within the same store', async () => {
    const originalFindOne = CategoryModel.findOne;
    try {
      (CategoryModel as unknown as { findOne: () => { lean: () => Promise<unknown> } }).findOne =
        () => ({ lean: async () => ({ nameLower: 'skincare' }) });

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        await assert.rejects(
          () => createCategory({ name: 'Skincare' }),
          (err: { statusCode?: number; code?: string }) =>
            err.statusCode === 409 && err.code === 'CATEGORY_EXISTS',
        );
      });
    } finally {
      CategoryModel.findOne = originalFindOne;
    }
  });

  it('protects /api/v1/products and /api/v1/categories with auth and RBAC', async () => {
    const app = createApp();
    const server = app.listen(0);
    const originalFindById = UserModel.findById;

    try {
      const unauthProd = await requestJson(server, '/api/v1/products');
      assert.equal(unauthProd.status, 401);

      const unauthCat = await requestJson(server, '/api/v1/categories');
      assert.equal(unauthCat.status, 401);

      (UserModel as unknown as { findById: (id: string) => Promise<unknown> }).findById = async () => ({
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

      const forbiddenProd = await requestJson(server, '/api/v1/products', 'GET', {
        Authorization: `Bearer ${customerToken}`,
      });
      assert.equal(forbiddenProd.status, 403);

      const unauthUpload = await requestJson(server, '/api/v1/uploads/product-images', 'POST');
      assert.equal(unauthUpload.status, 401);
    } finally {
      UserModel.findById = originalFindById;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('deducts stock atomically on order confirmation and rejects insufficient stock', async () => {
    const originalFindOneAndUpdate = ProductModel.findOneAndUpdate;
    const originalUpdateOne = ProductModel.updateOne;

    try {
      let savedZero = false;
      (ProductModel as unknown as { findOneAndUpdate: () => Promise<unknown> }).findOneAndUpdate =
        async () => ({
          trackInventory: true,
          stockQuantity: 0,
          isAvailable: true,
          save: async () => {
            savedZero = true;
          },
        });

      await deductStockForOrder(tenantId, [{ productId: '507f1f77bcf86cd799439022', quantity: 2 }]);
      assert.equal(savedZero, true);

      // Insufficient stock throws 409 INSUFFICIENT_STOCK
      (ProductModel as unknown as { findOneAndUpdate: () => Promise<unknown> }).findOneAndUpdate =
        async () => null;
      (ProductModel as unknown as { updateOne: () => Promise<unknown> }).updateOne = async () => ({
        modifiedCount: 1,
      });

      await assert.rejects(
        () =>
          deductStockForOrder(tenantId, [
            { productId: '507f1f77bcf86cd799439022', quantity: 99 },
          ]),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 409 && err.code === 'INSUFFICIENT_STOCK',
      );
    } finally {
      ProductModel.findOneAndUpdate = originalFindOneAndUpdate;
      ProductModel.updateOne = originalUpdateOne;
    }
  });

  it('enforces safe image MIME allowlist and 5 MB max size', () => {
    assert.equal(MAX_IMAGE_SIZE_BYTES, 5 * 1024 * 1024);
    assert.equal(ALLOWED_IMAGE_MIME_TYPES['image/jpeg'], '.jpg');
    assert.equal(ALLOWED_IMAGE_MIME_TYPES['image/png'], '.png');
    assert.equal(ALLOWED_IMAGE_MIME_TYPES['image/webp'], '.webp');
    assert.equal(ALLOWED_IMAGE_MIME_TYPES['image/svg+xml'], undefined);
  });

  it('creates and updates a product with categories and isolates products across tenants', async () => {
    const originalFindOne = ProductModel.findOne;
    const originalCreate = ProductModel.create;
    const originalCount = CategoryModel.countDocuments;

    const fakeProduct = {
      _id: '507f1f77bcf86cd799439033',
      tenantId,
      name: 'Glow Serum',
      sku: 'GLW-01',
      price: 799,
      salePrice: 699,
      categoryIds: ['507f1f77bcf86cd799439044'],
      save: async () => undefined,
    };

    try {
      (ProductModel as unknown as { findOne: (q: Record<string, unknown>) => unknown }).findOne = (
        q,
      ) => {
        if ('skuLower' in q) return { lean: async () => null };
        if (String(q['tenantId']) === tenantId) return Promise.resolve(fakeProduct);
        return Promise.resolve(null);
      };
      (CategoryModel as unknown as { countDocuments: () => Promise<number> }).countDocuments =
        async () => 1;
      (ProductModel as unknown as { create: (doc: Record<string, unknown>) => Promise<unknown> }).create =
        async (doc) => ({ _id: '507f1f77bcf86cd799439033', ...doc });

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        const created = await createProduct({
          name: 'Glow Serum',
          sku: 'GLW-01',
          price: 799,
          salePrice: 699,
          categoryIds: ['507f1f77bcf86cd799439044'],
        });
        assert.equal(created.sku, 'GLW-01');
        assert.equal(created.categoryIds.length, 1);

        const updated = await updateProduct('507f1f77bcf86cd799439033', {
          name: 'Glow Serum Pro',
          price: 899,
        });
        assert.equal(updated.name, 'Glow Serum Pro');
        assert.equal(updated.price, 899);
      });

      // Different tenant cannot access Store A's product
      await runWithTenantContext(
        { tenantId: '507f1f77bcf86cd799439099', tenantSlug: 'store-b' },
        async () => {
          await assert.rejects(
            () => getProductById('507f1f77bcf86cd799439033'),
            (err: { statusCode?: number; code?: string }) =>
              err.statusCode === 404 && err.code === 'PRODUCT_NOT_FOUND',
          );
        },
      );
    } finally {
      ProductModel.findOne = originalFindOne;
      ProductModel.create = originalCreate;
      CategoryModel.countDocuments = originalCount;
    }
  });

  it('handles multipart image upload (PNG accepted, text/plain rejected)', async () => {
    const app = createApp();
    const server = app.listen(0);
    const originalTenantFindOne = TenantModel.findOne;
    const originalUserFindById = UserModel.findById;

    try {
      (TenantModel as unknown as { findOne: () => Promise<unknown> }).findOne = async () => ({
        _id: tenantId,
        slug: 'store-a',
        ownerId: 'owner-1',
        status: 'active',
      });
      (UserModel as unknown as { findById: () => Promise<unknown> }).findById = async () => ({
        _id: 'owner-1',
        email: 'owner@storva.test',
        fullName: 'Owner',
        role: 'store_owner',
        status: 'active',
        tenantId,
      });

      const token = signAccessToken({
        sub: 'owner-1',
        email: 'owner@storva.test',
        role: 'store_owner',
        tenantId,
      });

      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const url = `http://127.0.0.1:${address.port}/api/v1/uploads/product-images`;

      // Valid PNG upload
      const pngForm = new FormData();
      pngForm.append('images', new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), 'test.png');
      const okRes = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'x-tenant-slug': 'store-a' },
        body: pngForm,
      });
      assert.equal(okRes.status, 201);
      const okJson = (await okRes.json()) as { data: Array<{ url: string }> };
      assert.ok(okJson.data[0]?.url.startsWith(`/uploads/tenants/${tenantId}/`));

      // Invalid MIME upload
      const txtForm = new FormData();
      txtForm.append('images', new Blob(['not an image'], { type: 'text/plain' }), 'bad.txt');
      const badRes = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'x-tenant-slug': 'store-a' },
        body: txtForm,
      });
      assert.equal(badRes.status, 400);
    } finally {
      TenantModel.findOne = originalTenantFindOne;
      UserModel.findById = originalUserFindById;
      fs.rmSync(path.join(UPLOAD_ROOT_DIR, 'tenants', tenantId), { recursive: true, force: true });
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
