import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Types } from 'mongoose';
import './helpers/requireTestDatabase';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { OrderModel, SubscriptionModel, UserModel } from '../src/models';
import { refundOrder } from '../src/services/payment.service';
import { sendPlanExpiryReminders } from '../src/services/subscriptionReminder.service';
import { runWithTenantContext } from '../src/utils/tenantContext';

describe('Partial refunds and plan expiry reminders (real database)', () => {
  const tenantId = new Types.ObjectId();
  const actor = { userId: String(new Types.ObjectId()), role: 'store_owner' as const };
  const ownerEmail = `rem-${Date.now()}@storva.test`;
  let ownerId: Types.ObjectId;

  before(async () => {
    await connectDatabase();
    const user = await UserModel.create({
      fullName: 'Rem Owner', email: ownerEmail, passwordHash: 'x'.repeat(60), role: 'store_owner', status: 'active',
    });
    ownerId = user._id as Types.ObjectId;
  });

  after(async () => {
    await OrderModel.collection.deleteMany({ tenantId });
    await SubscriptionModel.deleteMany({ ownerId });
    await UserModel.deleteOne({ _id: ownerId });
    await disconnectDatabase();
  });

  async function paidOrder(gatewayPaymentId: string | null) {
    const id = new Types.ObjectId();
    const addr = { line1: '1 St', city: 'Kochi', state: 'Kerala', postalCode: '682001', country: 'India' };
    await OrderModel.collection.insertOne({
      _id: id, tenantId, orderNumber: `R-${id}`, paymentMethod: gatewayPaymentId ? 'online' : 'cod',
      paymentStatus: 'paid', orderStatus: 'delivered', gatewayPaymentId, items: [],
      customer: { fullName: 'C', email: 'c@storva.test', phone: '9000000000' },
      pricing: { total: 500, subtotal: 500, taxAmount: 0, taxRate: 0, shippingFee: 0, discountAmount: 0 }, statusHistory: [], __v: 0,
      billingAddress: addr, shippingAddress: addr, sessionKey: 'sess-it',
      createdAt: new Date(), updatedAt: new Date(),
    });
    return String(id);
  }
  const refund = (id: string, amount?: number) =>
    runWithTenantContext({ tenantId: String(tenantId), tenantSlug: 'x' }, () => refundOrder(id, { amount }, actor));

  for (const [label, payment] of [['online', 'pay_it_1'], ['COD', null]] as const) {
    it(`${label}: keeps the order paid until the full amount is refunded`, async () => {
      const id = await paidOrder(payment);
      let order = await refund(id, 200);
      assert.equal(order.paymentStatus, 'paid');
      assert.equal(order.orderStatus, 'delivered');
      assert.equal(order.refundedAmount, 200);
      await assert.rejects(refund(id, 300.01), /cannot exceed/);
      order = await refund(id);
      assert.equal(order.refundedAmount, 500);
      assert.equal(order.paymentStatus, 'refunded');
      assert.equal(order.orderStatus, 'refunded');
      await assert.rejects(refund(id, 1), /already been refunded/);
    });
  }

  it('sends the 7 day and 1 day emails once each, and retries a failed send', async () => {
    const now = new Date();
    const day = 86_400_000;
    await SubscriptionModel.create({
      ownerId, planId: 'pro', status: 'active', currentPeriodEnd: new Date(now.getTime() + 6.5 * day),
    });
    const mails: string[] = [];
    const ok = async (m: { to: string; subject: string }) => { if (m.to === ownerEmail) mails.push(m.subject); return {}; };
    const fail = async () => { throw new Error('down'); };
    await sendPlanExpiryReminders(now, fail, true);
    await sendPlanExpiryReminders(now, ok, true);
    await sendPlanExpiryReminders(now, ok, true);
    assert.equal(mails.length, 1);
    const later = new Date(now.getTime() + 6 * day);
    await sendPlanExpiryReminders(later, ok, true);
    await sendPlanExpiryReminders(later, ok, true);
    assert.equal(mails.length, 2);
  });
});
