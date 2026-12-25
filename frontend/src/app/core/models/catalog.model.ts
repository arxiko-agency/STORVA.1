export type ProductStatus = 'draft' | 'active' | 'archived';
export type StockStatusFilter = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface PaginatedProducts {
  items: ProductRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface InventorySummary {
  totalProducts: number;
  lowStockCount: number;
  outOfStockCount: number;
  lowStockProducts: ProductRecord[];
  outOfStockProducts: ProductRecord[];
}

export interface UploadedImage {
  url: string;
  originalName: string;
  mimeType: string;
  size: number;
}

export interface CategoryRecord {
  id: string;
  tenantId: string;
  name: string;
  slug: string;
  imageUrl?: string | null;
  description?: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductImage {
  url: string;
  alt?: string;
  isPrimary?: boolean;
}

export interface ProductRecord {
  id: string;
  tenantId: string;
  name: string;
  slug: string;
  description?: string | null;
  sku: string;
  price: number;
  salePrice?: number | null;
  images: ProductImage[];
  categoryIds: string[];
  stockQuantity: number;
  lowStockThreshold: number;
  trackInventory: boolean;
  isAvailable: boolean;
  isActive: boolean;
  status: ProductStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCategoryPayload {
  name: string;
  imageUrl?: string;
  description?: string;
  isActive?: boolean;
  sortOrder?: number;
}

export interface CreateProductPayload {
  name: string;
  description?: string;
  sku: string;
  price: number;
  salePrice?: number | null;
  images?: ProductImage[];
  categoryIds?: string[];
  stockQuantity?: number;
  lowStockThreshold?: number;
  trackInventory?: boolean;
  isAvailable?: boolean;
  isActive?: boolean;
  status?: ProductStatus;
}
