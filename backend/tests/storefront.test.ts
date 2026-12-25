import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import {
  CategoryModel,
  ProductModel,
  StoreThemeModel,
  TenantModel,
} from '../src/models';
import {
  extractSlugFromHost,
  getPublicProductDetail,
  getPublicStorefront,
} from '../src/services/storefront.service';
import { publishStoreTheme, updateStoreTheme } from '../src/services/theme.service';
import { runWithTenantContext } from '../src/utils/tenantContext';
import { THEME_PRESETS } from '../src/utils/themePresets';

async function requestJson(
  server: http.Server,
  path: string,
  method = 'GET',
): Promise<{ status: number; body: Record<string, unknown> }> {
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const res = await fetch(`http://127.0.0.1:${address.port}${path}`, { method });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

describe('STORVA Storefront & Theme Customization', () => {
  const tenantId = '507f1f77bcf86cd799439011';

  it('extracts store slug from storename.storva.online host headers and ignores reserved hosts', () => {
    assert.equal(extractSlugFromHost('botanical-studio.storva.online'), 'botanical-studio');
    assert.equal(extractSlugFromHost('myshop.storva.online:443'), 'myshop');
    assert.equal(extractSlugFromHost('www.storva.online'), null);
    assert.equal(extractSlugFromHost('admin.storva.online'), null);
    assert.equal(extractSlugFromHost('localhost:4200'), null);
  });

  it('provides 5 built-in theme presets and updates/publishes theme per tenant', async () => {
    assert.ok(THEME_PRESETS.length >= 5);

    const originalFindOne = StoreThemeModel.findOne;
    const fakeTheme = {
      tenantId,
      presetId: 'verdant-classic',
      logoUrl: null as string | null,
      banner: { showBanner: true, title: 'Welcome', subtitle: 'Sub', ctaLabel: 'Shop', imageUrl: null },
      colors: { ...THEME_PRESETS[0]!.colors },
      typography: { ...THEME_PRESETS[0]!.typography },
      layout: { ...THEME_PRESETS[0]!.layout, showSearch: true, showCategoryFilter: true },
      announcementBar: { enabled: false, text: '' },
      isPublished: false,
      publishedAt: null as Date | null,
      save: async () => undefined,
    };

    try {
      (StoreThemeModel as unknown as { findOne: () => Promise<unknown> }).findOne = async () =>
        fakeTheme;

      await runWithTenantContext({ tenantId, tenantSlug: 'store-a' }, async () => {
        const updated = await updateStoreTheme({
          presetId: 'obsidian-luxe',
          colors: { primary: '#10b981' },
          layout: { productColumns: 4 },
        });
        assert.equal(updated.presetId, 'obsidian-luxe');
        assert.equal(updated.colors.primary, '#10b981');
        assert.equal(updated.layout.productColumns, 4);

        const published = await publishStoreTheme();
        assert.equal(published.isPublished, true);
        assert.ok(published.publishedAt instanceof Date);
      });
    } finally {
      StoreThemeModel.findOne = originalFindOne;
    }
  });

  it('serves public /api/v1/themes/presets and protects /api/v1/themes/current', async () => {
    const app = createApp();
    const server = app.listen(0);

    try {
      const presetsRes = await requestJson(server, '/api/v1/themes/presets');
      assert.equal(presetsRes.status, 200);
      assert.equal(presetsRes.body['success'], true);
      assert.ok(Array.isArray(presetsRes.body['data']));

      const currentRes = await requestJson(server, '/api/v1/themes/current');
      assert.equal(currentRes.status, 401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('filters public storefront strictly to active/published products and respects privacy toggles', async () => {
    const originalTenantFindOne = TenantModel.findOne;
    const originalThemeFindOne = StoreThemeModel.findOne;
    const originalCategoryFind = CategoryModel.find;
    const originalProductFind = ProductModel.find;
    const originalProductCount = ProductModel.countDocuments;

    let capturedProductFilter: Record<string, unknown> = {};

    try {
      (TenantModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: tenantId,
            name: 'Botanical Studio',
            slug: 'botanical-studio',
            domain: 'botanical-studio.storva.online',
            status: 'active',
            contactEmail: 'hello@botanical.test',
            contactPhone: '+91-9999999999',
            settings: {
              currency: 'INR',
              showPhone: false,
              showAddress: false,
              city: 'Kochi',
            },
          }),
        });

      (StoreThemeModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => null });
      (CategoryModel as unknown as { find: () => { sort: () => { exec: () => Promise<unknown[]> } } }).find =
        () => ({ sort: () => ({ exec: async () => [] }) });

      (
        ProductModel as unknown as {
          find: (f: Record<string, unknown>) => {
            sort: () => { skip: () => { limit: () => { exec: () => Promise<unknown[]> } } };
          };
        }
      ).find = (filter) => {
        capturedProductFilter = filter;
        return { sort: () => ({ skip: () => ({ limit: () => ({ exec: async () => [] }) }) }) };
      };
      (ProductModel as unknown as { countDocuments: () => Promise<number> }).countDocuments =
        async () => 0;

      const sf = await getPublicStorefront('botanical-studio');

      assert.equal(capturedProductFilter['isActive'], true);
      assert.equal(capturedProductFilter['status'], 'active');
      assert.equal(capturedProductFilter['deletedAt'], null);
      assert.equal(String(capturedProductFilter['tenantId']), tenantId);

      // Privacy toggles hide phone & address when false
      assert.equal(sf.store.contactPhone, null);
      assert.equal(sf.store.address, null);

      // Search and categoryId filtering
      await getPublicStorefront('botanical-studio', {
        categoryId: '507f1f77bcf86cd799439044',
        search: 'serum',
      });
      assert.equal(String(capturedProductFilter['categoryIds']), '507f1f77bcf86cd799439044');
      assert.ok(Array.isArray(capturedProductFilter['$or']));
    } finally {
      TenantModel.findOne = originalTenantFindOne;
      StoreThemeModel.findOne = originalThemeFindOne;
      CategoryModel.find = originalCategoryFind;
      ProductModel.find = originalProductFind;
      ProductModel.countDocuments = originalProductCount;
    }
  });

  it('loads public product detail for active store product and rejects missing/cross-tenant products', async () => {
    const originalTenantFindOne = TenantModel.findOne;
    const originalProductFindOne = ProductModel.findOne;
    const originalThemeFindOne = StoreThemeModel.findOne;
    const originalCategoryFind = CategoryModel.find;

    try {
      (TenantModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: tenantId,
            name: 'Botanical Studio',
            slug: 'botanical-studio',
            domain: 'botanical-studio.storva.online',
            status: 'active',
            settings: { currency: 'INR', showPhone: false, showAddress: false },
          }),
        });
      (StoreThemeModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => null });
      (CategoryModel as unknown as { find: () => { exec: () => Promise<unknown[]> } }).find =
        () => ({ exec: async () => [] });

      (ProductModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({
          exec: async () => ({
            _id: '507f1f77bcf86cd799439033',
            tenantId,
            name: 'Glow Serum',
            slug: 'glow-serum',
            price: 799,
            categoryIds: [],
            images: [],
          }),
        });

      const detail = await getPublicProductDetail('botanical-studio', 'glow-serum');
      assert.equal(detail.product.slug, 'glow-serum');
      assert.equal(detail.store.domain, 'botanical-studio.storva.online');

      // Missing or cross-tenant product returns 404
      (ProductModel as unknown as { findOne: () => { exec: () => Promise<unknown> } }).findOne =
        () => ({ exec: async () => null });

      await assert.rejects(
        () => getPublicProductDetail('botanical-studio', 'other-store-item'),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 404 && err.code === 'PRODUCT_NOT_FOUND',
      );
    } finally {
      TenantModel.findOne = originalTenantFindOne;
      ProductModel.findOne = originalProductFindOne;
      StoreThemeModel.findOne = originalThemeFindOne;
      CategoryModel.find = originalCategoryFind;
    }
  });
});
