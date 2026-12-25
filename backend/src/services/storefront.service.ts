import mongoose, { QueryFilter, Types } from 'mongoose';
import {
  CategoryModel,
  IProduct,
  ITenant,
  ProductModel,
  StoreThemeModel,
} from '../models';
import { AppError } from '../utils/AppError';
import { buildStoreDomain } from '../utils/storeDomain';
import { approvedProductReviews, ratingSummaries } from './review.service';
import { buildDefaultTheme, liveTheme } from './theme.service';

export { extractSlugFromHost } from '../utils/storeDomain';

export interface PublicStorefrontQuery {
  categoryId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

function serializePublicStore(tenant: ITenant) {
  const { domain, storeUrl } = buildStoreDomain(tenant.slug);
  return {
    id: String(tenant._id),
    name: tenant.name,
    slug: tenant.slug,
    domain: tenant.domain || domain,
    storeUrl,
    logoUrl: tenant.logoUrl ?? null,
    description: tenant.description ?? '',
    contactEmail: tenant.contactEmail ?? null,
    contactPhone: tenant.settings?.showPhone ? tenant.contactPhone ?? null : null,
    address: tenant.settings?.showAddress
      ? {
          addressLine1: tenant.settings.addressLine1 ?? null,
          city: tenant.settings.city ?? null,
          state: tenant.settings.state ?? null,
          postalCode: tenant.settings.postalCode ?? null,
          country: tenant.settings.country ?? null,
        }
      : null,
    currency: tenant.settings?.currency ?? 'INR',
    whatsappNumber: tenant.settings?.whatsappNumber || null,
  };
}

async function findActiveStoreBySlug(slug: string): Promise<ITenant> {
  const normalized = slug.trim().toLowerCase();
  const store = await TenantModelLookup.findActiveBySlug(normalized);
  if (!store) {
    throw new AppError('Storefront not found or unavailable', 404, 'STOREFRONT_NOT_FOUND');
  }
  return store;
}

// Isolated lookup helper to avoid circular model import issues and ease testing
import { TenantModel } from '../models';
const TenantModelLookup = {
  findActiveBySlug: (slug: string) =>
    TenantModel.findOne({ slug, status: 'active' }).exec(),
};

export async function getPublicStorefront(slug: string, query: PublicStorefrontQuery = {}) {
  const store = await findActiveStoreBySlug(slug);
  const tenantObjectId = new Types.ObjectId(String(store._id));

  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(48, Math.max(1, query.limit ?? 12));

  const productFilter: QueryFilter<IProduct> = {
    tenantId: tenantObjectId,
    deletedAt: null,
    isActive: true,
    status: 'active',
  };

  if (query.categoryId) {
    if (!Types.ObjectId.isValid(query.categoryId)) {
      throw new AppError('Invalid categoryId', 400, 'INVALID_CATEGORY_ID');
    }
    productFilter.categoryIds = new Types.ObjectId(query.categoryId);
  }

  if (query.search && query.search.trim().length > 0) {
    const escaped = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    productFilter.$or = [{ name: regex }, { description: regex }];
  }

  const [themeDoc, categories, products, total] = await Promise.all([
    StoreThemeModel.findOne({ tenantId: tenantObjectId, isPublished: true }).exec(),
    CategoryModel.find({ tenantId: tenantObjectId, isActive: true })
      .sort({ sortOrder: 1, name: 1 })
      .exec(),
    ProductModel.find(productFilter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec(),
    ProductModel.countDocuments(productFilter),
  ]);

  const theme = themeDoc ? liveTheme(themeDoc) : buildDefaultTheme(String(store._id));

  return {
    store: serializePublicStore(store),
    theme,
    categories,
    products,
    // Skipped without a live database (degraded mode and unit tests).
    ratings:
      mongoose.connection.readyState === 1
        ? await ratingSummaries(tenantObjectId, products.map((p) => p._id as Types.ObjectId))
        : {},
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getPublicProductDetail(slug: string, productIdentifier: string) {
  const store = await findActiveStoreBySlug(slug);
  const tenantObjectId = new Types.ObjectId(String(store._id));

  const idOrSlugFilter: QueryFilter<IProduct> = Types.ObjectId.isValid(productIdentifier)
    ? { _id: productIdentifier, tenantId: tenantObjectId }
    : { slug: productIdentifier.trim().toLowerCase(), tenantId: tenantObjectId };

  const product = await ProductModel.findOne({
    ...idOrSlugFilter,
    deletedAt: null,
    isActive: true,
    status: 'active',
  }).exec();

  if (!product) {
    throw new AppError('Product not found in this storefront', 404, 'PRODUCT_NOT_FOUND');
  }

  const [themeDoc, categories] = await Promise.all([
    StoreThemeModel.findOne({ tenantId: tenantObjectId, isPublished: true }).exec(),
    CategoryModel.find({
      tenantId: tenantObjectId,
      _id: { $in: product.categoryIds },
      isActive: true,
    }).exec(),
  ]);

  const theme = themeDoc ? liveTheme(themeDoc) : buildDefaultTheme(String(store._id));

  return {
    store: serializePublicStore(store),
    theme,
    product,
    categories,
    reviews:
      mongoose.connection.readyState === 1
        ? await approvedProductReviews(tenantObjectId, product._id as Types.ObjectId)
        : { average: 0, count: 0, items: [] },
  };
}
