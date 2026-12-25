import assert from 'node:assert/strict';
import { after, before, it } from 'node:test';
import { Types } from 'mongoose';
import './helpers/requireTestDatabase';
import { env } from '../src/config/env';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { ProductModel, SubscriptionModel, TenantModel } from '../src/models';
import { adminUpdateOwnerSubscription } from '../src/services/admin.service';
import { processRazorpayWebhook } from '../src/services/payment.service';
import { deductStockForOrder, createProduct, updateProduct } from '../src/services/product.service';
import { updateStore } from '../src/services/tenant.service';
import { effectivePlanFromSubscription } from '../src/utils/plans';
import { hmacSha256Hex } from '../src/utils/razorpay';
import { runWithTenantContext } from '../src/utils/tenantContext';

const ownerId = new Types.ObjectId();
const run = String(ownerId);
let tenantId = '';
const paid = () => ({ planId: 'pro' as const, status: 'active' as const, currentPeriodEnd: new Date(Date.now() + 100 * 86_400_000), gatewayPaymentId: `pay_${run}` });
const current = async () => effectivePlanFromSubscription(await SubscriptionModel.findOne({ ownerId }).lean());

before(async () => {
  await connectDatabase();
  const store = await TenantModel.create({ ownerId, name: `P4 ${run}`, nameLower: `p4 ${run}`, slug: `p4-${run}`, domain: `p4-${run}.test`, ownerEmail: 'o@x.com', logoUrl: 'https://x.com/a.png', contactEmail: 'c@x.com', contactPhone: '999', status: 'active' });
  tenantId = String(store._id);
});
after(async () => {
  await ProductModel.collection.deleteMany({ tenantId: new Types.ObjectId(tenantId) });
  await SubscriptionModel.deleteMany({ ownerId });
  await TenantModel.deleteOne({ _id: tenantId });
  await disconnectDatabase();
});

it('saves cleared store fields as null', async () => {
  const saved = await updateStore(tenantId, { userId: run, role: 'store_owner' }, { logoUrl: '', contactEmail: '', contactPhone: '' });
  assert.deepEqual([saved.logoUrl, saved.contactEmail, saved.contactPhone], [null, null, null]);
});

it('keeps paid time on cancel, ends it at once on an admin refund', async () => {
  await SubscriptionModel.create({ ownerId, ...paid() });
  await adminUpdateOwnerSubscription(run, { planId: 'pro', status: 'cancelled' });
  assert.equal(await current(), 'pro');
  await adminUpdateOwnerSubscription(run, { planId: 'free', status: 'expired', refunded: true });
  assert.equal(await current(), 'free');
});

it('ends paid access when Razorpay reports a subscription refund', async () => {
  await SubscriptionModel.updateOne({ ownerId }, paid());
  (env as { RAZORPAY_WEBHOOK_SECRET?: string }).RAZORPAY_WEBHOOK_SECRET ??= 'testwebhooksecret123';
  const send = (event: string, status: string) => {
    const raw = Buffer.from(JSON.stringify({ event, payload: { refund: { entity: { id: `rf_${run}`, payment_id: `pay_${run}`, amount: 100, status } } } }));
    return processRazorpayWebhook(raw, hmacSha256Hex(env.RAZORPAY_WEBHOOK_SECRET!, raw), `${run}-${event}`);
  };
  await send('refund.failed', 'failed');
  assert.equal(await current(), 'pro');
  await send('refund.processed', 'processed');
  assert.equal(await current(), 'free');
});

it('rejects a stock edit made against old stock', () =>
  runWithTenantContext({ tenantId, tenantSlug: `p4-${run}` }, async () => {
    const p = await createProduct({ name: 'Tea', sku: 'T4', price: 5, stockQuantity: 10 });
    const id = String(p._id);
    await deductStockForOrder(tenantId, [{ productId: id, quantity: 3 }]);
    await assert.rejects(updateProduct(id, { stockQuantity: 20, expectedStockQuantity: 10 }), { code: 'STOCK_CHANGED' });
    assert.equal((await updateProduct(id, { stockQuantity: 20, expectedStockQuantity: 7 })).stockQuantity, 20);
  }));
