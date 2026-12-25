import mongoose, { Types } from 'mongoose';
import { OrderModel } from '../models';
import { AppError } from '../utils/AppError';

/** Per shopper and per store. Cancelled orders count, so cancel-and-reorder cannot reset it. */
export const MAX_ORDERS_PER_SHOPPER_PER_DAY = 10;
export const MAX_UNPAID_ONLINE_ORDERS_PER_SHOPPER = 3;

/**
 * Limits fake orders. A shopper is matched by email, phone or cart session, so
 * changing only one of them does not start a new allowance.
 */
export async function assertShopperOrderAllowed(
  tenantId: Types.ObjectId,
  sessionKey: string,
  customer: { email: string; phone: string },
  paysOnline: boolean,
): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;

  const same: Array<Record<string, unknown>> = [
    { sessionKey },
    { 'customer.email': customer.email.trim().toLowerCase() },
  ];
  // The last 10 digits, ignoring spaces, dashes and the +91 prefix.
  const digits = customer.phone.replace(/\D/g, '').slice(-10);
  if (digits.length >= 7) {
    same.push({ 'customer.phone': new RegExp(`${digits.split('').join('\\D*')}\\D*$`) });
  }

  const [today, unpaid] = await Promise.all([
    OrderModel.countDocuments({
      tenantId,
      createdAt: { $gte: new Date(Date.now() - 86_400_000) },
      $or: same,
    }),
    paysOnline
      ? OrderModel.countDocuments({
          tenantId,
          orderStatus: 'pending',
          paymentMethod: { $in: ['online', 'upi'] },
          paymentStatus: { $in: ['pending', 'failed'] },
          $or: same,
        })
      : Promise.resolve(0),
  ]);

  if (unpaid >= MAX_UNPAID_ONLINE_ORDERS_PER_SHOPPER) {
    throw new AppError(
      'You have unpaid orders at this store. Pay or cancel one before placing another.',
      429,
      'TOO_MANY_UNPAID_ORDERS',
    );
  }
  if (today >= MAX_ORDERS_PER_SHOPPER_PER_DAY) {
    throw new AppError(
      'Too many orders in the last 24 hours. Please contact the store.',
      429,
      'ORDER_RATE_LIMITED',
    );
  }
}
