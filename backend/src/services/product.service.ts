import { QueryFilter, Types } from 'mongoose';
import {
  CategoryModel,
  IProduct,
  ProductImage,
  ProductModel,
  ProductStatus,
} from '../models';
import { AppError } from '../utils/AppError';
import { normalizeStoreSlug } from '../utils/storeDomain';
import { requireTenantContext } from '../utils/tenantContext';
import { notifyOwnerEvent } from './notification.service';
import { assertPlanLimitForProductCreation } from './subscription.service';

export interface CreateProductInput {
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

export type UpdateProductInput = Partial<CreateProductInput> & { expectedStockQuantity?: number };

export type StockStatusFilter = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface ListProductsFilter {
  categoryId?: string;
  status?: ProductStatus;
  isActive?: boolean;
  stockStatus?: StockStatusFilter;
  search?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedProducts {
  items: IProduct[];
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
  lowStockProducts: IProduct[];
  outOfStockProducts: IProduct[];
}

function validatePrices(price: number, salePrice?: number | null): void {
  if (price < 0) {
    throw new AppError('Regular price cannot be negative', 400, 'INVALID_PRICE');
  }
  if (salePrice !== undefined && salePrice !== null) {
    if (salePrice < 0) {
      throw new AppError('Sale price cannot be negative', 400, 'INVALID_SALE_PRICE');
    }
    if (salePrice > price) {
      throw new AppError(
        'Sale price cannot exceed regular price',
        400,
        'SALE_PRICE_EXCEEDS_REGULAR',
      );
    }
  }
}

async function resolveTenantCategoryIds(
  tenantObjectId: Types.ObjectId,
  rawIds?: string[],
): Promise<Types.ObjectId[]> {
  if (!rawIds || rawIds.length === 0) {
    return [];
  }

  const uniqueIds = Array.from(new Set(rawIds));
  for (const id of uniqueIds) {
    if (!Types.ObjectId.isValid(id)) {
      throw new AppError(`Invalid category ID: ${id}`, 400, 'INVALID_CATEGORY_ID');
    }
  }

  const objectIds = uniqueIds.map((id) => new Types.ObjectId(id));
  const count = await CategoryModel.countDocuments({
    _id: { $in: objectIds },
    tenantId: tenantObjectId,
  });

  if (count !== objectIds.length) {
    throw new AppError(
      'One or more categories do not belong to this store',
      403,
      'CROSS_TENANT_CATEGORY_DENIED',
    );
  }

  return objectIds;
}

export async function listProducts(filters: ListProductsFilter = {}): Promise<PaginatedProducts> {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);

  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));

  const query: QueryFilter<IProduct> = {
    tenantId: tenantObjectId,
    deletedAt: null,
  };

  if (filters.categoryId) {
    if (!Types.ObjectId.isValid(filters.categoryId)) {
      throw new AppError('Invalid categoryId filter', 400, 'INVALID_CATEGORY_ID');
    }
    query.categoryIds = new Types.ObjectId(filters.categoryId);
  }

  if (filters.status) {
    query.status = filters.status;
  }

  if (filters.isActive !== undefined) {
    query.isActive = filters.isActive;
  }

  if (filters.stockStatus === 'out_of_stock') {
    query.trackInventory = true;
    query.stockQuantity = 0;
  } else if (filters.stockStatus === 'low_stock') {
    query.trackInventory = true;
    query.stockQuantity = { $gt: 0 };
    query.$expr = { $lte: ['$stockQuantity', '$lowStockThreshold'] };
  } else if (filters.stockStatus === 'in_stock') {
    query.$or = [
      { trackInventory: false },
      { stockQuantity: { $gt: 0 } },
    ];
  }

  if (filters.search && filters.search.trim().length > 0) {
    const escaped = filters.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    const searchCond = [{ name: regex }, { sku: regex }];
    if (query.$or) {
      query.$and = [{ $or: query.$or }, { $or: searchCond }];
      delete query.$or;
    } else {
      query.$or = searchCond;
    }
  }

  const [items, total] = await Promise.all([
    ProductModel.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec(),
    ProductModel.countDocuments(query),
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getInventorySummary(): Promise<InventorySummary> {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);

  const base = { tenantId: tenantObjectId, deletedAt: null, trackInventory: true };
  const [lowStockCount, outOfStockCount, totalProducts, lowStockProducts, outOfStockProducts] = await Promise.all([
    ProductModel.countDocuments({ ...base, stockQuantity: { $gt: 0 }, $expr: { $lte: ['$stockQuantity', '$lowStockThreshold'] } }),
    ProductModel.countDocuments({ ...base, stockQuantity: 0 }),
    ProductModel.countDocuments({ tenantId: tenantObjectId, deletedAt: null }),
    ProductModel.find({
      tenantId: tenantObjectId,
      deletedAt: null,
      trackInventory: true,
      stockQuantity: { $gt: 0 },
      $expr: { $lte: ['$stockQuantity', '$lowStockThreshold'] },
    })
      .sort({ stockQuantity: 1 })
      .limit(50)
      .exec(),
    ProductModel.find({
      tenantId: tenantObjectId,
      deletedAt: null,
      trackInventory: true,
      stockQuantity: 0,
    })
      .sort({ updatedAt: -1 })
      .limit(50)
      .exec(),
  ]);

  return {
    totalProducts,
    lowStockCount,
    outOfStockCount,
    lowStockProducts,
    outOfStockProducts,
  };
}

/**
 * Atomically deducts stock when an order is confirmed.
 * Rolls back previously deducted items if any item lacks sufficient stock.
 */
export async function deductStockForOrder(
  tenantId: string,
  items: Array<{ productId: string; quantity: number }>,
): Promise<void> {
  const tenantObjectId = new Types.ObjectId(tenantId);
  const deducted: Array<{ productId: string; quantity: number }> = [];

  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new AppError('Order item quantity must be a positive integer', 400, 'INVALID_QUANTITY');
    }

    const updated = await ProductModel.findOneAndUpdate(
      {
        _id: item.productId,
        tenantId: tenantObjectId,
        deletedAt: null,
        isActive: true,
        $or: [
          { trackInventory: false },
          { trackInventory: true, stockQuantity: { $gte: item.quantity } },
        ],
      },
      [{ $set: { stockQuantity: { $cond: ['$trackInventory', { $subtract: ['$stockQuantity', item.quantity] }, { $max: [0, '$stockQuantity'] }] } } }],
      { new: true, updatePipeline: true },
    );

    if (!updated) {
      for (const prev of deducted) {
        await ProductModel.updateOne(
          { _id: prev.productId, tenantId: tenantObjectId, trackInventory: true },
          { $inc: { stockQuantity: prev.quantity }, $set: { isAvailable: true } },
        );
      }
      throw new AppError(
        `Insufficient stock for product ${item.productId}`,
        409,
        'INSUFFICIENT_STOCK',
      );
    }

    if (updated.trackInventory && updated.stockQuantity <= 0) {
      updated.stockQuantity = 0;
      updated.isAvailable = false;
      await updated.save();
      void notifyOwnerEvent({
        tenantId,
        kind: 'out_of_stock',
        title: `Out of stock: ${updated.name}`,
        body: `Product "${updated.name}" (SKU: ${updated.sku}) is now out of stock.`,
        link: '/products',
        sendEmail: true,
        dedupeKey: `oos:${String(updated._id)}`,
      }).catch(() => undefined);
    } else if (
      updated.trackInventory &&
      updated.stockQuantity > 0 &&
      updated.stockQuantity <= updated.lowStockThreshold
    ) {
      void notifyOwnerEvent({
        tenantId,
        kind: 'low_stock',
        title: `Low stock: ${updated.name} (${updated.stockQuantity} left)`,
        body: `Product "${updated.name}" (SKU: ${updated.sku}) has only ${updated.stockQuantity} units remaining.`,
        link: '/products',
        sendEmail: true,
        dedupeKey: `low_stock:${String(updated._id)}`,
      }).catch(() => undefined);
    }

    deducted.push(item);
  }
}

