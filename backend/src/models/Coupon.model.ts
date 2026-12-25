import { Document, model, Schema, Types } from 'mongoose';
import {
  createBaseSchemaOptions,
  TenantScopedDocument,
  tenantScopedPlugin,
} from './BaseSchemaOptions';

export type CouponDiscountType = 'percent' | 'fixed';

export interface ICoupon extends Document, TenantScopedDocument {
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderAmount: number;
  maxDiscountAmount?: number | null;
  usageLimit?: number | null;
  usedCount: number;
  isActive: boolean;
  expiresAt?: Date | null;
  description?: string;
  createdBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const couponSchema = new Schema<ICoupon>(
  {
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      minlength: 2,
      maxlength: 40,
    },
    discountType: {
      type: String,
      enum: ['percent', 'fixed'],
      required: true,
      default: 'percent',
    },
    discountValue: {
      type: Number,
      required: true,
      min: 0.01,
    },
    minOrderAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxDiscountAmount: {
      type: Number,
      default: null,
      min: 0,
    },
    usageLimit: {
      type: Number,
      default: null,
      min: 1,
    },
    usedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    description: {
      type: String,
      default: '',
      trim: true,
      maxlength: 240,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  createBaseSchemaOptions<ICoupon>(),
);

couponSchema.plugin(tenantScopedPlugin);
couponSchema.index({ tenantId: 1, code: 1 }, { unique: true });

export const CouponModel = model<ICoupon>('Coupon', couponSchema);
