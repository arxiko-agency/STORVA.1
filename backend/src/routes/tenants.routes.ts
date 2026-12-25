import { Router } from 'express';
import { z } from 'zod';
import { getCurrentTenant, registerTenant } from '../controllers/tenant.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { strictRateLimiter } from '../middleware/rateLimiter';
import { requireTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validateRequest';

const createTenantBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(63)
    .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, 'Invalid store slug'),
  plan: z.enum(['free', 'starter', 'pro', 'enterprise']).optional(),
});

const router = Router();

router.post(
  '/',
  authenticate,
  authorizeRoles('store_owner', 'super_admin'),
  strictRateLimiter,
  validateRequest({ body: createTenantBodySchema }),
  registerTenant,
);
router.get(
  '/current',
  authenticate,
  authorizeRoles('store_owner', 'super_admin'),
  requireTenantContext,
  getCurrentTenant,
);

export const tenantsRouter = router;
