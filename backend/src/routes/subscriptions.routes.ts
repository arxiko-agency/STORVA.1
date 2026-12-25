import { Router } from 'express';
import { z } from 'zod';
import {
  getCurrentSubscription,
  getPlansList,
  postCancelSubscription,
  postChangePlan,
  postStartTrial,
  postSubscriptionCheckout,
  postVerifySubscription,
} from '../controllers/subscription.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { strictRateLimiter } from '../middleware/rateLimiter';
import { validateRequest } from '../middleware/validateRequest';

const router = Router();

router.get('/plans', getPlansList);

router.use(authenticate, authorizeRoles('store_owner', 'super_admin'));

router.get('/current', getCurrentSubscription);
router.post(
  '/trial',
  strictRateLimiter,
  validateRequest({
    body: z.object({ planId: z.enum(['growth', 'pro']) }),
  }),
  postStartTrial,
);
router.post(
  '/checkout',
  strictRateLimiter,
  validateRequest({
    body: z.object({
      planId: z.enum(['growth', 'pro', 'enterprise']),
      interval: z.enum(['monthly', 'yearly']),
    }),
  }),
  postSubscriptionCheckout,
);
router.post(
  '/verify',
  strictRateLimiter,
  validateRequest({
    body: z.object({
      razorpayOrderId: z.string().trim().min(5),
      razorpayPaymentId: z.string().trim().min(5),
      razorpaySignature: z.string().trim().min(10),
    }),
  }),
  postVerifySubscription,
);
router.post(
  '/change-plan',
  strictRateLimiter,
  validateRequest({
    body: z.object({
      planId: z.enum(['growth', 'pro', 'enterprise']),
      interval: z.enum(['monthly', 'yearly']),
    }),
  }),
  postChangePlan,
);
router.post('/cancel', strictRateLimiter, postCancelSubscription);

export const subscriptionsRouter = router;
