import { Router } from 'express';
import { z } from 'zod';
import { getCustomer, getCustomers, patchCustomer } from '../controllers/customer.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { strictRateLimiter } from '../middleware/rateLimiter';
import { requireTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validateRequest';

const listCustomersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  tag: z.string().trim().max(30).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const updateCustomerSchema = z.object({
  notes: z.string().trim().max(2000).optional(),
  tags: z.array(z.string().trim().min(1).max(30)).max(20).optional(),
});

const router = Router();

router.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);

router.get('/', validateRequest({ query: listCustomersQuerySchema }), getCustomers);
router.get('/:customerId', getCustomer);
router.patch(
  '/:customerId',
  strictRateLimiter,
  validateRequest({ body: updateCustomerSchema }),
  patchCustomer,
);

export const customersRouter = router;
