import { Router } from 'express';
import { z } from 'zod';
import { getAnalyticsDashboard } from '../controllers/analytics.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { requireTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validateRequest';

import { sendSuccess } from '../utils/apiResponse';
import { getTodaySummary } from '../services/today.service';

const router = Router();

router.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);

router.get('/today', (_req, res, next) => {
  getTodaySummary()
    .then((data) => sendSuccess(res, data))
    .catch(next);
});

router.get(
  '/',
  validateRequest({
    query: z
      .object({
        days: z.coerce.number().int().min(1).max(365).optional(),
        granularity: z.enum(['daily', 'weekly', 'monthly']).optional(),
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid from date').optional(),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid to date').optional(),
      })
      .refine((q) => !q.from || !q.to || q.from <= q.to, {
        message: 'Start date must be before or equal to end date',
      }),
  }),
  getAnalyticsDashboard,
);

export const analyticsRouter = router;
