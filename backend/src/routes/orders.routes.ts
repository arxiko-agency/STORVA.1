import { Router } from 'express';
import { z } from 'zod';
import { getOrder, getOrders, getStoreInvoice, patchOrderStatus } from '../controllers/order.controller';
import { patchOrderPaymentStatus, postOrderRefund } from '../controllers/payment.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { strictRateLimiter } from '../middleware/rateLimiter';
import { requireTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validateRequest';

const listOrdersQuerySchema = z.object({
  status: z
    .enum(['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'])
    .optional(),
  paymentStatus: z.enum(['pending', 'paid', 'failed', 'refunded']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const updateOrderStatusSchema = z.object({
  status: z.enum([
    'pending',
    'confirmed',
    'processing',
    'shipped',
    'delivered',
    'cancelled',
    'refunded',
  ]),
  note: z.string().trim().max(300).optional(),
  courier: z.string().trim().max(80).optional(),
  trackingNumber: z.string().trim().max(120).optional(),
  trackingUrl: z.string().trim().url('Invalid tracking URL').regex(/^https?:\/\//i, 'URL must start with http:// or https://').or(z.literal('')).optional(),
});

const updatePaymentStatusSchema = z.object({
  paymentStatus: z.enum(['pending', 'paid', 'failed', 'refunded']),
  note: z.string().trim().max(300).optional(),
});

const refundOrderSchema = z.object({
  amount: z.coerce.number().positive().optional(),
  reason: z.string().trim().max(300).optional(),
});

const router = Router();

router.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);

router.get('/', validateRequest({ query: listOrdersQuerySchema }), getOrders);
router.get('/:orderId', getOrder);
router.get('/:orderId/invoice', getStoreInvoice);
router.patch('/:orderId/status', validateRequest({ body: updateOrderStatusSchema }), patchOrderStatus);
router.patch(
  '/:orderId/payment-status',
  strictRateLimiter,
  validateRequest({ body: updatePaymentStatusSchema }),
  patchOrderPaymentStatus,
);
router.post(
  '/:orderId/refund',
  strictRateLimiter,
  validateRequest({ body: refundOrderSchema }),
  postOrderRefund,
);

export const ordersRouter = router;
