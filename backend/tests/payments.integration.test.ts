import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Types } from 'mongoose';
import './helpers/requireTestDatabase';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { env } from '../src/config/env';
import { CustomerModel, OrderModel, ProductModel, TenantModel, UserModel, WebhookEventModel } from '../src/models';
import { expireUnpaidOrders } from '../src/services/orderExpiry.service';
import { signAccessToken } from '../src/utils/auth';
import { hmacSha256Hex } from '../src/utils/razorpay';

/** End-to-end payment flows against a real MongoDB with the simulated gateway. */
describe('Payments over HTTP with a real database', () => {
  const run = Date.now().toString(36);
  const slug = `pay-${run}`;
  let server: http.Server;
  let base = '';
  let tenantId: Types.ObjectId;
  let productId = '';
  let token = '';
  let ownerId: Types.ObjectId;
  let n = 0;

  before(async () => {
    await connectDatabase();
    await Promise.all([OrderModel.init(), WebhookEventModel.init()]);
    const owner = await UserModel.create({
      fullName: 'Pay Owner', email: `owner-${run}@storva.test`, passwordHash: 'x'.repeat(60),
      role: 'store_owner', status: 'active',
    });
    ownerId = owner._id as Types.ObjectId;
    const tenant = await TenantModel.create({
      name: `Pay ${run}`, slug, nameLower: slug, domain: `${slug}.storva.online`,
      ownerId, ownerEmail: owner.email, plan: 'pro', status: 'active',
    });
    tenantId = tenant._id as Types.ObjectId;
    const product = await ProductModel.create({
      tenantId, name: 'Widget', slug: 'widget', sku: 'W1', skuLower: 'w1', price: 250, stockQuantity: 1000,
    });
    productId = String(product._id);
    token = signAccessToken({ sub: String(ownerId), email: owner.email, role: 'store_owner', tenantId: null });
    server = createApp().listen(0);
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    base = `http://127.0.0.1:${address.port}/api/v1`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await Promise.all([
      OrderModel.deleteMany({ tenantId }), ProductModel.deleteMany({ tenantId }),
      CustomerModel.deleteMany({ tenantId }), TenantModel.deleteOne({ _id: tenantId }),
      UserModel.deleteOne({ _id: ownerId }),
      WebhookEventModel.deleteMany({ eventId: new RegExp(`^${run}-`) }),
    ]);
    await disconnectDatabase();
  });

  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as any };
  }
  const owner = () => ({ Authorization: `Bearer ${token}`, 'x-tenant-id': String(tenantId) });
  const stock = async () => (await ProductModel.findById(productId))!.stockQuantity;
  const orderDoc = async (id: string) => (await OrderModel.findById(id))!;

  async function place(paymentMethod: 'cod' | 'online', idem?: string, sess?: string) {
    const session = sess ?? `sess_${run}_${++n}`;
    const headers: Record<string, string> = { 'x-cart-session': session };
    await call('POST', `/storefront/${slug}/cart/items`, { productId, quantity: 2 }, headers);
    if (idem) headers['x-idempotency-key'] = idem;
    const res = await call('POST', `/storefront/${slug}/checkout`, {
      customer: { fullName: 'Diya Nair', email: `c${n}-${run}@storva.test`, phone: `98${String(n).padStart(8, '0')}` },
      shippingAddress: { line1: '12 MG Road', city: 'Kochi', state: 'Kerala', postalCode: '682001' },
      paymentMethod,
    }, headers);
    return { res, session, id: res.body.data?.id as string };
  }
  const pay = (id: string, session: string, action: string, body: unknown = {}) =>
    call('POST', `/storefront/${slug}/orders/${id}/pay/${action}`, body, { 'x-cart-session': session });
  const proof = (s: any) => ({
    razorpayOrderId: s.gatewayOrderId, razorpayPaymentId: s.testPaymentIdHint, razorpaySignature: s.testSignatureHint,
  });
  async function onlineWithSession() {
    const o = await place('online');
    const s = (await pay(o.id, o.session, 'create')).body.data;
    return { ...o, s };
  }
  async function paid() {
    const o = await onlineWithSession();
    await pay(o.id, o.session, 'verify', proof(o.s));
    return o;
  }
  function webhook(event: string, entity: Record<string, unknown>, eventId: string, sig?: string) {
    const kind = event.startsWith('refund.') ? 'refund' : 'payment';
    const raw = JSON.stringify({ event, payload: { [kind]: { entity } } });
    return call('POST', '/webhooks/razorpay', raw, {
      'x-razorpay-signature': sig ?? hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET!, raw),
      'x-razorpay-event-id': `${run}-${eventId}`,
    });
  }

  it('COD: creates a confirmed, unpaid order and runs it through to delivered and paid', async () => {
    const before = await stock();
    const o = await place('cod');
    assert.equal(o.res.status, 201);
    assert.equal(o.res.body.data.orderStatus, 'confirmed');
    assert.equal(o.res.body.data.paymentStatus, 'pending');
    assert.equal(await stock(), before - 2);
    assert.equal((await pay(o.id, o.session, 'create')).status, 409);
    for (const status of ['processing', 'shipped', 'delivered']) {
      assert.equal((await call('PATCH', `/orders/${o.id}/status`, { status }, owner())).status, 200);
    }
    const done = await call('PATCH', `/orders/${o.id}/payment-status`, { paymentStatus: 'paid' }, owner());
    assert.equal(done.body.data.paymentStatus, 'paid');
  });

  it('COD: the storefront cannot report a payment failure on a COD order', async () => {
    const o = await place('cod');
    const res = await pay(o.id, o.session, 'fail', { reason: 'x' });
    assert.equal(res.status, 409);
    assert.equal((await orderDoc(o.id)).paymentStatus, 'pending');
  });

  it('COD: "refunded" cannot be set by hand, only through the refund action', async () => {
    const o = await place('cod');
    const res = await call('PATCH', `/orders/${o.id}/payment-status`, { paymentStatus: 'refunded' }, owner());
    assert.equal(res.status, 409);
    assert.equal((await orderDoc(o.id)).paymentStatus, 'pending');
  });

  it('checkout is idempotent, including simultaneous submits', async () => {
    const before = await stock();
    const session = `sess_${run}_idem`;
    await call('POST', `/storefront/${slug}/cart/items`, { productId, quantity: 2 }, { 'x-cart-session': session });
    const send = () => call('POST', `/storefront/${slug}/checkout`, {
      customer: { fullName: 'Diya Nair', email: `idem-${run}@storva.test`, phone: `98${String(n).padStart(8, '0')}` },
      shippingAddress: { line1: '12 MG Road', city: 'Kochi', state: 'Kerala', postalCode: '682001' },
      paymentMethod: 'online',
    }, { 'x-cart-session': session, 'x-idempotency-key': `idem-${run}` });
    const results = await Promise.all([send(), send(), send()]);
    results.push(await send());
    assert.deepEqual(results.map((r) => r.status), [201, 201, 201, 201]);
    assert.equal(new Set(results.map((r) => r.body.data.id)).size, 1);
    assert.equal(await stock(), before - 2);
  });

  it('simultaneous pay/create calls all return the same gateway order', async () => {
    const o = await place('online');
    const results = await Promise.all([1, 2, 3].map(() => pay(o.id, o.session, 'create')));
    assert.deepEqual(results.map((r) => r.status), [201, 201, 201]);
    const stored = (await orderDoc(o.id)).gatewayOrderId;
    assert.deepEqual(results.map((r) => r.body.data.gatewayOrderId), [stored, stored, stored]);
  });

  it('rejects a bad signature, then accepts a good one exactly once', async () => {
    const o = await onlineWithSession();
    assert.equal(o.s.amountPaise, Math.round((await orderDoc(o.id)).pricing.total * 100));
    const bad = await pay(o.id, o.session, 'verify', { ...proof(o.s), razorpaySignature: '0'.repeat(64) });
    assert.equal(bad.body.error.code, 'INVALID_PAYMENT_SIGNATURE');
    const results = await Promise.all([1, 2, 3].map(() => pay(o.id, o.session, 'verify', proof(o.s))));
    assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
    const doc = await orderDoc(o.id);
    assert.equal(doc.paymentStatus, 'paid');
    assert.equal(doc.statusHistory.filter((h) => h.status === 'confirmed').length, 1);
  });

  it('webhook: signature, amount check and duplicate deliveries', async () => {
    const o = await onlineWithSession();
    const entity = { id: `pay_wh_${run}`, order_id: o.s.gatewayOrderId, amount: o.s.amountPaise };
    assert.equal((await webhook('payment.captured', entity, 'e0', 'bad')).status, 401);
    await webhook('payment.captured', { ...entity, amount: 1 }, 'e1');
    assert.equal((await orderDoc(o.id)).paymentStatus, 'pending');
    const results = await Promise.all([1, 2, 3, 4].map(() => webhook('payment.captured', entity, 'e2')));
    assert.equal(results.filter((r) => r.body.data?.status === 'processed').length, 1);
    assert.equal(results.filter((r) => r.body.data?.status === 'duplicate').length, 3);
    await webhook('payment.failed', entity, 'e3');
    const doc = await orderDoc(o.id);
    assert.equal(doc.paymentStatus, 'paid');
    assert.equal(doc.statusHistory.filter((h) => h.note?.startsWith('Webhook confirmed')).length, 1);
  });

  it('failed payment keeps the order retryable, then expires and restores stock once', async () => {
    const o = await onlineWithSession();
    await pay(o.id, o.session, 'fail', { reason: 'Bank declined' });
    assert.equal((await orderDoc(o.id)).paymentStatus, 'failed');
    const again = await pay(o.id, o.session, 'create');
    assert.equal(again.body.data.gatewayOrderId, o.s.gatewayOrderId);
    await pay(o.id, o.session, 'fail', { reason: 'Bank declined' });
    const later = new Date(Date.now() + 31 * 60 * 1000);
    // Orders left unpaid by earlier tests expire in the same sweep, so count their units too.
    const unpaid = await OrderModel.find({ tenantId, paymentMethod: 'online', orderStatus: 'pending', paymentStatus: { $ne: 'paid' } });
    const held = unpaid.flatMap((u) => u.items).reduce((sum, i) => sum + i.quantity, 0);
    const reserved = await stock();
    await Promise.all([expireUnpaidOrders(later), expireUnpaidOrders(later)]);
    assert.equal((await orderDoc(o.id)).orderStatus, 'cancelled');
    assert.equal((await pay(o.id, o.session, 'create')).status, 409);
    assert.equal(await stock(), reserved + held);
  });

  it('refunds once even when clicked several times at the same moment', async () => {
    const o = await paid();
    const results = await Promise.all(
      [1, 2, 3].map(() => call('POST', `/orders/${o.id}/refund`, {}, owner())),
    );
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 2);
    const doc = await orderDoc(o.id);
    assert.equal(doc.paymentStatus, 'refunded');
    assert.ok(doc.refund?.gatewayRefundId);
  });

  describe('real gateway code path (dummy test keys, Razorpay HTTP stubbed)', () => {
    const realFetch = globalThis.fetch;
    const calls: Array<{ path: string; body: any }> = [];
    let gateway: (path: string, body: any) => { status: number; json: unknown } | 'timeout';
    const keys = env as { RAZORPAY_KEY_ID?: string; RAZORPAY_KEY_SECRET?: string };
    const secret = 'dummy_secret_for_tests';

    before(() => {
      keys.RAZORPAY_KEY_ID = 'rzp_test_dummy';
      keys.RAZORPAY_KEY_SECRET = secret;
      globalThis.fetch = (async (input: any, init?: RequestInit) => {
        const url = String(input);
        if (!url.startsWith('https://api.razorpay.com/v1')) return realFetch(input, init);
        const path = url.slice('https://api.razorpay.com/v1'.length);
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ path, body });
        const reply = gateway(path, body);
        if (reply === 'timeout') throw new DOMException('timed out', 'TimeoutError');
        return new Response(JSON.stringify(reply.json), { status: reply.status });
      }) as typeof fetch;
    });
    after(() => {
      globalThis.fetch = realFetch;
      keys.RAZORPAY_KEY_ID = undefined;
      keys.RAZORPAY_KEY_SECRET = undefined;
    });

    async function start() {
      const o = await place('online');
      const rzId = `order_stub_${run}_${n}`;
      gateway = (_p, body) => ({ status: 200, json: { id: rzId, amount: body.amount, currency: 'INR', status: 'created' } });
      const res = await pay(o.id, o.session, 'create');
      assert.equal(res.status, 201);
      assert.equal(res.body.data.testSignatureHint, undefined);
      const paymentId = `pay_stub_${run}_${n}`;
      const signed = {
        razorpayOrderId: rzId, razorpayPaymentId: paymentId,
        razorpaySignature: hmacSha256Hex(secret, `${rzId}|${paymentId}`),
      };
      return { ...o, rzId, paymentId, signed, amount: res.body.data.amountPaise as number };
    }
    type Started = Awaited<ReturnType<typeof start>>;
    const payment = (o: Started, status: string, amount = o.amount) => () =>
      ({ status: 200, json: { id: o.paymentId, order_id: o.rzId, amount, currency: 'INR', status } });
    async function captured() {
      const o = await start();
      gateway = payment(o, 'captured');
      assert.equal((await pay(o.id, o.session, 'verify', o.signed)).status, 200);
      return o;
    }
    const refund = (id: string) => call('POST', `/orders/${id}/refund`, {}, owner());

    it('sends the server-side amount in paise when creating the order', async () => {
      const o = await start();
      const sent = calls.at(-1)!;
      assert.equal(sent.path, '/orders');
      assert.equal(sent.body.amount, Math.round((await orderDoc(o.id)).pricing.total * 100));
      assert.equal(sent.body.payment_capture, 1);
    });

    it('does not mark paid on an amount mismatch or an uncaptured payment', async () => {
      const o = await start();
      gateway = payment(o, 'captured', 100);
      assert.equal((await pay(o.id, o.session, 'verify', o.signed)).body.error.code, 'PAYMENT_VERIFICATION_FAILED');
      gateway = payment(o, 'authorized');
      assert.equal((await pay(o.id, o.session, 'verify', o.signed)).body.error.code, 'PAYMENT_NOT_CAPTURED');
      assert.equal((await orderDoc(o.id)).paymentStatus, 'pending');
    });

    it('keeps the refund id when the re-read after creation fails', async () => {
      const o = await captured();
      gateway = (path) => path.endsWith('/refund')
        ? { status: 200, json: { id: `rfnd_stub_${run}`, status: 'processed' } }
        : { status: 500, json: {} };
      assert.equal((await refund(o.id)).status, 200);
      const doc = await orderDoc(o.id);
      assert.equal(doc.paymentStatus, 'refunded');
      assert.equal(doc.refund?.gatewayRefundId, `rfnd_stub_${run}`);
    });

    it('allows a retry after the gateway rejects a refund', async () => {
      const o = await captured();
      gateway = () => ({ status: 400, json: { error: { description: 'Insufficient balance' } } });
      assert.equal((await refund(o.id)).status, 502);
      const doc = await orderDoc(o.id);
      assert.equal(doc.refund?.status, 'failed');
      assert.equal(doc.paymentStatus, 'paid');
    });

    it('holds a timed-out refund as pending until the webhook settles it', async () => {
      const o = await captured();
      gateway = () => 'timeout';
      assert.notEqual((await refund(o.id)).status, 200);
      assert.equal((await orderDoc(o.id)).refund?.status, 'pending');
      assert.equal((await refund(o.id)).body.error.code, 'REFUND_IN_PROGRESS');
      await webhook('refund.processed', { id: `rfnd_late_${run}`, payment_id: o.paymentId, amount: o.amount, status: 'processed' }, 'late');
      assert.equal((await orderDoc(o.id)).paymentStatus, 'refunded');
    });
  });
});
