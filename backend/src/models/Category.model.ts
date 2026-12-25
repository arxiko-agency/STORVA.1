import { Document, model, Schema } from 'mongoose';
import {
  createBaseSchemaOptions,
  TenantScopedDocument,
  tenantScopedPlugin,
} from './BaseSchemaOptions';

export interface ICategory extends Document, TenantScopedDocument {
  name: string;
  nameLower: string;
  slug: string;
  imageUrl?: string | null;
  description?: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

const categorySchema = new Schema<ICategory>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    nameLower: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    imageUrl: {
      type: String,
      default: null,
      trim: true,
    },
    description: {
      type: String,
      default: '',
      maxlength: 500,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  createBaseSchemaOptions<ICategory>(),
);

categorySchema.plugin(tenantScopedPlugin);
categorySchema.index({ tenantId: 1, nameLower: 1 }, { unique: true });
categorySchema.index({ tenantId: 1, slug: 1 }, { unique: true });
categorySchema.index({ tenantId: 1, isActive: 1, sortOrder: 1 });

export const CategoryModel = model<ICategory>('Category', categorySchema);
