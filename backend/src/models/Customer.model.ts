import { Document, model, Schema, Types } from 'mongoose';
import {
  createBaseSchemaOptions,
  TenantScopedDocument,
  tenantScopedPlugin,
} from './BaseSchemaOptions';

export interface ICustomer extends Document, TenantScopedDocument {
  userId?: Types.ObjectId | null;
  fullName: string;
  email: string;
  phone: string;
  ordersCount: number;
  totalSpent: number;
  lastOrderAt?: Date | null;
  notes?: string;
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

const customerSchema = new Schema<ICustomer>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    phone: {
      type: String,
      default: '',
      trim: true,
      maxlength: 25,
    },
    ordersCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalSpent: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastOrderAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      default: '',
      maxlength: 2000,
    },
    tags: {
      type: [String],
      default: [],
    },
  },
  createBaseSchemaOptions<ICustomer>(),
);

customerSchema.plugin(tenantScopedPlugin);
customerSchema.index({ tenantId: 1, email: 1 }, { unique: true });
customerSchema.index({ tenantId: 1, lastOrderAt: -1 });

export const CustomerModel = model<ICustomer>('Customer', customerSchema);