export async function restoreStockForOrder(
  tenantId: string,
  items: Array<{ productId: string; quantity: number }>,
): Promise<void> {
  const tenantObjectId = new Types.ObjectId(tenantId);
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) continue;
    await ProductModel.updateOne(
      { _id: item.productId, tenantId: tenantObjectId, trackInventory: true },
      { $inc: { stockQuantity: item.quantity }, $set: { isAvailable: true } },
    );
  }
}

export async function getProductById(productId: string): Promise<IProduct> {
  const { tenantId } = requireTenantContext();
  if (!Types.ObjectId.isValid(productId)) {
    throw new AppError('Invalid product identifier', 400, 'INVALID_PRODUCT_ID');
  }

  const product = await ProductModel.findOne({
    _id: productId,
    tenantId: new Types.ObjectId(tenantId),
    deletedAt: null,
  });

  if (!product) {
    throw new AppError('Product not found', 404, 'PRODUCT_NOT_FOUND');
  }

  return product;
}

export async function createProduct(input: CreateProductInput): Promise<IProduct> {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);

  await assertPlanLimitForProductCreation(tenantId);
  validatePrices(input.price, input.salePrice);

  const sku = input.sku.trim();
  const skuLower = sku.toLowerCase();
  const baseSlug = normalizeStoreSlug(input.name) || 'product';
  const slug = `${baseSlug}-${Date.now().toString(36)}`;

  const existingSku = await ProductModel.findOne({
    tenantId: tenantObjectId,
    skuLower,
    deletedAt: null,
  }).lean();

  if (existingSku) {
    throw new AppError(`SKU "${sku}" already exists in this store`, 409, 'DUPLICATE_SKU');
  }

  const categoryIds = await resolveTenantCategoryIds(tenantObjectId, input.categoryIds);
  const stockQuantity = input.stockQuantity ?? 0;
  const trackInventory = input.trackInventory ?? true;
  const isAvailable =
    input.isAvailable ?? (trackInventory ? stockQuantity > 0 : true);

  return ProductModel.create({
    tenantId: tenantObjectId,
    name: input.name.trim(),
    slug,
    description: input.description?.trim() ?? '',
    sku,
    skuLower,
    price: input.price,
    salePrice: input.salePrice ?? null,
    images: input.images ?? [],
    categoryIds,
    stockQuantity,
    lowStockThreshold: input.lowStockThreshold ?? 5,
    trackInventory,
    isAvailable,
    isActive: input.isActive ?? true,
    status: input.status ?? 'active',
  });
}

