import { Router } from 'express';
import { z } from 'zod';
import {
  getCoupons,
  patchCoupon,
  patchCouponStatus,
  postCoupon,
  removeCoupon,
} from '../controllers/coupon.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { strictRateLimiter } from '../middleware/rateLimiter';
import { requireTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validateRequest';

const createCouponSchema = z.object({
  code: z.string().trim().min(2).max(40),
  discountType: z.enum(['percent', 'fixed']),
  discountValue: z.coerce.number().positive(),
  minOrderAmount: z.coerce.number().min(0).optional(),
  maxDiscountAmount: z.coerce.number().positive().nullable().optional(),
  usageLimit: z.coerce.number().int().min(1).nullable().optional(),
  isActive: z.boolean().optional(),
  expiresAt: z.string().trim().nullable().optional(),
  description: z.string().trim().max(240).optional(),
});

const updateCouponSchema = createCouponSchema.partial();

const toggleStatusSchema = z.object({
  isActive: z.boolean(),
});

const router = Router();

router.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);

router.get('/', getCoupons);
router.post('/', strictRateLimiter, validateRequest({ body: createCouponSchema }), postCoupon);
router.patch('/:couponId', strictRateLimiter, validateRequest({ body: updateCouponSchema }), patchCoupon);
router.patch(
  '/:couponId/status',
  strictRateLimiter,
  validateRequest({ body: toggleStatusSchema }),
  patchCouponStatus,
);
router.delete('/:couponId', strictRateLimiter, removeCoupon);

export const couponsRouter = router;
