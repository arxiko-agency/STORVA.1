import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import { TenantModel, UserModel } from '../src/models';
import {
  createStore,
  getAuthorizedStore,
  updateStore,
  updateStoreStatus,
} from '../src/services/tenant.service';
import { signAccessToken } from '../src/utils/auth';
import {
  buildStoreDomain,
  normalizeStoreSlug,
  validateStoreSlug,
} from '../src/utils/storeDomain';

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

describe('STORVA Store Management & Multi-Tenant Isolation', () => {
  it('validates store domain identifiers, blocks reserved slugs, and generates storename.storva.online URLs', () => {
    assert.equal(normalizeStoreSlug(' Botanical Studio! '), 'botanical-studio');
    assert.equal(validateStoreSlug('botanical-studio'), 'botanical-studio');
    assert.deepEqual(buildStoreDomain('botanical-studio'), {
      domain: 'botanical-studio.storva.online',
      storeUrl: 'https://botanical-studio.storva.online',
    });

    assert.throws(() => validateStoreSlug('admin'), { message: /reserved/i });
    assert.throws(() => validateStoreSlug('-bad-slug'), { message: /3-63 characters/i });
    assert.throws(() => validateStoreSlug('ab'), { message: /3-63 characters/i });
  });

  it('creates a store linked to ownerId and blocks duplicate store names/domains', async () => {
    const originalFindOne = TenantModel.findOne;
    const originalCreate = TenantModel.create;
    const originalUserUpdate = UserModel.updateOne;

    try {
      (TenantModel as unknown as { findOne: () => { lean: () => Promise<unknown> } }).findOne =
        () => ({ lean: async () => null });
      (TenantModel as unknown as { create: (doc: Record<string, unknown>) => Promise<unknown> }).create =
        async (doc) => ({
          _id: '507f1f77bcf86cd799439055',
          ...doc,
          toJSON: () => ({ id: '507f1f77bcf86cd799439055', ...doc }),
        });
      (UserModel as unknown as { updateOne: () => Promise<unknown> }).updateOne = async () => ({
        modifiedCount: 1,
      });

      const created = (await createStore({
        ownerId: '507f1f77bcf86cd799439012',
        ownerEmail: 'owner@storva.test',
        name: 'Verdant Ritual',
        slug: 'verdant-ritual',
      })) as Record<string, unknown>;

      assert.equal(created['domain'], 'verdant-ritual.storva.online');
      assert.equal(created['storeUrl'], 'https://verdant-ritual.storva.online');
      assert.equal(created['nameLower'], 'verdant ritual');

      // Duplicate store name/domain check
      (TenantModel as unknown as { findOne: () => { lean: () => Promise<unknown> } }).findOne =
        () => ({ lean: async () => ({ nameLower: 'verdant ritual', slug: 'verdant-ritual' }) });

      await assert.rejects(
        () =>
          createStore({
            ownerId: '507f1f77bcf86cd799439012',
            ownerEmail: 'owner@storva.test',
            name: 'Verdant Ritual',
            slug: 'verdant-ritual',
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 409 && err.code === 'STORE_NAME_EXISTS',
      );
    } finally {
      TenantModel.findOne = originalFindOne;
      TenantModel.create = originalCreate;
      UserModel.updateOne = originalUserUpdate;
    }
  });

  it('updates store details and blocks edits by non-owners', async () => {
    const originalFindById = TenantModel.findById;
    const originalFindOne = TenantModel.findOne;

    const fakeStore = {
      _id: '507f1f77bcf86cd799439011',
      ownerId: '507f1f77bcf86cd799439012',
      name: 'Old Store',
      nameLower: 'old store',
      slug: 'old-store',
      domain: 'old-store.storva.online',
      description: '',
      settings: { timezone: 'Asia/Kolkata', currency: 'INR', showPhone: false, showAddress: false },
      save: async () => undefined,
      toJSON() {
        return {
          id: this._id,
          name: this.name,
          slug: this.slug,
          domain: this.domain,
          description: this.description,
          settings: this.settings,
        };
      },
    };

    try {
      (TenantModel as unknown as { findById: () => Promise<unknown> }).findById = async () =>
        fakeStore;
      (TenantModel as unknown as { findOne: () => { lean: () => Promise<unknown> } }).findOne =
        () => ({ lean: async () => null });

      const updated = (await updateStore(
        '507f1f77bcf86cd799439011',
        { userId: '507f1f77bcf86cd799439012', role: 'store_owner' },
        { name: 'New Store', slug: 'new-store', description: 'Updated desc' },
      )) as Record<string, unknown>;

      assert.equal(updated['name'], 'New Store');
      assert.equal(updated['domain'], 'new-store.storva.online');
      assert.equal(updated['description'], 'Updated desc');

      // Non-owner cannot edit
      await assert.rejects(
        () =>
          updateStore(
            '507f1f77bcf86cd799439011',
            { userId: '507f1f77bcf86cd799439099', role: 'store_owner' },
            { description: 'Hijack' },
          ),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 403 && err.code === 'CROSS_TENANT_ACCESS_DENIED',
      );
    } finally {
      TenantModel.findById = originalFindById;
      TenantModel.findOne = originalFindOne;
    }
  });

  it('enforces store ownership isolation and Super Admin override', async () => {
    const originalFindById = TenantModel.findById;
    const fakeStore = {
      _id: '507f1f77bcf86cd799439011',
      ownerId: '507f1f77bcf86cd799439012',
      name: 'Owner A Store',
      slug: 'owner-a-store',
      status: 'active',
      save: async () => undefined,
      toJSON() {
        return { id: '507f1f77bcf86cd799439011', slug: 'owner-a-store', status: this.status };
      },
    };

    try {
      (TenantModel as unknown as { findById: (id: string) => Promise<unknown> }).findById = async () =>
        fakeStore;

      // Owner A is allowed
      const owned = await getAuthorizedStore('507f1f77bcf86cd799439011', {
        userId: '507f1f77bcf86cd799439012',
        role: 'store_owner',
      });
      assert.equal(owned.slug, 'owner-a-store');

      // Owner B is blocked with 403
      await assert.rejects(
        () =>
          getAuthorizedStore('507f1f77bcf86cd799439011', {
            userId: '507f1f77bcf86cd799439099',
            role: 'store_owner',
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 403 && err.code === 'CROSS_TENANT_ACCESS_DENIED',
      );

      // Owner cannot suspend their store
      await assert.rejects(
        () =>
          updateStoreStatus(
            '507f1f77bcf86cd799439011',
            { userId: '507f1f77bcf86cd799439012', role: 'store_owner' },
            'suspended',
          ),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 403 && err.code === 'FORBIDDEN',
      );

      // Super Admin can suspend any store
      const suspended = await updateStoreStatus(
        '507f1f77bcf86cd799439011',
        { userId: '507f1f77bcf86cd799439000', role: 'super_admin' },
        'suspended',
      );
      assert.equal(suspended.status, 'suspended');
    } finally {
      TenantModel.findById = originalFindById;
    }
  });

  it('protects /api/v1/stores endpoints with authentication and RBAC', async () => {
    const app = createApp();
    const server = app.listen(0);
    const originalFindById = UserModel.findById;

    try {
      const unauth = await requestJson(server, '/api/v1/stores/mine');
      assert.equal(unauth.status, 401);

      // Customer role cannot access store management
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

      const forbiddenMine = await requestJson(server, '/api/v1/stores/mine', 'GET', {
        Authorization: `Bearer ${customerToken}`,
      });
      assert.equal(forbiddenMine.status, 403);

      // Store owner cannot list all platform stores (Super Admin only)
      (UserModel as unknown as { findById: (id: string) => Promise<unknown> }).findById = async () => ({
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

      const forbiddenAll = await requestJson(server, '/api/v1/stores', 'GET', {
        Authorization: `Bearer ${ownerToken}`,
      });
      assert.equal(forbiddenAll.status, 403);
    } finally {
      UserModel.findById = originalFindById;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
