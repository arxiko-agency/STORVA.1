import crypto from 'crypto';
import { Types } from 'mongoose';
import { env } from '../config/env';
import { CartModel, CartReminderContactModel, ITenant, OrderModel, TenantModel } from '../models';
import { AppError } from '../utils/AppError';
import { escapeHtml, isEmailConfigured, sendTransactionalEmail } from '../utils/email';
import { buildStoreDomain } from '../utils/storeDomain';
import { hydrateCart, resolveActiveStoreForShop, validateSessionKey } from './cart.service';

export const DEFAULT_REMINDER_DELAY_HOURS = 4;
/** Carts idle longer than this are never reminded (e.g. when a merchant first switches it on). */
const MAX_CART_IDLE_MS = 7 * 86_400_000;
/** At most one reminder per email per store in this window, so nobody can be flooded. */
const EMAIL_COOLDOWN_MS = 24 * 3_600_000;

export function cartRemindersAvailable(store: ITenant): boolean {
  return Boolean(store.settings?.cartReminderEnabled) && isEmailConfigured() && Boolean(env.APP_URL);
}

let indexes: Promise<unknown> | null = null;
/** Production has autoIndex off, and the unique indexes are needed for correctness. */
function ensureIndexes(): Promise<unknown> {
  indexes ??= CartReminderContactModel.createIndexes().catch((err: unknown) => {
    indexes = null;
    throw err;
  });
  return indexes;
}

/** Records or withdraws the shopper's consent for their current cart. */
export async function setCartReminderConsent(
  slug: string,
  sessionKey: string,
  input: { consent: boolean; email?: string; onStoreHost?: boolean },
): Promise<{ saved: boolean }> {
  const store = await resolveActiveStoreForShop(slug);
  const validKey = validateSessionKey(sessionKey);
  const tenantId = new Types.ObjectId(String(store._id));
  const filter = { tenantId, sessionKey: validKey };

  if (!input.consent) {
    await CartModel.updateOne(filter, {
      $set: { 'reminder.email': null, 'reminder.consentAt': null },
    }).exec();
    return { saved: false };
  }

  if (!cartRemindersAvailable(store)) {
    throw new AppError('Cart reminders are not available for this store', 400, 'REMINDERS_DISABLED');
  }
  const email = input.email?.trim().toLowerCase();
  if (!email) throw new AppError('Email is required', 400, 'VALIDATION_ERROR');

  const cart = await CartModel.findOne(filter).exec();
  if (!cart || cart.items.length === 0) {
    throw new AppError('Your cart is empty', 400, 'EMPTY_CART');
  }

  await ensureIndexes();
  const contact = await CartReminderContactModel.findOneAndUpdate(
    { tenantId, email },
    { $setOnInsert: { token: crypto.randomBytes(24).toString('hex') } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  ).exec();
  // An unsubscribe is permanent: anyone can type an address, so ticking the box cannot undo it.
  if (contact?.optedOutAt) return { saved: false };

  await CartModel.updateOne(filter, {
    $set: {
      'reminder.email': email,
      'reminder.consentAt': new Date(),
      'reminder.onStoreHost': Boolean(input.onStoreHost),
    },
  }).exec();
  return { saved: true };
}

export async function unsubscribeCartReminders(token: string): Promise<boolean> {
  if (!/^[a-f0-9]{48}$/.test(token)) return false;
  const contact = await CartReminderContactModel.findOne({ token }).exec();
  if (!contact) return false;
  contact.optedOutAt ??= new Date();
  await contact.save();
  await CartModel.updateMany(
    { tenantId: contact.tenantId, 'reminder.email': contact.email },
    { $set: { 'reminder.email': null, 'reminder.consentAt': null } },
  ).exec();
  return true;
}

/**
 * Sends due reminders. Each cart is claimed atomically before anything is sent, so a reminder
 * is never sent twice, even with several server instances. A failed send is not retried.
 */
export async function sendDueCartReminders(now = new Date()): Promise<number> {
  if (!isEmailConfigured() || !env.APP_URL) return 0;
  const appUrl = env.APP_URL.replace(/\/+$/, '');
  const stores = await TenantModel.find({
    status: 'active',
    'settings.cartReminderEnabled': true,
  }).exec();
  let sent = 0;

  for (const store of stores) {
    const tenantId = new Types.ObjectId(String(store._id));
    const delayHours = store.settings?.cartReminderDelayHours ?? DEFAULT_REMINDER_DELAY_HOURS;
    const due = {
      tenantId,
      'reminder.consentAt': { $ne: null },
      'reminder.handledAt': null,
      'items.0': { $exists: true },
      updatedAt: {
        $lte: new Date(now.getTime() - delayHours * 3_600_000),
        $gte: new Date(now.getTime() - MAX_CART_IDLE_MS),
      },
    };
    const candidates = await CartModel.find(due).select('_id').limit(100).lean().exec();

    for (const candidate of candidates) {
      try {
        const cart = await CartModel.findOneAndUpdate(
          { ...due, _id: candidate._id },
          { $set: { 'reminder.handledAt': now } },
          { returnDocument: 'after', timestamps: false },
        ).exec();
        const email = cart?.reminder?.email;
        if (!cart || !email) continue;

        const ordered = await OrderModel.exists({
          tenantId,
          $or: [{ sessionKey: cart.sessionKey }, { 'customer.email': email }],
          createdAt: { $gte: cart.createdAt },
        });
        if (ordered) continue;

        const hydrated = await hydrateCart(store, cart);
        if (hydrated.items.length === 0) continue;

        const contact = await CartReminderContactModel.findOneAndUpdate(
          {
            tenantId,
            email,
            optedOutAt: null,
            $or: [
              { lastSentAt: null },
              { lastSentAt: { $lt: new Date(now.getTime() - EMAIL_COOLDOWN_MS) } },
            ],
          },
          { $set: { lastSentAt: now } },
          { returnDocument: 'after' },
        ).exec();
        if (!contact) continue;

        const link = cart.reminder?.onStoreHost
          ? `${buildStoreDomain(store.slug).storeUrl}/checkout`
          : `${appUrl}/shop/${store.slug}/checkout`;
        const stop = `${appUrl}/api/v1/storefront/reminders/unsubscribe/${contact.token}`;
        const storeName = store.name.replace(/[\r\n]+/g, ' ');
        const names = hydrated.items.map((i) => i.name);
        await sendTransactionalEmail({
          to: email,
          subject: `You left items in your cart at ${storeName}`,
          text: `Your cart at ${storeName} is still waiting:\n\n${names.map((n) => `- ${n}`).join('\n')}\n\nFinish your order (on the same device and browser): ${link}\n\nYou received this because you asked for a reminder at checkout.\nStop these emails: ${stop}`,
          html: `<div style="font-family:Arial,sans-serif;max-width:560px"><p>Your cart at <strong>${escapeHtml(storeName)}</strong> is still waiting:</p><ul>${names.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul><p><a href="${escapeHtml(link)}">Finish your order</a> (on the same device and browser).</p><p style="color:#666;font-size:12px">You received this because you asked for a reminder at checkout. <a href="${escapeHtml(stop)}">Unsubscribe</a></p></div>`,
        });
        sent += 1;
      } catch (err) {
        console.error('[STORVA API] Cart reminder failed:', err instanceof Error ? err.message : err);
      }
    }
  }
  return sent;
}
