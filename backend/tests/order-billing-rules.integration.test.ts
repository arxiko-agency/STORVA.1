import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { Types } from 'mongoose';
import './helpers/requireTestDatabase';
import { createApp } from '../src/app';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import {
  CouponModel, CustomerModel, OrderModel, ProductModel, SubscriptionModel, TenantModel, UserModel,
} from '../src/models';
import { expireUnpaidOrders } from '../src/services/orderExpiry.service';
import { releaseOrderCoupon } from '../src/services/orderEffects.service';
import {
  changeSubscriptionPlan, createSubscriptionCheckout, getSubscriptionOverview, verifySubscriptionPayment,
} from '../src/services/subscription.service';

describe('Order and billing rules with a real database', () => {
  const run = Date.now().toString(36);
  const slug = `rules-${run}`;
  let server: http.Server;
  let base = '';
  let tenantId: Types.ObjectId;
  let ownerId: Types.ObjectId;
  let couponId: Types.ObjectId;
  let productId = '';
  let n = 0;

  before(async () => {
    await connectDatabase();
    await OrderModel.init();
    const owner = await UserModel.create({
      fullName: 'Rules Owner', email: `rules-${run}@storva.test`, passwordHash: 'x'.repeat(60),
      role: 'store_owner', status: 'active',
    });
    ownerId = owner._id as Types.ObjectId;
    const store = await TenantModel.create({
      name: `Rules ${run}`, nameLower: `rules ${run}`, slug, domain: `${slug}.storva.test`,
      ownerId, ownerEmail: owner.email, status: 'active',
    });
    tenantId = store._id as Types.ObjectId;
    const product = await ProductModel.create({
      tenantId, name: 'Lamp', slug: `lamp-${run}`, sku: `SKU-${run}`, skuLower: `sku-${run}`, price: 500,
      stockQuantity: 500, status: 'active',
    });
    productId = String(product._id);
    const coupon = await CouponModel.create({ tenantId, code: 'SAVE', discountType: 'fixed', discountValue: 50 });
    couponId = coupon._id as Types.ObjectId;
    server = createApp().listen(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/storefront/${slug}`;
  });

  after(async () => {
    await Promise.all([
      OrderModel.deleteMany({ tenantId }), ProductModel.deleteMany({ tenantId }),
      CouponModel.deleteMany({ tenantId }), CustomerModel.deleteMany({ tenantId }),
      SubscriptionModel.deleteMany({ ownerId }), TenantModel.deleteOne({ _id: tenantId }),
      UserModel.deleteOne({ _id: ownerId }),
    ]);
    server.close();
    await disconnectDatabase();
  });

  async function place(who: string, over: Record<string, unknown> = {}, phone?: string) {
    const headers = { 'content-type': 'application/json', 'x-cart-session': `sess-${run}-${who}-${n++}` };
    await fetch(`${base}/cart/items`, { method: 'POST', headers, body: JSON.stringify({ productId, quantity: 1 }) });
    const res = await fetch(`${base}/checkout`, {
      method: 'POST', headers,
      body: JSON.stringify({
        customer: { fullName: 'Asha', email: `${who}@x.test`, phone: phone ?? `9${String(n).padStart(9, '0')}` },
        shippingAddress: { line1: '1 MG Road', city: 'Kochi', state: 'Kerala', postalCode: '682001' },
        paymentMethod: 'cod', ...over,
      }),
    });
    const body = (await res.json()) as { data?: any; error?: { code: string } };
    const order = body.data?.order ?? body.data;
    return { status: res.status, code: body.error?.code, id: String(order?.id ?? order?._id), headers };
  }
  const cancel = (o: { id: string; headers: Record<string, string> }) =>
    fetch(`${base}/orders/${o.id}/cancel`, { method: 'POST', headers: o.headers, body: '{}' });
  const used = async () => (await CouponModel.findById(couponId).lean())!.usedCount;
  const stats = async (who: string) => {
    const c = (await CustomerModel.findOne({ tenantId, email: `${who}@x.test` }).lean())!;
    return [c.ordersCount, c.totalSpent];
  };

  it('releases a coupon once and drops the order from customer totals', async () => {
    const a = await place('asha', { couponCode: 'SAVE' });
    const b = await place('asha', { couponCode: 'SAVE' });
    assert.equal(a.status, 201);
    assert.equal(await used(), 2);
    const before = await stats('asha');
    assert.equal(before[0], 2);

    await Promise.all([cancel(a), cancel(a), cancel(a)]);
    const order = (await OrderModel.findById(a.id))!;
    await releaseOrderCoupon(order);
    assert.equal(await used(), 1);
    assert.deepEqual(await stats('asha'), [1, before[1]! / 2]);
    await cancel(b);
    assert.equal(await used(), 0);
    assert.deepEqual(await stats('asha'), [0, 0]);
  });

  it('releases coupon and totals when an unpaid order expires', async () => {
    const o = await place('ravi', { couponCode: 'SAVE', paymentMethod: 'online' });
    assert.equal(o.status, 201);
    await expireUnpaidOrders(new Date(Date.now() + 3_600_000));
    await expireUnpaidOrders(new Date(Date.now() + 3_600_000));
    assert.equal(await used(), 0);
    assert.deepEqual(await stats('ravi'), [0, 0]);
  });

  it('does not count cancelled unpaid orders against the monthly limit', async () => {
    const { usage } = await getSubscriptionOverview(String(ownerId));
    assert.equal(usage.ordersThisMonth, 0);
    await place('meera');
    assert.equal((await getSubscriptionOverview(String(ownerId))).usage.ordersThisMonth, 1);
  });

  it('caps unpaid online orders and daily orders per shopper', async () => {
    const phone = '9876543210';
    for (let i = 0; i < 3; i++) assert.equal((await place(`u${i}`, { paymentMethod: 'online' }, phone)).status, 201);
    assert.equal((await place('u9', { paymentMethod: 'online' }, '+91 98765 43210')).code, 'TOO_MANY_UNPAID_ORDERS');
    for (let i = 0; i < 10; i++) await cancel(await place('spam'));
    assert.equal((await place('spam')).code, 'ORDER_RATE_LIMITED');
  });

  it('keeps a downgrade until renewal and grants it only after payment', async () => {
    const id = String(ownerId);
    const pay = async (plan: 'growth' | 'pro') => {
      const s = await createSubscriptionCheckout(id, plan, 'monthly');
      return verifySubscriptionPayment(id, {
        razorpayOrderId: s.gatewayOrderId, razorpayPaymentId: s.testPaymentIdHint!, razorpaySignature: s.testSignatureHint!,
      });
    };
    await pay('pro');
    await changeSubscriptionPlan(id, 'growth', 'monthly');
    await assert.rejects(pay('growth'), { code: 'PLAN_CHANGE_SCHEDULED' });

    await SubscriptionModel.updateOne({ ownerId }, { currentPeriodEnd: new Date(Date.now() - 1000) });
    const lapsed = await getSubscriptionOverview(id);
    assert.equal(lapsed.entitlements.effectivePlanId, 'free');
    assert.equal(lapsed.subscription.scheduledPlanId, 'growth');

    await createSubscriptionCheckout(id, 'growth', 'monthly');
    assert.equal((await getSubscriptionOverview(id)).entitlements.effectivePlanId, 'free');
    const renewed = await pay('growth');
    assert.equal(renewed.planId, 'growth');
    assert.equal(renewed.scheduledPlanId, null);
  });
});
