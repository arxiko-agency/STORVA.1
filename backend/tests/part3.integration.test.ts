import assert from 'node:assert/strict';
import { after, before, it } from 'node:test';
import { Types } from 'mongoose';
import './helpers/requireTestDatabase';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { OrderModel, ProductModel, SubscriptionModel, TenantModel } from '../src/models';
import * as products from '../src/services/product.service';
import * as admin from '../src/services/admin.service';
import { getTodaySummary } from '../src/services/today.service';
import { buildStoreAnalyticsFromData } from '../src/services/analytics.service';
import { processMessages } from '../src/services/whatsapp.service';
import { effectivePlanFromSubscription } from '../src/utils/plans';
import { runWithTenantContext } from '../src/utils/tenantContext';

const tid = new Types.ObjectId();
const tenantId = String(tid);
const ownerId = new Types.ObjectId();
const inStore = <T>(fn: () => Promise<T>) => runWithTenantContext({ tenantId, tenantSlug: 'p3' }, fn);
const row = (i: number) => ({ tenantId: tid, name: `p${i}`, slug: `p${i}`, sku: `p${i}`, skuLower: `p${i}`, price: 1, stockQuantity: 0 });

before(async () => { await connectDatabase(); });
after(async () => {
  await Promise.all([ProductModel.collection, OrderModel.collection].map((c) => c.deleteMany({ tenantId: tid })));
  await SubscriptionModel.deleteMany({ ownerId });
  await TenantModel.collection.deleteMany({ ownerId });
  await disconnectDatabase();
});

it('untracked stock stays at zero and the product stays editable', () => inStore(async () => {
  const p = await products.createProduct({ name: 'Free stock', sku: 'F1', price: 5, trackInventory: false });
  await products.deductStockForOrder(tenantId, [{ productId: String(p._id), quantity: 2 }]);
  assert.equal((await products.updateProduct(String(p._id), { name: 'Renamed' })).stockQuantity, 0);
  await ProductModel.collection.updateOne({ _id: p._id as Types.ObjectId }, { $set: { stockQuantity: -3 } });
  assert.equal((await products.updateProduct(String(p._id), { name: 'Healed' })).stockQuantity, 0);
  await products.safeDeleteProduct(String(p._id));
}));

it('today revenue, setup step and stock counts are correct', () => inStore(async () => {
  assert.equal((await getTodaySummary()).setup[0]!.done, false);
  await OrderModel.collection.insertOne({ tenantId: tid, orderStatus: 'confirmed', paymentStatus: 'paid', paidAt: new Date(), createdAt: new Date(), pricing: { total: 500 } });
  assert.equal((await getTodaySummary()).revenueToday, 500);
  await ProductModel.insertMany(Array.from({ length: 55 }, (_, i) => row(i)));
  assert.equal((await products.getInventorySummary()).outOfStockCount, 55);
}));

it('admin changes keep paid time, start a trial and count every store', async () => {
  const end = new Date(Date.now() + 300 * 86_400_000);
  await SubscriptionModel.create({ ownerId, planId: 'pro', status: 'active', currentPeriodEnd: end });
  const kept = await admin.adminUpdateOwnerSubscription(String(ownerId), { planId: 'enterprise', status: 'active' });
  assert.equal(kept!.currentPeriodEnd!.getTime(), end.getTime());
  const trial = await admin.adminUpdateOwnerSubscription(String(ownerId), { planId: 'pro', status: 'trialing' });
  assert.equal(effectivePlanFromSubscription(trial), 'pro');
  await TenantModel.collection.insertMany(Array.from({ length: 205 }, (_, i) => ({ ownerId, slug: `p3-${i}`, domain: `p3-${i}.test`, nameLower: `p3-${i}`, status: 'active', createdAt: new Date() })));
  const overview = await admin.getPlatformAdminOverview();
  assert.ok(overview.metrics.totalStores >= 205);
  assert.equal(overview.stores.length, 200);
});

it('analytics uses the India day', () => {
  const report = buildStoreAnalyticsFromData(2, [{ _id: 1, orderNumber: 'x', customer: { fullName: 'a' }, items: [], pricing: { total: 1 }, orderStatus: 'confirmed', paymentStatus: 'paid', paymentMethod: 'cod', createdAt: new Date('2026-12-25T02:00:00+05:30') }], [], Date.parse('2026-12-25T12:00:00+05:30'));
  assert.equal(report.salesTrends.find((t) => t.orders)?.date, '2026-12-25');
});

it('a failing WhatsApp message does not skip the next one', async () => {
  const seen: string[] = [];
  await processMessages([{ id: '1', from: 'a', type: 'text' }, { id: '2', from: 'a', type: 'text' }], async (m) => {
    seen.push(m.id);
    if (m.id === '1') throw new Error('boom');
  });
  assert.deepEqual(seen, ['1', '2']);
});
