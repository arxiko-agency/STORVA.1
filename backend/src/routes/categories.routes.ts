import { Router } from 'express';
import { z } from 'zod';
import {
  addCategory,
  editCategory,
  getCategories,
  removeCategory,
} from '../controllers/category.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { requireTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validateRequest';

const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  imageUrl: z.string().trim().url('Invalid image URL').regex(/^https?:\/\//i, 'URL must start with http:// or https://').or(z.literal('')).optional(),
  description: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

const updateCategorySchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  imageUrl: z.string().trim().url('Invalid image URL').regex(/^https?:\/\//i, 'URL must start with http:// or https://').nullable().or(z.literal('')).optional(),
  description: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

const router = Router();

router.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);

router.get('/', getCategories);
router.post('/', validateRequest({ body: createCategorySchema }), addCategory);
router.patch('/:categoryId', validateRequest({ body: updateCategorySchema }), editCategory);
router.delete('/:categoryId', removeCategory);

export const categoriesRouter = router;
