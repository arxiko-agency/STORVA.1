import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Types } from 'mongoose';
import { createApp } from '../src/app';
import './helpers/requireTestDatabase';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import {
  CustomerModel,
  NotificationPreferenceModel,
  OrderModel,
  ProductModel,
  StoreThemeModel,
  SubscriptionModel,
  TenantModel,
  UserModel,
} from '../src/models';
import { signAccessToken } from '../src/utils/auth';

/** Two real stores in MongoDB; owner A tries to reach store B's data over HTTP. */
describe('STORVA two-store isolation (requires MongoDB)', () => {
  const run = Date.now().toString(36);
  let server: http.Server;
  let base = '';

  async function makeStore(key: 'a' | 'b') {
    const owner = await UserModel.create({
      email: `owner-${key}-${run}@storva.test`,
      fullName: `Owner ${key}`,
      role: 'store_owner',
      authProvider: 'google',
    });
    const slug = `iso-${key}-${run}`;
    const tenant = await TenantModel.create({
      ownerId: owner._id,
      name: slug,
      nameLower: slug,
      slug,
      domain: `${slug}.storva.online`,
      ownerEmail: owner.email,
      status: 'active',
    });
    owner.tenantId = tenant._id as Types.ObjectId;
    await owner.save();

    const product = await ProductModel.create({
      tenantId: tenant._id,
      name: `Product ${key}`,
      slug: `product-${key}`,
      sku: `SKU-${key}`,
      skuLower: `sku-${key}`,
      price: 100,
      stockQuantity: 5,
    });
    const customer = await CustomerModel.create({
      tenantId: tenant._id,
      fullName: `Customer ${key}`,
      email: `customer-${key}-${run}@storva.test`,
    });
    const address = {
      line1: '1 Test Road',
      city: 'Pune',
      state: 'Maharashtra',
      postalCode: '411001',
      country: 'India',
    };
    const order = await OrderModel.create({
      tenantId: tenant._id,
      orderNumber: `ISO-${key}-${run}`,
      sessionKey: `session-${key}-${run}`,
      customer: { fullName: customer.fullName, email: customer.email, phone: '9999999999' },
      shippingAddress: address,
      billingAddress: address,
      items: [
        {
          productId: product._id,
          sku: product.sku,
          name: product.name,
          unitPrice: 100,
          quantity: 1,
          lineTotal: 100,
        },
      ],
      pricing: {
        subtotal: 100,
        shippingFee: 0,
        taxRate: 0,
        taxAmount: 0,
        total: 100,
        currency: 'INR',
      },
    });
    const token = signAccessToken({
      sub: String(owner._id),
      email: owner.email,
      role: 'store_owner',
      tenantId: String(tenant._id),
    });
    return { owner, tenant, product, customer, order, token };
  }

  let a: Awaited<ReturnType<typeof makeStore>>;
  let b: Awaited<ReturnType<typeof makeStore>>;

  before(async () => {
    await connectDatabase();
    a = await makeStore('a');
    b = await makeStore('b');
    server = createApp().listen(0);
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    base = `http://127.0.0.1:${address.port}/api/v1`;
  });

  after(async () => {
    server?.close();
    for (const s of [a, b]) {
      if (!s) continue;
      const tenantId = s.tenant._id;
      await ProductModel.deleteMany({ tenantId });
      await CustomerModel.deleteMany({ tenantId });
      await OrderModel.deleteMany({ tenantId });
      await StoreThemeModel.deleteMany({ tenantId });
      await NotificationPreferenceModel.deleteMany({ ownerId: s.owner._id });
      await SubscriptionModel.deleteMany({ ownerId: s.owner._id });
      await UserModel.deleteMany({ tenantId });
      await TenantModel.deleteOne({ _id: tenantId });
      await UserModel.deleteOne({ _id: s.owner._id });
    }
    await disconnectDatabase();
  });

  function call(path: string, headers: Record<string, string>, method = 'GET', body?: unknown) {
    return fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  const asOwnerA = (tenantSlug: string) => ({
    authorization: `Bearer ${a.token}`,
    'x-tenant-slug': tenantSlug,
  });

  it('lets owner A read their own data (control)', async () => {
    for (const path of [
      `/products/${a.product.id}`,
      `/customers/${a.customer.id}`,
      `/orders/${a.order.id}`,
    ]) {
      assert.equal((await call(path, asOwnerA(a.tenant.slug))).status, 200, path);
    }
  });

  it('refuses owner A when they select store B', async () => {
    for (const path of ['/products', '/customers', '/orders']) {
      assert.equal((await call(path, asOwnerA(b.tenant.slug))).status, 403, path);
    }
  });

  it('hides store B records from owner A inside store A, for reads and writes', async () => {
    const headers = asOwnerA(a.tenant.slug);
    const attempts: Array<[string, string, unknown?]> = [
      ['GET', `/products/${b.product.id}`],
      ['PATCH', `/products/${b.product.id}`, { price: 1 }],
      ['DELETE', `/products/${b.product.id}`],
      ['GET', `/customers/${b.customer.id}`],
      ['PATCH', `/customers/${b.customer.id}`, { notes: 'x' }],
      ['GET', `/orders/${b.order.id}`],
      ['GET', `/orders/${b.order.id}/invoice`],
      ['PATCH', `/orders/${b.order.id}/status`, { status: 'cancelled' }],
    ];
    for (const [method, path, body] of attempts) {
      const res = await call(path, headers, method, body);
      assert.equal(res.status, 404, `${method} ${path}`);
    }
    const untouched = await ProductModel.findById(b.product._id);
    assert.equal(untouched?.price, 100);
    assert.equal(untouched?.deletedAt, null);
  });

  it('does not show store B orders through store A storefront', async () => {
    const headers = { 'x-cart-session': b.order.sessionKey };
    const list = await call(`/storefront/${a.tenant.slug}/orders`, headers);
    assert.equal(list.status, 200);
    assert.deepEqual(((await list.json()) as { data: unknown[] }).data, []);
    const invoice = await call(
      `/storefront/${a.tenant.slug}/orders/${b.order.id}/invoice`,
      headers,
    );
    assert.equal(invoice.status, 404);
  });

  type Store = Awaited<ReturnType<typeof makeStore>>;
  type Attempt = [method: string, path: string, body?: unknown];

  const bearer = (token: string, slug: string) => ({
    authorization: `Bearer ${token}`,
    'x-tenant-slug': slug,
  });

  async function expectStatus(
    status: number,
    attempts: Attempt[],
    headers: Record<string, string>,
  ) {
    for (const [method, path, body] of attempts) {
      const res = await call(path, headers, method, body);
      assert.equal(res.status, status, `${method} ${path}`);
    }
  }

  async function data<T = Record<string, unknown>>(res: Response): Promise<T> {
    assert.ok(res.ok, `unexpected status ${res.status}`);
    return ((await res.json()) as { data: T }).data;
  }

  /** Every owner-only inventory, settings and payment operation aimed at one store. */
  const managementAttempts = (s: Store): Attempt[] => [
    ['GET', '/products/inventory-summary'],
    ['PATCH', `/products/${s.product.id}/inventory`, { stockQuantity: 999 }],
    ['GET', '/themes/current'],
    ['PUT', '/themes/current', { announcementBar: { text: 'intruder' } }],
    ['POST', '/themes/current/publish'],
    ['GET', '/notifications/preferences'],
    ['PUT', '/notifications/preferences', { orderAlerts: false }],
    ['PATCH', `/orders/${s.order.id}/payment-status`, { paymentStatus: 'paid' }],
    ['POST', `/orders/${s.order.id}/refund`, {}],
  ];

  async function makeCustomerToken(s: Store) {
    const email = `shopper-${s.tenant.slug}-${new Types.ObjectId()}@storva.test`;
    const user = await UserModel.create({
      email,
      fullName: 'Shopper',
      role: 'customer',
      authProvider: 'google',
      tenantId: s.tenant._id,
    });
    return signAccessToken({
      sub: String(user._id),
      email,
      role: 'customer',
      tenantId: String(s.tenant._id),
    });
  }

  it('refuses anonymous callers and customers on management endpoints', async () => {
    await expectStatus(401, managementAttempts(a), { 'x-tenant-slug': a.tenant.slug });
    const token = await makeCustomerToken(a);
    await expectStatus(403, managementAttempts(a), bearer(token, a.tenant.slug));
  });

  it('does not let a stale or wrong user.tenantId grant an owner another store', async () => {
    await UserModel.updateOne({ _id: a.owner._id }, { $set: { tenantId: b.tenant._id } });
    try {
      await expectStatus(403, managementAttempts(b), asOwnerA(b.tenant.slug));
      // Without a tenant header the server must not fall back to store B either.
      await expectStatus(400, managementAttempts(b), { authorization: `Bearer ${a.token}` });
    } finally {
      await UserModel.updateOne({ _id: a.owner._id }, { $set: { tenantId: a.tenant._id } });
    }
  });

  describe('inventory', () => {
    it('cannot be changed across stores', async () => {
      const path = `/products/${b.product.id}/inventory`;
      const change = { stockQuantity: 999, isAvailable: false };
      await expectStatus(403, [['PATCH', path, change]], asOwnerA(b.tenant.slug));
      await expectStatus(404, [['PATCH', path, change]], asOwnerA(a.tenant.slug));
      const untouched = await ProductModel.findById(b.product._id);
      assert.equal(untouched?.stockQuantity, 5);
      assert.equal(untouched?.isAvailable, true);
    });

    it('lets an owner manage stock and see alerts for their own store only', async () => {
      await ProductModel.updateOne({ _id: b.product._id }, { $set: { stockQuantity: 0 } });
      try {
        await expectStatus(
          200,
          [['PATCH', `/products/${a.product.id}/inventory`, { stockQuantity: 0 }]],
          asOwnerA(a.tenant.slug),
        );
        const summary = JSON.stringify(
          await data(await call('/products/inventory-summary', asOwnerA(a.tenant.slug))),
        );
        assert.ok(summary.includes(a.product.id));
        assert.ok(!summary.includes(b.product.id));
      } finally {
        await ProductModel.updateOne({ _id: a.product._id }, { $set: { stockQuantity: 5 } });
        await ProductModel.updateOne({ _id: b.product._id }, { $set: { stockQuantity: 5 } });
      }
    });
  });

  describe('settings', () => {
    it('cannot read or change another store profile or status', async () => {
      const before = (await TenantModel.findById(b.tenant._id))!.toObject();
      const path = `/stores/${b.tenant.id}`;
      // These routes are keyed by store id, so also try them while inside store A.
      for (const slug of [a.tenant.slug, b.tenant.slug]) {
        await expectStatus(
          403,
          [
            ['GET', path],
            ['PATCH', path, { name: 'Taken over', settings: { codEnabled: false } }],
            ['PATCH', `${path}/status`, { status: 'inactive' }],
          ],
          asOwnerA(slug),
        );
      }
      const after = (await TenantModel.findById(b.tenant._id))!.toObject();
      assert.deepEqual(after, before);
      const mine = await data<Array<{ id: string }>>(
        await call('/stores/mine', asOwnerA(a.tenant.slug)),
      );
      assert.deepEqual(
        mine.map((s) => s.id),
        [a.tenant.id],
      );
    });

    it('ignores protected fields and keeps unrelated settings on update', async () => {
      await TenantModel.updateOne(
        { _id: a.tenant._id },
        { $set: { 'settings.gstin': '27ABCDE1234F1Z5' } },
      );
      await expectStatus(
        200,
        [
          [
            'PATCH',
            `/stores/${a.tenant.id}`,
            {
              ownerId: b.owner.id,
              plan: 'enterprise',
              status: 'suspended',
              settings: { codEnabled: false },
            },
          ],
        ],
        asOwnerA(a.tenant.slug),
      );
      const saved = (await TenantModel.findById(a.tenant._id))!;
      assert.equal(String(saved.ownerId), a.owner.id);
      assert.equal(saved.plan, a.tenant.plan);
      assert.equal(saved.status, 'active');
      assert.equal(saved.settings.codEnabled, false);
      assert.equal(saved.settings.gstin, '27ABCDE1234F1Z5');
    });

    it('keeps private business settings off the public storefront', async () => {
      await TenantModel.updateOne(
        { _id: b.tenant._id },
        {
          $set: {
            contactPhone: '9812345678',
            'settings.gstin': '27ZZZZZ9999Z1Z5',
            'settings.legalBusinessName': 'Private Legal Name',
            'settings.addressLine1': '42 Hidden Lane',
            'settings.showPhone': false,
            'settings.showAddress': false,
          },
        },
      );
      const res = await call(`/storefront/${b.tenant.slug}`, {});
      assert.equal(res.status, 200);
      const text = await res.text();
      for (const secret of ['9812345678', '27ZZZZZ9999Z1Z5', 'Private Legal', 'Hidden Lane']) {
        assert.ok(!text.includes(secret), secret);
      }
    });

    it('keeps themes and notification preferences separate', async () => {
      const asB = bearer(b.token, b.tenant.slug);
      const themeB = await data(await call('/themes/current', asB));
      const prefsB = await data(await call('/notifications/preferences', asB));

      await expectStatus(
        200,
        [
          ['PUT', '/themes/current', { tenantId: b.tenant.id, announcementBar: { text: 'A' } }],
          ['PUT', '/notifications/preferences', { ownerId: b.owner.id, orderAlerts: false }],
        ],
        asOwnerA(a.tenant.slug),
      );

      assert.deepEqual(await data(await call('/themes/current', asB)), themeB);
      assert.deepEqual(await data(await call('/notifications/preferences', asB)), prefsB);
    });
  });

  describe('payment information', () => {
    const paymentState = async (id: unknown) => {
      const o = (await OrderModel.findById(id))!;
      return [o.paymentStatus, o.gatewayOrderId, o.gatewayPaymentId, o.paymentError, o.refund?.status];
    };

    it('cannot be read or changed by another store owner', async () => {
      const before = await paymentState(b.order._id);
      const attempts: Attempt[] = [
        ['GET', `/orders/${b.order.id}`],
        ['PATCH', `/orders/${b.order.id}/payment-status`, { paymentStatus: 'paid' }],
        ['POST', `/orders/${b.order.id}/refund`, {}],
      ];
      await expectStatus(403, attempts, asOwnerA(b.tenant.slug));
      await expectStatus(404, attempts, asOwnerA(a.tenant.slug));
      assert.deepEqual(await paymentState(b.order._id), before);
    });

    it('limits shopper payment actions to the right store and cart session', async () => {
      await OrderModel.updateOne({ _id: b.order._id }, { $set: { paymentMethod: 'online' } });
      await OrderModel.updateOne({ _id: a.order._id }, { $set: { paymentMethod: 'online' } });
      const pay = (slug: string, s: Store, step: string) =>
        `/storefront/${slug}/orders/${s.order.id}/pay/${step}`;
      const bSession = { 'x-cart-session': b.order.sessionKey };
      const aSession = { 'x-cart-session': a.order.sessionKey };
      const forged = {
        razorpayOrderId: 'order_forged',
        razorpayPaymentId: 'pay_forged',
        razorpaySignature: 'f'.repeat(64),
      };
      const steps = (slug: string): Attempt[] => [
        ['POST', pay(slug, b, 'create')],
        ['POST', pay(slug, b, 'verify'), forged],
        ['POST', pay(slug, b, 'fail'), { reason: 'intruder' }],
      ];

      const before = await paymentState(b.order._id);
      await expectStatus(404, steps(a.tenant.slug), bSession);
      await expectStatus(404, steps(b.tenant.slug), aSession);
      assert.deepEqual(await paymentState(b.order._id), before);

      // A genuine signature for store A's payment must not pay store B's order.
      const sessionA = await data<Record<string, string>>(
        await call(pay(a.tenant.slug, a, 'create'), aSession, 'POST'),
      );
      await data(await call(pay(b.tenant.slug, b, 'create'), bSession, 'POST'));
      assert.ok(sessionA['testSignatureHint'], 'expected simulated test payment mode');
      await expectStatus(
        400,
        [
          [
            'POST',
            pay(b.tenant.slug, b, 'verify'),
            {
              razorpayOrderId: sessionA['gatewayOrderId'],
              razorpayPaymentId: sessionA['testPaymentIdHint'],
              razorpaySignature: sessionA['testSignatureHint'],
            },
          ],
        ],
        bSession,
      );
      assert.equal((await OrderModel.findById(b.order._id))!.paymentStatus, 'pending');
    });

    it('does not expose another store through subscription usage', async () => {
      const headers = { authorization: `Bearer ${a.token}` };
      await expectStatus(403, [['GET', '/subscriptions/current']], {
        ...headers,
        'x-tenant-id': b.tenant.id,
      });
      const own = await data<{ subscription: { ownerId: string } }>(
        await call('/subscriptions/current', headers),
      );
      assert.equal(own.subscription.ownerId, a.owner.id);
    });
  });
});
