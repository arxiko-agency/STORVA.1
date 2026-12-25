import { Router } from 'express';
import { z } from 'zod';
import {
  getAdminOverview,
  patchAdminStoreStatus,
  patchAdminSubscription,
} from '../controllers/admin.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { strictRateLimiter } from '../middleware/rateLimiter';
import { validateRequest } from '../middleware/validateRequest';

const router = Router();

router.use(authenticate, authorizeRoles('super_admin'));

router.get('/overview', getAdminOverview);
router.patch(
  '/stores/:storeId/status',
  strictRateLimiter,
  validateRequest({
    body: z.object({
      status: z.enum(['trial', 'active', 'inactive', 'suspended']),
    }),
  }),
  patchAdminStoreStatus,
);
router.patch(
  '/subscriptions/:ownerId',
  strictRateLimiter,
  validateRequest({
    body: z.object({
      planId: z.enum(['free', 'growth', 'pro', 'enterprise']),
      status: z.enum(['free', 'trialing', 'active', 'past_due', 'cancelled', 'expired']),
      currentPeriodEnd: z.string().trim().nullable().optional(),
      refunded: z.boolean().optional(),
    }),
  }),
  patchAdminSubscription,
);

export const adminRouter = router;
