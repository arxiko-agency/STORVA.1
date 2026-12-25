import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app';
import { CategoryModel, ProductModel, StoreThemeModel, TenantModel } from '../src/models';

const ALPHA = 'a'.repeat(24);
const BETA = 'b'.repeat(24);
const tenants = [
  { _id: ALPHA, slug: 'alpha-soaps', status: 'active', name: 'Alpha', settings: {} },
  { _id: BETA, slug: 'beta-crafts', status: 'active', name: 'Beta', settings: {} },
  { _id: 'c'.repeat(24), slug: 'gamma-shop', status: 'suspended', name: 'Gamma', settings: {} },
];

type Filter = Record<string, unknown>;
const findTenant = (filter: Filter) =>
  tenants.find((t) =>
    Object.entries(filter).every(([k, v]) => String(t[k as keyof typeof t]) === String(v)),
  ) ?? null;

/** Stands in for a Mongoose query: chainable, awaitable and `.exec()`-able. */
function query<T>(value: T) {
  const q = {
    sort: () => q,
    skip: () => q,
    limit: () => q,
    exec: async () => value,
    then: (ok: (v: T) => unknown, fail?: (e: unknown) => unknown) =>
      Promise.resolve(value).then(ok, fail),
  };
  return q;
}

describe('STORVA tenant resolution by hostname', () => {
  const stubs: Array<[object, string, unknown]> = [];
  let server: http.Server;

  const stub = (target: object, key: string, value: unknown) => {
    const record = target as Record<string, unknown>;
    stubs.push([target, key, record[key]]);
    record[key] = value;
  };

  // fetch() cannot override the Host header, so use http.get.
  const get = (host: string, path: string, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; body: any }>((resolve, reject) => {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      http
        .get(
          { port: address.port, path: `/api/v1/storefront${path}`, headers: { host, ...headers } },
          (res) => {
            let raw = '';
            res.on('data', (chunk) => (raw += chunk));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(raw) }));
          },
        )
        .on('error', reject);
    });

  before(() => {
    stub(TenantModel, 'findOne', (filter: Filter) => query(findTenant(filter)));
    stub(StoreThemeModel, 'findOne', () => query(null));
    stub(CategoryModel, 'find', () => query([]));
    // Products are derived from the tenantId filter, so a wrong filter shows up in the response.
    stub(ProductModel, 'find', (filter: Filter) =>
      query([{ name: `item-of-${String(filter['tenantId'])}` }]),
    );
    stub(ProductModel, 'countDocuments', async () => 30);
    server = createApp().listen(0);
  });

  after(async () => {
    for (const [target, key, original] of stubs) {
      (target as Record<string, unknown>)[key] = original;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('serves each subdomain only its own store', async () => {
    for (const [slug, id] of [['alpha-soaps', ALPHA], ['beta-crafts', BETA]]) {
      const res = await get(`${slug}.storva.online`, '/resolve/by-host');
      assert.equal(res.status, 200);
      assert.equal(res.body.data.store.slug, slug);
      assert.equal(res.body.data.products[0].name, `item-of-${id}`);
    }
  });

  it('rejects unknown, suspended and non-store hosts', async () => {
    assert.equal((await get('nobody.storva.online', '/resolve/by-host')).status, 404);
    assert.equal((await get('gamma-shop.storva.online', '/resolve/by-host')).status, 403);
    for (const host of ['storva.online', 'www.storva.online', 'a.alpha-soaps.storva.online',
      'alpha-soaps.storva.online.evil.com']) {
      assert.equal((await get(host, '/resolve/by-host')).status, 404, host);
    }
  });

  it('blocks reaching another store from a store subdomain', async () => {
    const host = 'alpha-soaps.storva.online';
    const attempts = [
      get(host, '/beta-crafts'),
      get(host, '/beta-crafts/cart', { 'x-cart-session': 'session-123456' }),
      get(host, '/resolve/by-host', { 'x-tenant-slug': 'beta-crafts' }),
      get(host, '/resolve/by-host', { 'x-tenant-id': BETA }),
    ];
    for (const res of await Promise.all(attempts)) {
      assert.equal(res.status, 403);
      assert.equal(res.body.error?.code ?? res.body.code, 'TENANT_MISMATCH');
    }
  });

  it('applies query filters on the by-host endpoint', async () => {
    const res = await get('alpha-soaps.storva.online', '/resolve/by-host?page=2&limit=5');
    assert.equal(res.body.data.pagination.page, 2);
    assert.equal(res.body.data.pagination.limit, 5);
  });
});
