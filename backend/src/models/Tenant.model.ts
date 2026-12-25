import { Document, model, Schema, Types } from 'mongoose';
import { createBaseSchemaOptions } from './BaseSchemaOptions';

export type TenantPlan = 'free' | 'starter' | 'growth' | 'pro' | 'enterprise';
export type TenantStatus = 'trial' | 'active' | 'inactive' | 'suspended';

export interface ITenant extends Document {
  ownerId?: Types.ObjectId | null;
  name: string;
  nameLower: string;
  slug: string;
  domain: string;
  logoUrl?: string | null;
  description?: string | null;
  ownerEmail: string;
  contactEmail?: string | null;
  contactPhone?: string | null;
  plan: TenantPlan;
  status: TenantStatus;
  settings: {
    timezone: string;
    currency: string;
    legalBusinessName?: string | null;
    gstin?: string | null;
    addressLine1?: string | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
    country?: string | null;
    showPhone: boolean;
    whatsappNumber?: string | null;
    showAddress: boolean;
    shippingFee?: number;
    freeShippingAbove?: number | null;
    shippingZones?: Array<{
      state: string;
      rate: number | null;
      cod: boolean;
      deliver: boolean;
    }>;
    shippingMethods?: Array<{
      id: string;
      name: string;
      rate: number;
      estimatedDays?: string;
      enabled: boolean;
    }>;
    gstEnabled?: boolean;
    pricesIncludeGst?: boolean;
    gstRate?: number;
    invoicePrefix?: string;
    codEnabled: boolean;
    onlinePaymentsEnabled: boolean;
    cartReminderEnabled?: boolean;
    cartReminderDelayHours?: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

const tenantSchema = new Schema<ITenant>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    nameLower: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
      index: true,
    },
    domain: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    logoUrl: {
      type: String,
      default: null,
      trim: true,
    },
    description: {
      type: String,
      default: '',
      maxlength: 1000,
      trim: true,
    },
    ownerEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    contactEmail: {
      type: String,
      default: null,
      lowercase: true,
      trim: true,
    },
    contactPhone: {
      type: String,
      default: null,
      trim: true,
    },
    plan: {
      type: String,
      enum: ['free', 'starter', 'growth', 'pro', 'enterprise'],
      default: 'free',
    },
    status: {
      type: String,
      enum: ['trial', 'active', 'inactive', 'suspended'],
      default: 'active',
      index: true,
    },
    settings: {
      timezone: { type: String, default: 'Asia/Kolkata' },
      currency: { type: String, default: 'INR' },
      legalBusinessName: { type: String, default: null, trim: true },
      gstin: { type: String, default: null, uppercase: true, trim: true },
      addressLine1: { type: String, default: null, trim: true },
      city: { type: String, default: null, trim: true },
      state: { type: String, default: null, trim: true },
      postalCode: { type: String, default: null, trim: true },
      country: { type: String, default: 'India', trim: true },
      showPhone: { type: Boolean, default: false },
      whatsappNumber: { type: String, default: null, trim: true },
      showAddress: { type: Boolean, default: false },
      shippingFee: { type: Number, default: 0, min: 0 },
      freeShippingAbove: { type: Number, default: null, min: 0 },
      shippingZones: {
        type: [
          {
            state: { type: String, required: true, trim: true },
            rate: { type: Number, default: null, min: 0 },
            cod: { type: Boolean, default: true },
            deliver: { type: Boolean, default: true },
          },
        ],
        default: [],
      },
      shippingMethods: {
        type: [
          {
            id: { type: String, required: true, trim: true },
            name: { type: String, required: true, trim: true },
            rate: { type: Number, required: true, min: 0 },
            estimatedDays: { type: String, default: '', trim: true },
            enabled: { type: Boolean, default: true },
          },
        ],
        default: [],
      },
      gstEnabled: { type: Boolean, default: false },
      pricesIncludeGst: { type: Boolean, default: false },
      gstRate: { type: Number, default: 0, min: 0, max: 28 },
      invoicePrefix: { type: String, default: 'INV', uppercase: true, trim: true, maxlength: 10 },
      codEnabled: { type: Boolean, default: true },
      onlinePaymentsEnabled: { type: Boolean, default: true },
      cartReminderEnabled: { type: Boolean, default: false },
      cartReminderDelayHours: { type: Number, default: 4, min: 1, max: 72 },
    },
  },
  createBaseSchemaOptions<ITenant>(),
);

export const TenantModel = model<ITenant>('Tenant', tenantSchema);
