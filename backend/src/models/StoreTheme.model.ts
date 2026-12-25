import { Document, model, Schema } from 'mongoose';
import {
  createBaseSchemaOptions,
  TenantScopedDocument,
  tenantScopedPlugin,
} from './BaseSchemaOptions';

import { TEMPLATE_IDS } from '../utils/templatePresets';

export type ThemePresetId =
  | 'verdant-classic'
  | 'botanical-minimal'
  | 'obsidian-luxe'
  | 'terracotta-craft'
  | 'nordic-clean'
  | (typeof TEMPLATE_IDS)[number];

export interface IStoreTheme extends Document, TenantScopedDocument {
  presetId: ThemePresetId;
  logoUrl?: string | null;
  banner: {
    showBanner: boolean;
    title: string;
    subtitle: string;
    ctaLabel: string;
    imageUrl?: string | null;
  };
  colors: {
    primary: string;
    secondary: string;
    background: string;
    surface: string;
    text: string;
    accent: string;
  };
  typography: {
    headingFont: string;
    bodyFont: string;
  };
  layout: {
    headerStyle: 'left' | 'centered';
    productColumns: 2 | 3 | 4;
    cardStyle: 'rounded' | 'sharp' | 'elevated';
    showSearch: boolean;
    showCategoryFilter: boolean;
  };
  announcementBar: {
    enabled: boolean;
    text: string;
  };
  isPublished: boolean;
  published?: Record<string, unknown> | null;
  publishedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const storeThemeSchema = new Schema<IStoreTheme>(
  {
    presetId: {
      type: String,
      enum: [
        'verdant-classic',
        'botanical-minimal',
        'obsidian-luxe',
        'terracotta-craft',
        'nordic-clean',
        ...TEMPLATE_IDS,
      ],
      default: 'verdant-classic',
    },
    logoUrl: {
      type: String,
      default: null,
      trim: true,
    },
    banner: {
      showBanner: { type: Boolean, default: true },
      title: { type: String, default: 'Welcome to our store', maxlength: 140 },
      subtitle: {
        type: String,
        default: 'Curated products crafted with care.',
        maxlength: 280,
      },
      ctaLabel: { type: String, default: 'Shop Collection', maxlength: 40 },
      imageUrl: { type: String, default: null, trim: true },
    },
    colors: {
      primary: { type: String, default: '#163832' },
      secondary: { type: String, default: '#235347' },
      background: { type: String, default: '#f6faf7' },
      surface: { type: String, default: '#ffffff' },
      text: { type: String, default: '#051f20' },
      accent: { type: String, default: '#daf1de' },
    },
    typography: {
      headingFont: { type: String, default: 'Inter' },
      bodyFont: { type: String, default: 'Inter' },
    },
    layout: {
      headerStyle: { type: String, enum: ['left', 'centered'], default: 'left' },
      productColumns: { type: Number, enum: [2, 3, 4], default: 3 },
      cardStyle: { type: String, enum: ['rounded', 'sharp', 'elevated'], default: 'rounded' },
      showSearch: { type: Boolean, default: true },
      showCategoryFilter: { type: Boolean, default: true },
    },
    announcementBar: {
      enabled: { type: Boolean, default: false },
      text: { type: String, default: '', maxlength: 180 },
    },
    isPublished: { type: Boolean, default: true },
    /** Live snapshot; the other fields are the draft. */
    published: { type: Object, default: null },
    publishedAt: { type: Date, default: null },
  },
  createBaseSchemaOptions<IStoreTheme>(),
);

storeThemeSchema.plugin(tenantScopedPlugin, { skipTenantIndex: true });
storeThemeSchema.index({ tenantId: 1 }, { unique: true });

export const StoreThemeModel = model<IStoreTheme>('StoreTheme', storeThemeSchema);
