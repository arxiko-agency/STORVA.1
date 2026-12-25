import { Router } from 'express';
import { z } from 'zod';
import {
  changeStoreStatus,
  checkAvailability,
  editStore,
  getAllStores,
  getMyStores,
  getStoreById,
  registerTenant,
} from '../controllers/tenant.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { strictRateLimiter } from '../middleware/rateLimiter';
import { validateRequest } from '../middleware/validateRequest';
import { normalizeState } from '../utils/indianStates';
import { GST_RATES } from '../utils/pricing';

const slugFieldSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Domain identifier must be at least 3 characters')
  .max(63, 'Domain identifier must be at most 63 characters')
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
    'Use lowercase letters, numbers, and hyphens (cannot start or end with a hyphen)',
  );

const stateSchema = z.string().trim().transform((value, ctx) => {
  const state = normalizeState(value);
  if (state) return state;
  ctx.addIssue({ code: 'custom', message: 'Select a valid Indian state or union territory' });
  return z.NEVER;
});

const settingsSchema = z
  .object({
    timezone: z.string().trim().min(2).max(60).optional(),
    currency: z.string().trim().length(3).optional(),
    legalBusinessName: z.string().trim().max(160).nullable().optional(),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^$|^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Invalid GSTIN format')
      .nullable()
      .optional(),
    addressLine1: z.string().trim().max(240).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    state: z.literal('').or(stateSchema).nullable().optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    country: z.string().trim().max(80).nullable().optional(),
    showPhone: z.boolean().optional(),
    whatsappNumber: z
      .string()
      .trim()
      .transform((v) => v.replace(/[\s()+-]/g, ''))
      .pipe(z.string().regex(/^$|^[0-9]{10,15}$/, 'Invalid WhatsApp number'))
      .nullable()
      .optional(),
    showAddress: z.boolean().optional(),
    shippingFee: z.coerce.number().min(0).max(100000).optional(),
    freeShippingAbove: z.coerce.number().min(0).max(10000000).nullable().optional(),
    shippingZones: z
      .array(
        z.object({
          state: stateSchema,
          rate: z.coerce.number().min(0).max(100000).nullable().default(null),
          cod: z.boolean().default(true),
          deliver: z.boolean().default(true),
        }),
      )
      .max(40)
      .optional(),
    shippingMethods: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(60),
          name: z.string().trim().min(1).max(80),
          rate: z.coerce.number().min(0).max(100000),
          estimatedDays: z.string().trim().max(40).optional(),
          enabled: z.boolean().default(true),
        }),
      )
      .max(10)
      .optional(),
    gstEnabled: z.boolean().optional(),
    pricesIncludeGst: z.boolean().optional(),
    gstRate: z.coerce
      .number()
      .refine((r) => (GST_RATES as readonly number[]).includes(r), 'Invalid GST rate')
      .optional(),
    invoicePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{1,10}$/, 'Invoice prefix must be 1–10 letters/numbers/hyphens')
      .optional(),
    codEnabled: z.boolean().optional(),
    onlinePaymentsEnabled: z.boolean().optional(),
    cartReminderEnabled: z.boolean().optional(),
    cartReminderDelayHours: z.coerce.number().int().min(1).max(72).optional(),
  })
  .optional();

const createStoreBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugFieldSchema,
  description: z.string().trim().max(1000).optional(),
  logoUrl: z.string().trim().url('Invalid logo URL').regex(/^https?:\/\//i, 'URL must start with http:// or https://').or(z.literal('')).optional(),
  contactEmail: z.string().trim().email('Invalid contact email').or(z.literal('')).optional(),
  contactPhone: z.string().trim().max(25).optional(),
  plan: z.enum(['free', 'starter', 'growth', 'pro', 'enterprise']).optional(),
  settings: settingsSchema,
});

const updateStoreBodySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  slug: slugFieldSchema.optional(),
  description: z.string().trim().max(1000).optional(),
  logoUrl: z.string().trim().url('Invalid logo URL').regex(/^https?:\/\//i, 'URL must start with http:// or https://').nullable().or(z.literal('')).optional(),
  contactEmail: z.string().trim().email('Invalid contact email').nullable().or(z.literal('')).optional(),
  contactPhone: z.string().trim().max(25).nullable().optional(),
  settings: settingsSchema,
});

const statusBodySchema = z.object({
  status: z.enum(['trial', 'active', 'inactive', 'suspended']),
});

const availabilityQuerySchema = z.object({
  name: z.string().trim().optional(),
  slug: z.string().trim().optional(),
});

const listAllQuerySchema = z.object({
  status: z.enum(['trial', 'active', 'inactive', 'suspended']).optional(),
});

const router = Router();

router.use(authenticate);

router.get(
  '/availability',
  authorizeRoles('store_owner', 'super_admin'),
  validateRequest({ query: availabilityQuerySchema }),
  checkAvailability,
);
router.get('/mine', authorizeRoles('store_owner', 'super_admin'), getMyStores);
router.get(
  '/',
  authorizeRoles('super_admin'),
  validateRequest({ query: listAllQuerySchema }),
  getAllStores,
);
router.post(
  '/',
  authorizeRoles('store_owner', 'super_admin'),
  strictRateLimiter,
  validateRequest({ body: createStoreBodySchema }),
  registerTenant,
);
router.get('/:storeId', authorizeRoles('store_owner', 'super_admin'), getStoreById);
router.patch(
  '/:storeId',
  authorizeRoles('store_owner', 'super_admin'),
  validateRequest({ body: updateStoreBodySchema }),
  editStore,
);
router.patch(
  '/:storeId/status',
  authorizeRoles('store_owner', 'super_admin'),
  validateRequest({ body: statusBodySchema }),
  changeStoreStatus,
);

export const storesRouter = router;
