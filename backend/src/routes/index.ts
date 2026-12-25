import { Request, Response, Router } from 'express';
import { sendSuccess } from '../utils/apiResponse';
import { adminRouter } from './admin.routes';
import { aiRouter } from './ai.routes';
import { whatsappRouter } from './whatsapp.routes';
import { analyticsRouter } from './analytics.routes';
import { authRouter } from './auth.routes';
import { categoriesRouter } from './categories.routes';
import { couponsRouter } from './coupons.routes';
import { customersRouter } from './customers.routes';
import { healthRouter } from './health.routes';
import { notificationsRouter } from './notifications.routes';
import { ordersRouter } from './orders.routes';
import { productsRouter } from './products.routes';
import { reviewsRouter } from './reviews.routes';
import { storefrontRouter } from './storefront.routes';
import { storesRouter } from './stores.routes';
import { subscriptionsRouter } from './subscriptions.routes';
import { tenantsRouter } from './tenants.routes';
import { themesRouter } from './themes.routes';
import { uploadsRouter } from './uploads.routes';

const router = Router();

router.get('/', (_req: Request, res: Response) => {
  sendSuccess(res, {
    name: 'STORVA API',
    version: 'v1',
    endpoints: {
      health: '/api/v1/health',
      auth: '/api/v1/auth',
      stores: '/api/v1/stores',
      tenants: '/api/v1/tenants',
      categories: '/api/v1/categories',
      products: '/api/v1/products',
      orders: '/api/v1/orders',
      analytics: '/api/v1/analytics',
      notifications: '/api/v1/notifications',
      customers: '/api/v1/customers',
      coupons: '/api/v1/coupons',
      subscriptions: '/api/v1/subscriptions',
      admin: '/api/v1/admin',
      uploads: '/api/v1/uploads',
      themes: '/api/v1/themes',
      storefront: '/api/v1/storefront',
    },
  });
});

router.use('/health', healthRouter);
router.use('/ai', aiRouter);
router.use('/whatsapp', whatsappRouter);
router.use('/auth', authRouter);
router.use('/stores', storesRouter);
router.use('/tenants', tenantsRouter);
router.use('/categories', categoriesRouter);
router.use('/products', productsRouter);
router.use('/orders', ordersRouter);
router.use('/analytics', analyticsRouter);
router.use('/notifications', notificationsRouter);
router.use('/customers', customersRouter);
router.use('/coupons', couponsRouter);
router.use('/subscriptions', subscriptionsRouter);
router.use('/admin', adminRouter);
router.use('/uploads', uploadsRouter);
router.use('/themes', themesRouter);
router.use('/reviews', reviewsRouter);
router.use('/storefront', storefrontRouter);

export const apiV1Router = router;
