import { Router } from 'express';
import { z } from 'zod';
import {
  addProduct,
  changeProductInventory,
  changeProductStatus,
  editProduct,
  getInventoryAlerts,
  getProduct,
  getProducts,
  removeProduct,
} from '../controllers/product.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { requireTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validateRequest';

const productImageSchema = z.object({
  // Either an external http(s) link or a file from our own upload endpoint (a relative path).
  url: z
    .string()
    .trim()
    .refine(
      (v) =>
        /^\/uploads\/tenants\/[a-f0-9]{24}\/[A-Za-z0-9-]+\.(jpg|png|webp|gif)$/.test(v) ||
        (/^https?:\/\//i.test(v) && URL.canParse(v)),
      'Invalid image URL',
    ),
  alt: z.string().trim().max(160).optional(),
  isPrimary: z.boolean().optional(),
});

const createProductSchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(5000).optional(),
  sku: z.string().trim().min(1).max(64),
  price: z.number().min(0),
  salePrice: z.number().min(0).nullable().optional(),
  images: z.array(productImageSchema).max(12).optional(),
  categoryIds: z.array(z.string().trim()).max(20).optional(),
  stockQuantity: z.number().int().min(0).optional(),
  expectedStockQuantity: z.number().int().optional(),
  lowStockThreshold: z.number().int().min(0).optional(),
  trackInventory: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  isActive: z.boolean().optional(),
  status: z.enum(['draft', 'active', 'archived']).optional(),
});

const updateProductSchema = createProductSchema.partial();

const statusSchema = z
  .object({
    isActive: z.boolean().optional(),
    status: z.enum(['draft', 'active', 'archived']).optional(),
  })
  .refine((d) => d.isActive !== undefined || d.status !== undefined, {
    message: 'Provide isActive or status',
  });

const inventorySchema = z
  .object({
    stockQuantity: z.number().int().min(0).optional(),
    lowStockThreshold: z.number().int().min(0).optional(),
    trackInventory: z.boolean().optional(),
    isAvailable: z.boolean().optional(),
  })
  .refine(
    (d) =>
      d.stockQuantity !== undefined ||
      d.lowStockThreshold !== undefined ||
      d.trackInventory !== undefined ||
      d.isAvailable !== undefined,
    { message: 'Provide at least one inventory field' },
  );

const listQuerySchema = z.object({
  categoryId: z.string().trim().optional(),
  status: z.enum(['draft', 'active', 'archived']).optional(),
  stockStatus: z.enum(['in_stock', 'low_stock', 'out_of_stock']).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const router = Router();

router.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);

router.get('/', validateRequest({ query: listQuerySchema }), getProducts);
router.get('/inventory-summary', getInventoryAlerts);
router.get('/:productId', getProduct);
router.post('/', validateRequest({ body: createProductSchema }), addProduct);
router.patch('/:productId', validateRequest({ body: updateProductSchema }), editProduct);
router.patch('/:productId/status', validateRequest({ body: statusSchema }), changeProductStatus);
router.patch(
  '/:productId/inventory',
  validateRequest({ body: inventorySchema }),
  changeProductInventory,
);
router.delete('/:productId', removeProduct);

export const productsRouter = router;
