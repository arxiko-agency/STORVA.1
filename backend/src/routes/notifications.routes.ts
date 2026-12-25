import { Router } from 'express';
import { z } from 'zod';
import {
  deleteReadNotifications,
  getDeliveries,
  getNotifications,
  getPrefs,
  postMarkNotificationsRead,
  putPrefs,
} from '../controllers/notification.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { requireTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validateRequest';

const markReadSchema = z.object({
  ids: z.array(z.string().trim().min(1)).max(100).optional(),
});

const prefsSchema = z.object({
  newOrderInApp: z.boolean().optional(),
  orderAlerts: z.boolean().optional(),
  lowStockInApp: z.boolean().optional(),
  lowStockEmail: z.boolean().optional(),
  lowStockThreshold: z.coerce.number().int().min(0).max(10000).optional(),
  customerEmailUpdates: z.boolean().optional(),
});

const router = Router();

router.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);

router.get('/', getNotifications);
router.post('/read', validateRequest({ body: markReadSchema }), postMarkNotificationsRead);
router.delete('/read', deleteReadNotifications);
router.get('/preferences', getPrefs);
router.put('/preferences', validateRequest({ body: prefsSchema }), putPrefs);
router.get('/deliveries', getDeliveries);

export const notificationsRouter = router;
