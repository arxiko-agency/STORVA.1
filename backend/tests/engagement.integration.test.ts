import './helpers/reminderEnv';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Types } from 'mongoose';
import './helpers/requireTestDatabase';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import {
  CartModel,
  CartReminderContactModel,
  OrderModel,
  ProductModel,
  ReviewModel,
  SubscriptionModel,
  TenantModel,
  WebhookEventModel,
} from '../src/models';
import {
  sendDueCartReminders,
  setCartReminderConsent,
  unsubscribeCartReminders,
} from '../src/services/cartReminder.service';
import { processRazorpayWebhook } from '../src/services/payment.service';
import { hmacSha256Hex } from '../src/utils/razorpay';
import { moderateReview, submitReview } from '../src/services/review.service';

describe('Cart reminders and reviews (requires MongoDB)', () => {
  const slug = `engage-${Date.now()}`;
  const tenantId = new Types.ObjectId();
  const productId = new Types.ObjectId();
  const realFetch = globalThis.fetch;
  let emails = 0;
  const later = () => new Date(Date.now() + 2 * 3_600_000);

  const address = { line1: 'Line one', city: 'Kochi', state: 'Kerala', postalCode: '682001', country: 'India' };
  const order = (sessionKey: string, orderStatus: 'confirmed' | 'delivered', email: string) =>
    OrderModel.create({
      tenantId,
      orderNumber: `T-${new Types.ObjectId()}`,
      sessionKey,
      customer: { fullName: 'Test Buyer', email, phone: '9999999999' },
      shippingAddress: address,
      billingAddress: address,
      items: [{ productId, sku: 'S1', name: 'Item', unitPrice: 10, quantity: 1, lineTotal: 10 }],
      pricing: { subtotal: 10, shippingFee: 0, taxRate: 0, taxAmount: 0, total: 10 },
      orderStatus,
    });
  const cart = async (sessionKey: string, email: string) => {
    await CartModel.create({ tenantId, sessionKey, items: [{ productId, quantity: 1 }] });
    await setCartReminderConsent(slug, sessionKey, { consent: true, email });
  };

  before(async () => {
    await connectDatabase();
    await CartReminderContactModel.createIndexes();
    await ReviewModel.createIndexes();
    await TenantModel.create({
      _id: tenantId,
      name: slug,
      nameLower: slug,
      slug,
      domain: `${slug}.storva.online`,
      ownerEmail: 'owner@storva.test',
      settings: { cartReminderEnabled: true, cartReminderDelayHours: 1 },
    });
    await ProductModel.create({
      _id: productId,
      tenantId,
      name: 'Item',
      slug: 'item',
      sku: 'S1',
      skuLower: 's1',
      price: 10,
    });
    globalThis.fetch = (async () => {
      emails += 1;
      return new Response('{}', { status: 201 });
    }) as typeof fetch;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    for (const model of [CartModel, CartReminderContactModel, OrderModel, ProductModel, ReviewModel]) {
      await (model as typeof CartModel).deleteMany({ tenantId });
    }
    await TenantModel.deleteOne({ _id: tenantId });
    await disconnectDatabase();
  });

  it('sends a reminder once, and not again after unsubscribe', async () => {
    await cart('session-one', 'one@storva.test');
    await sendDueCartReminders(later());
    await sendDueCartReminders(later());
    assert.equal(emails, 1);

    const contact = await CartReminderContactModel.findOne({ tenantId, email: 'one@storva.test' });
    assert.ok(contact);
    assert.equal(await unsubscribeCartReminders(contact.token), true);
    const again = await setCartReminderConsent(slug, 'session-one', { consent: true, email: 'one@storva.test' });
    assert.equal(again.saved, false);
  });

  it('never sends after an order', async () => {
    emails = 0;
    await cart('session-two', 'two@storva.test');
    await order('another-device', 'confirmed', 'two@storva.test');
    await sendDueCartReminders(later());
    assert.equal(emails, 0);
  });

  it('activates a paid plan from the webhook alone', async () => {
    const ownerId = new Types.ObjectId();
    const rzOrder = `order_${ownerId}`;
    await SubscriptionModel.create({
      ownerId,
      planId: 'free',
      status: 'free',
      billingInterval: 'monthly',
      pendingPlanId: 'growth',
      pendingInterval: 'monthly',
      gatewayOrderId: rzOrder,
    });
    const body = Buffer.from(
      JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: `pay_${ownerId}`, order_id: rzOrder, amount: 24900 } } },
      }),
    );
    const signature = hmacSha256Hex(process.env['RAZORPAY_WEBHOOK_SECRET']!, body);
    const eventId = `evt_${ownerId}`;
    try {
      await processRazorpayWebhook(body, signature, eventId);
      const sub = await SubscriptionModel.findOne({ ownerId });
      assert.equal(sub?.status, 'active');
      assert.equal(sub?.planId, 'growth');
      assert.equal((await processRazorpayWebhook(body, signature, eventId)).status, 'duplicate');
    } finally {
      await SubscriptionModel.deleteOne({ ownerId });
      await WebhookEventModel.deleteOne({ eventId });
    }
  });

  it('accepts one moderated review per delivered purchase', async () => {
    const input = { productId: String(productId), rating: 5, text: 'Good product' };
    const pending = await order('session-rev', 'confirmed', 'rev@storva.test');
    await assert.rejects(submitReview(slug, String(pending._id), 'session-rev', null, input), { code: 'NOT_DELIVERED' });

    const done = await order('session-rev', 'delivered', 'rev@storva.test');
    await assert.rejects(submitReview(slug, String(done._id), 'someone-else', null, input), { code: 'ORDER_NOT_FOUND' });
    await assert.rejects(
      submitReview(slug, String(done._id), 'session-rev', null, { ...input, text: '<script>x</script>' }),
      { code: 'INVALID_REVIEW' },
    );
    const review = await submitReview(slug, String(done._id), 'session-rev', null, input);
    assert.equal(review.status, 'pending');
    await assert.rejects(submitReview(slug, String(done._id), 'session-rev', null, input), { code: 'REVIEW_EXISTS' });
    await assert.rejects(moderateReview(String(new Types.ObjectId()), review.id, 'approved'), { code: 'REVIEW_NOT_FOUND' });
    assert.equal((await moderateReview(String(tenantId), review.id, 'approved')).status, 'approved');
  });
});
