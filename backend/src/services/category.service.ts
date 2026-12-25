import { Types } from 'mongoose';
import { CategoryModel, ICategory, ProductModel } from '../models';
import { AppError } from '../utils/AppError';
import { normalizeStoreSlug } from '../utils/storeDomain';
import { requireTenantContext } from '../utils/tenantContext';

export interface CreateCategoryInput {
  name: string;
  imageUrl?: string;
  description?: string;
  isActive?: boolean;
  sortOrder?: number;
}

export interface UpdateCategoryInput {
  name?: string;
  imageUrl?: string | null;
  description?: string;
  isActive?: boolean;
  sortOrder?: number;
}

export async function listCategories(): Promise<ICategory[]> {
  const { tenantId } = requireTenantContext();
  return CategoryModel.find({ tenantId: new Types.ObjectId(tenantId) })
    .sort({ sortOrder: 1, name: 1 })
    .exec();
}

export async function createCategory(input: CreateCategoryInput): Promise<ICategory> {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);
  const name = input.name.trim();
  const nameLower = name.toLowerCase();
  const slug = normalizeStoreSlug(name) || `category-${Date.now()}`;

  const existing = await CategoryModel.findOne({
    tenantId: tenantObjectId,
    $or: [{ nameLower }, { slug }],
  }).lean();

  if (existing) {
    throw new AppError(`Category "${name}" already exists in this store`, 409, 'CATEGORY_EXISTS');
  }

  return CategoryModel.create({
    tenantId: tenantObjectId,
    name,
    nameLower,
    slug,
    imageUrl: input.imageUrl?.trim() || null,
    description: input.description?.trim() ?? '',
    isActive: input.isActive ?? true,
    sortOrder: input.sortOrder ?? 0,
  });
}

export async function updateCategory(
  categoryId: string,
  updates: UpdateCategoryInput,
): Promise<ICategory> {
  const { tenantId } = requireTenantContext();
  if (!Types.ObjectId.isValid(categoryId)) {
    throw new AppError('Invalid category identifier', 400, 'INVALID_CATEGORY_ID');
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const category = await CategoryModel.findOne({ _id: categoryId, tenantId: tenantObjectId });
  if (!category) {
    throw new AppError('Category not found', 404, 'CATEGORY_NOT_FOUND');
  }

  if (updates.name !== undefined) {
    const nextName = updates.name.trim();
    const nextNameLower = nextName.toLowerCase();
    const nextSlug = normalizeStoreSlug(nextName) || category.slug;

    const conflict = await CategoryModel.findOne({
      tenantId: tenantObjectId,
      $or: [{ nameLower: nextNameLower }, { slug: nextSlug }],
      _id: { $ne: category._id },
    }).lean();

    if (conflict) {
      throw new AppError(
        `Category "${nextName}" already exists in this store`,
        409,
        'CATEGORY_EXISTS',
      );
    }

    category.name = nextName;
    category.nameLower = nextNameLower;
    category.slug = nextSlug;
  }

  if (updates.imageUrl !== undefined) {
    category.imageUrl = updates.imageUrl?.trim() || null;
  }
  if (updates.description !== undefined) {
    category.description = updates.description.trim();
  }
  if (updates.isActive !== undefined) {
    category.isActive = updates.isActive;
  }
  if (updates.sortOrder !== undefined) {
    category.sortOrder = updates.sortOrder;
  }

  await category.save();
  return category;
}

export async function deleteCategory(categoryId: string): Promise<{ deletedId: string }> {
  const { tenantId } = requireTenantContext();
  if (!Types.ObjectId.isValid(categoryId)) {
    throw new AppError('Invalid category identifier', 400, 'INVALID_CATEGORY_ID');
  }

  const tenantObjectId = new Types.ObjectId(tenantId);
  const deleted = await CategoryModel.findOneAndDelete({
    _id: categoryId,
    tenantId: tenantObjectId,
  });

  if (!deleted) {
    throw new AppError('Category not found', 404, 'CATEGORY_NOT_FOUND');
  }

  // Safely unlink deleted category from products in the same store
  await ProductModel.updateMany(
    { tenantId: tenantObjectId, categoryIds: deleted._id },
    { $pull: { categoryIds: deleted._id } },
  );

  return { deletedId: String(deleted._id) };
}