export async function updateProduct(
  productId: string,
  updates: UpdateProductInput,
): Promise<IProduct> {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);
  const product = await getProductById(productId);

  const nextPrice = updates.price ?? product.price;
  const nextSalePrice =
    updates.salePrice !== undefined ? updates.salePrice : product.salePrice;
  validatePrices(nextPrice, nextSalePrice);

  if (updates.sku !== undefined) {
    const nextSku = updates.sku.trim();
    const nextSkuLower = nextSku.toLowerCase();
    const conflict = await ProductModel.findOne({
      tenantId: tenantObjectId,
      skuLower: nextSkuLower,
      deletedAt: null,
      _id: { $ne: product._id },
    }).lean();

    if (conflict) {
      throw new AppError(`SKU "${nextSku}" already exists in this store`, 409, 'DUPLICATE_SKU');
    }
    product.sku = nextSku;
    product.skuLower = nextSkuLower;
  }

  if (updates.name !== undefined) product.name = updates.name.trim();
  if (updates.description !== undefined) product.description = updates.description.trim();
  if (updates.price !== undefined) product.price = updates.price;
  if (updates.salePrice !== undefined) product.salePrice = updates.salePrice;
  if (updates.images !== undefined) product.images = updates.images;
  if (updates.categoryIds !== undefined) {
    product.categoryIds = await resolveTenantCategoryIds(tenantObjectId, updates.categoryIds);
  }
  if (updates.stockQuantity !== undefined) {
    const expected = updates.expectedStockQuantity;
    if (expected !== undefined) {
      if (product.stockQuantity !== expected) throw stockChanged();
      // Also guards a sale that lands between this read and the save.
      product.$where = { stockQuantity: expected };
    }
    product.stockQuantity = updates.stockQuantity;
  }
  if (updates.lowStockThreshold !== undefined) {
    product.lowStockThreshold = updates.lowStockThreshold;
  }
  if (updates.trackInventory !== undefined) product.trackInventory = updates.trackInventory;
  if (updates.isAvailable !== undefined) product.isAvailable = updates.isAvailable;
  if (updates.isActive !== undefined) product.isActive = updates.isActive;
  if (updates.status !== undefined) product.status = updates.status;

  try {
    await product.save();
  } catch (err) {
    if ((err as Error).name === 'DocumentNotFoundError') throw stockChanged();
    throw err;
  }
  return product;
}

const stockChanged = () =>
  new AppError('Stock changed while you were editing. Check the number and save again.', 409, 'STOCK_CHANGED');

export async function updateProductStatus(
  productId: string,
  payload: { isActive?: boolean; status?: ProductStatus },
): Promise<IProduct> {
  const product = await getProductById(productId);
  if (payload.isActive !== undefined) product.isActive = payload.isActive;
  if (payload.status !== undefined) product.status = payload.status;
  await product.save();
  return product;
}

export async function updateProductInventory(
  productId: string,
  payload: {
    stockQuantity?: number;
    lowStockThreshold?: number;
    trackInventory?: boolean;
    isAvailable?: boolean;
  },
): Promise<IProduct> {
  const product = await getProductById(productId);
  if (payload.stockQuantity !== undefined) product.stockQuantity = payload.stockQuantity;
  if (payload.lowStockThreshold !== undefined) {
    product.lowStockThreshold = payload.lowStockThreshold;
  }
  if (payload.trackInventory !== undefined) product.trackInventory = payload.trackInventory;
  if (payload.isAvailable !== undefined) {
    product.isAvailable = payload.isAvailable;
  } else if (payload.stockQuantity !== undefined && product.trackInventory) {
    product.isAvailable = payload.stockQuantity > 0;
  }

  await product.save();
  return product;
}

/**
 * Soft-deletes a product safely so historical order references remain intact.
 */
export async function safeDeleteProduct(productId: string): Promise<{ deletedId: string }> {
  const product = await getProductById(productId);
  product.deletedAt = new Date();
  product.isActive = false;
  product.isAvailable = false;
  product.status = 'archived';
  await product.save();
  return { deletedId: String(product._id) };
}
