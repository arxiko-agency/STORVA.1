import { Document, model, Schema, Types } from 'mongoose';
import {
  createBaseSchemaOptions,
  TenantScopedDocument,
  tenantScopedPlugin,
} from './BaseSchemaOptions';

export interface ICartItem {
  productId: Types.ObjectId;
  quantity: number;
}

export interface ICart extends Document, TenantScopedDocument {
  sessionKey: string;
  userId?: Types.ObjectId | null;
  items: ICartItem[];
  expiresAt: Date;
  /** Abandoned cart reminder, only with the shopper's explicit consent. */
  reminder?: {
    email?: string | null;
    consentAt?: Date | null;
    handledAt?: Date | null;
    onStoreHost?: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const cartItemSchema = new Schema<ICartItem>(
  {
    productId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      max: 999,
    },
  },
  { _id: false },
);

const cartSchema = new Schema<ICart>(
  {
    sessionKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    items: {
      type: [cartItemSchema],
      default: [],
    },
    reminder: {
      email: { type: String, default: null, lowercase: true, trim: true },
      consentAt: { type: Date, default: null },
      handledAt: { type: Date, default: null },
      onStoreHost: { type: Boolean, default: false },
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      index: { expireAfterSeconds: 0 },
    },
  },
  createBaseSchemaOptions<ICart>(),
);

cartSchema.plugin(tenantScopedPlugin);
cartSchema.index({ tenantId: 1, sessionKey: 1 }, { unique: true });

export const CartModel = model<ICart>('Cart', cartSchema);
