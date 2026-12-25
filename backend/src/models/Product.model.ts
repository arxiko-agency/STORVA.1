import { Document, model, Schema, Types } from 'mongoose';
import {
  createBaseSchemaOptions,
  TenantScopedDocument,
  tenantScopedPlugin,
} from './BaseSchemaOptions';

export type ProductStatus = 'draft' | 'active' | 'archived';

export interface ProductImage {
  url: string;
  alt?: string;
  isPrimary?: boolean;
}

export interface IProduct extends Document, TenantScopedDocument {
  name: string;
  slug: string;
  description?: string | null;
  sku: string;
  skuLower: string;
  price: number;
  salePrice?: number | null;
  images: ProductImage[];
  categoryIds: Types.ObjectId[];
  stockQuantity: number;
  lowStockThreshold: number;
  trackInventory: boolean;
  isAvailable: boolean;
  isActive: boolean;
  status: ProductStatus;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const productImageSchema = new Schema<ProductImage>(
  {
    url: { type: String, required: true, trim: true },
    alt: { type: String, default: '', trim: true },
    isPrimary: { type: Boolean, default: false },
  },
  { _id: false },
);

const productSchema = new Schema<IProduct>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 160,
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
      maxlength: 5000,
      trim: true,
    },
    sku: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
    },
    skuLower: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    salePrice: {
      type: Number,
      default: null,
      min: 0,
    },
    images: {
      type: [productImageSchema],
      default: [],
    },
    categoryIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Category',
      },
    ],
    stockQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    lowStockThreshold: {
      type: Number,
      default: 5,
      min: 0,
    },
    trackInventory: {
      type: Boolean,
      default: true,
    },
    isAvailable: {
      type: Boolean,
      default: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['draft', 'active', 'archived'],
      default: 'active',
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
      index: true,
    },
  },
  createBaseSchemaOptions<IProduct>(),
);

productSchema.plugin(tenantScopedPlugin);
// Repairs untracked products that earlier orders pushed below zero, so they can be saved again.
productSchema.pre('validate', function () {
  if (!this.trackInventory && this.stockQuantity < 0) this.stockQuantity = 0;
});
productSchema.index(
  { tenantId: 1, skuLower: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);
productSchema.index(
  { tenantId: 1, slug: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);
productSchema.index({ tenantId: 1, deletedAt: 1, isActive: 1, status: 1, createdAt: -1 });

export const ProductModel = model<IProduct>('Product', productSchema);
