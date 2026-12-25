import { Router } from 'express';
import { z } from 'zod';
import {
  addCartItem,
  deleteCartItem,
  emptyCart,
  fetchCart,
  patchCartItem,
} from '../controllers/cart.controller';
import {
  getMyReviews,
  postReview,
  putReminderConsent,
  unsubscribeReminder,
} from '../controllers/engagement.controller';
import { quoteCheckout, submitOrder } from '../controllers/checkout.controller';
import { validateStorefrontCoupon } from '../controllers/coupon.controller';
import { cancelCustomerOrder, getCustomerInvoice, getCustomerOrders } from '../controllers/order.controller';
import {
  createGatewayOrder,
  failGatewayPayment,
  verifyGatewayPayment,
} from '../controllers/payment.controller';
import {
  getStorefrontByHost,
  getStorefrontBySlug,
  getStorefrontProduct,
} from '../controllers/storefront.controller';
import { couponQuoteRateLimiter, orderPlacementRateLimiter, paymentRateLimiter, shoppingRateLimiter } from '../middleware/rateLimiter';
import { validateRequest } from '../middleware/validateRequest';
import { AppError } from '../utils/AppError';
import { normalizeState } from '../utils/indianStates';
import { extractSlugFromHost } from '../utils/storeDomain';

const storefrontQuerySchema = z.object({
  categoryId: z.string().trim().optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(48).optional(),
});

const addCartItemSchema = z.object({
  productId: z.string().trim().min(1),
  quantity: z.number().int().min(1).max(99).default(1),
});

const updateCartItemSchema = z.object({
  quantity: z.number().int().min(0).max(99),
});

const stateSchema = z.string().trim().transform((value, ctx) => {
  const state = normalizeState(value);
  if (state) return state;
  ctx.addIssue({ code: 'custom', message: 'Select a valid Indian state or union territory' });
  return z.NEVER;
});

const addressSchema = z.object({
  line1: z.string().trim().min(3).max(240),
  line2: z.string().trim().max(240).optional(),
  city: z.string().trim().min(2).max(80),
  state: stateSchema,
  postalCode: z.string().trim().min(4).max(20),
  country: z.string().trim().min(2).max(80).default('India'),
});

const placeOrderSchema = z
  .object({
    customer: z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      phone: z
        .string()
        .trim()
        .min(7, 'Phone number is required')
        .max(20)
        .regex(/^[0-9+\-\s()]+$/, 'Invalid phone number'),
    }),
    shippingAddress: addressSchema,
    sameAsShipping: z.boolean().default(true),
    billingAddress: addressSchema.optional(),
    paymentMethod: z.enum(['cod', 'online', 'upi']).default('cod'),
    shippingMethodId: z.string().trim().max(60).optional(),
    couponCode: z.string().trim().max(40).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((data) => data.sameAsShipping || Boolean(data.billingAddress), {
    message: 'Billing address is required when billing differs from shipping',
    path: ['billingAddress'],
  });

const router = Router();

// On <store>.storva.online, path-based routes may only address that same store.
router.param('slug', (req, _res, next, slug: string) => {
  const hostSlug = extractSlugFromHost(req.header('host'));
  if (hostSlug && hostSlug !== slug.trim().toLowerCase()) {
    next(new AppError('Store does not match this domain', 403, 'TENANT_MISMATCH'));
    return;
  }
  next();
});

// One-click unsubscribe link from cart reminder emails.
router.get('/reminders/unsubscribe/:token', unsubscribeReminder);
router.post(
  '/:slug/cart/reminder-consent',
  shoppingRateLimiter,
  validateRequest({
    body: z.object({
      consent: z.boolean(),
      email: z.string().trim().email().max(200).optional(),
      onStoreHost: z.boolean().optional(),
    }),
  }),
  putReminderConsent,
);

// Reviews from verified buyers
router.get('/:slug/reviews/mine', getMyReviews);
router.post(
  '/:slug/orders/:orderId/reviews',
  shoppingRateLimiter,
  validateRequest({
    body: z.object({
      productId: z.string().trim().min(1),
      rating: z.number().int().min(1).max(5),
      text: z.string().trim().min(3).max(1000),
    }),
  }),
  postReview,
);

router.get(
  '/resolve/by-host',
  validateRequest({ query: storefrontQuerySchema }),
  getStorefrontByHost,
);
router.get('/:slug', validateRequest({ query: storefrontQuerySchema }), getStorefrontBySlug);
router.get('/:slug/products/:productSlug', getStorefrontProduct);

// Storefront Shopping Cart (isolated by store slug + x-cart-session)
router.get('/:slug/cart', fetchCart);
router.post('/:slug/cart/items', validateRequest({ body: addCartItemSchema }), addCartItem);
router.patch(
  '/:slug/cart/items/:productId',
  validateRequest({ body: updateCartItemSchema }),
  patchCartItem,
);
router.delete('/:slug/cart/items/:productId', deleteCartItem);
router.delete('/:slug/cart', emptyCart);

// Storefront Customer Checkout & Coupons
router.post(
  '/:slug/coupons/validate',
  shoppingRateLimiter,
  validateRequest({
    body: z.object({
      code: z.string().trim().min(2).max(40),
      subtotal: z.coerce.number().min(0),
    }),
  }),
  validateStorefrontCoupon,
);
router.post('/:slug/checkout/quote', couponQuoteRateLimiter, quoteCheckout);
router.post(
  '/:slug/checkout',
  shoppingRateLimiter,
  orderPlacementRateLimiter,
  validateRequest({ body: placeOrderSchema }),
  submitOrder,
);

// Storefront Customer Order History & Self-Cancellation
router.get('/:slug/orders', getCustomerOrders);
router.get('/:slug/orders/:orderId/invoice', getCustomerInvoice);
router.post(
  '/:slug/orders/:orderId/cancel',
  shoppingRateLimiter,
  validateRequest({
    body: z.object({ reason: z.string().trim().max(300).optional() }).optional(),
  }),
  cancelCustomerOrder,
);

// Storefront Razorpay Payment Order & Verification
router.post('/:slug/orders/:orderId/pay/create', paymentRateLimiter, createGatewayOrder);
router.post(
  '/:slug/orders/:orderId/pay/verify',
  paymentRateLimiter,
  validateRequest({
    body: z.object({
      razorpayOrderId: z.string().trim().min(5),
      razorpayPaymentId: z.string().trim().min(5),
      razorpaySignature: z.string().trim().min(10),
    }),
  }),
  verifyGatewayPayment,
);
router.post(
  '/:slug/orders/:orderId/pay/fail',
  paymentRateLimiter,
  validateRequest({
    body: z
      .object({
        reason: z.string().trim().max(300).optional(),
        cancelled: z.boolean().optional(),
      })
      .optional(),
  }),
  failGatewayPayment,
);

export const storefrontRouter = router;
