import { TEMPLATE_IDS } from '../utils/templatePresets';
import { Router } from 'express';
import { z } from 'zod';
import {
  getCurrentTheme,
  getPresets,
  publishCurrentTheme,
  saveCurrentTheme,
} from '../controllers/theme.controller';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { requireTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validateRequest';

const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Invalid hex color');

// Image fields also hold relative upload paths, so block script-capable schemes only.
const imageRefSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => !/^(javascript|data|vbscript):/i.test(v), 'Unsupported URL scheme');

const updateThemeSchema = z.object({
  presetId: z
    .enum([
      'verdant-classic',
      'botanical-minimal',
      'obsidian-luxe',
      'terracotta-craft',
      'nordic-clean',
      ...TEMPLATE_IDS,
    ])
    .optional(),
  logoUrl: imageRefSchema.nullable().optional(),
  banner: z
    .object({
      showBanner: z.boolean().optional(),
      title: z.string().trim().max(140).optional(),
      subtitle: z.string().trim().max(280).optional(),
      ctaLabel: z.string().trim().max(40).optional(),
      imageUrl: imageRefSchema.nullable().optional(),
    })
    .optional(),
  colors: z
    .object({
      primary: hexColorSchema.optional(),
      secondary: hexColorSchema.optional(),
      background: hexColorSchema.optional(),
      surface: hexColorSchema.optional(),
      text: hexColorSchema.optional(),
      accent: hexColorSchema.optional(),
    })
    .optional(),
  typography: z
    .object({
      headingFont: z.string().trim().min(2).max(60).optional(),
      bodyFont: z.string().trim().min(2).max(60).optional(),
    })
    .optional(),
  layout: z
    .object({
      headerStyle: z.enum(['left', 'centered']).optional(),
      productColumns: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
      cardStyle: z.enum(['rounded', 'sharp', 'elevated']).optional(),
      showSearch: z.boolean().optional(),
      showCategoryFilter: z.boolean().optional(),
    })
    .optional(),
  announcementBar: z
    .object({
      enabled: z.boolean().optional(),
      text: z.string().trim().max(180).optional(),
    })
    .optional(),
});

const router = Router();

router.get('/presets', getPresets);

router.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);
router.get('/current', getCurrentTheme);
router.put('/current', validateRequest({ body: updateThemeSchema }), saveCurrentTheme);
router.post('/current/publish', publishCurrentTheme);

export const themesRouter = router;
