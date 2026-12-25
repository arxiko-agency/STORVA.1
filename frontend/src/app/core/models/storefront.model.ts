import { CategoryRecord, ProductRecord } from './catalog.model';

export type ThemePresetId =
  | 'verdant-classic'
  | 'botanical-minimal'
  | 'obsidian-luxe'
  | 'terracotta-craft'
  | 'nordic-clean'
  | (string & {});

export interface StoreThemeConfig {
  id?: string;
  tenantId: string;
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
  publishedAt?: string | null;
}

export interface ThemePresetDefinition {
  id: ThemePresetId;
  name: string;
  description: string;
  tier?: 'FREE' | 'GROWTH' | 'PRO';
  previewImage?: string;
  colors: StoreThemeConfig['colors'];
  typography: StoreThemeConfig['typography'];
  layout: Pick<StoreThemeConfig['layout'], 'headerStyle' | 'productColumns' | 'cardStyle'>;
}

export interface PublicStoreInfo {
  id: string;
  name: string;
  slug: string;
  domain: string;
  storeUrl: string;
  logoUrl?: string | null;
  description: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  whatsappNumber?: string | null;
  address?: {
    addressLine1?: string | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
    country?: string | null;
  } | null;
  currency: string;
}

export interface PublicStorefrontPayload {
  store: PublicStoreInfo;
  theme: StoreThemeConfig;
  categories: CategoryRecord[];
  products: ProductRecord[];
  /** Approved review summary by product id. */
  ratings?: Record<string, { average: number; count: number }>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface PublicProductDetailPayload {
  store: PublicStoreInfo;
  theme: StoreThemeConfig;
  product: ProductRecord;
  categories: CategoryRecord[];
  reviews?: {
    average: number;
    count: number;
    items: { id: string; rating: number; text: string; authorName: string; createdAt: string }[];
  };
}
