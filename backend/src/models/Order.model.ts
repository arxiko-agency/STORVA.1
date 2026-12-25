import { Document, model, Schema, Types } from 'mongoose';
import {
  createBaseSchemaOptions,
  TenantScopedDocument,
  tenantScopedPlugin,
} from './BaseSchemaOptions';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'refunded';

export type PaymentMethod = 'cod' | 'online' | 'upi' | 'bank_transfer';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';
export type OrderRefundStatus = 'none' | 'pending' | 'processed' | 'failed';

export interface OrderRefundInfo {
  status: OrderRefundStatus;
  amount?: number | null;
  reason?: string;
  gatewayRefundId?: string | null;
  requestedBy?: string | null;
  requestedAt?: Date | null;
  processedAt?: Date | null;
  error?: string | null;
}

export interface OrderAddress {
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface OrderItem {
  productId: Types.ObjectId;
  sku: string;
  name: string;
  imageUrl?: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderStatusHistoryEntry {
  status: OrderStatus;
  note?: string;
  actorId?: string | null;
  actorRole: 'system' | 'customer' | 'store_owner' | 'super_admin';
  changedAt: Date;
}

export interface IOrder extends Document, TenantScopedDocument {
  orderNumber: string;
  idempotencyKey?: string | null;
  sessionKey: string;
  customerId?: Types.ObjectId | null;
  customer: {
    fullName: string;
    email: string;
    phone: string;
  };
  shippingAddress: OrderAddress;
  billingAddress: OrderAddress;
  sameAsShipping: boolean;
  items: OrderItem[];
  pricing: {
    subtotal: number;
    discountAmount?: number;
    couponCode?: string | null;
    shippingFee: number;
    shippingMethod?: string | null;
    taxRate: number;
    taxAmount: number;
    cgst?: number;
    sgst?: number;
    igst?: number;
    pricesIncludeGst?: boolean;
    total: number;
    currency: string;
  };
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentProvider?: string | null;
  gatewayOrderId?: string | null;
  gatewayPaymentId?: string | null;
  paidAt?: Date | null;
  paymentError?: string | null;
  refund?: OrderRefundInfo;
  /** Total of processed refunds. */
  refundedAmount?: number;
  refunds?: Array<{ refundId: string; amount: number; status: OrderRefundStatus }>;
  couponId?: Types.ObjectId | null;
  /** Set once the coupon use has been returned after cancellation. */
  couponReleasedAt?: Date | null;
  orderStatus: OrderStatus;
  statusHistory: OrderStatusHistoryEntry[];
  tracking: {
    courier?: string | null;
    trackingNumber?: string | null;
    trackingUrl?: string | null;
  };
  cancellation?: {
    reason?: string;
    cancelledByRole?: 'customer' | 'store_owner' | 'super_admin' | 'system';
    cancelledAt?: Date;
  };
  confirmedAt?: Date | null;
  shippedAt?: Date | null;
  deliveredAt?: Date | null;
  cancelledAt?: Date | null;
  refundedAt?: Date | null;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const addressSchema = new Schema<OrderAddress>(
  {
    line1: { type: String, required: true, trim: true, maxlength: 240 },
    line2: { type: String, default: '', trim: true, maxlength: 240 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    postalCode: { type: String, required: true, trim: true, maxlength: 20 },
    country: { type: String, required: true, default: 'India', trim: true, maxlength: 80 },
  },
  { _id: false },
);

const orderItemSchema = new Schema<OrderItem>(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    sku: { type: String, required: true },
    name: { type: String, required: true },
    imageUrl: { type: String, default: null },
    unitPrice: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const statusHistorySchema = new Schema<OrderStatusHistoryEntry>(
  {
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'],
      required: true,
    },
    note: { type: String, default: '', maxlength: 300 },
    actorId: { type: String, default: null },
    actorRole: {
      type: String,
      enum: ['system', 'customer', 'store_owner', 'super_admin'],
      default: 'system',
    },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const orderSchema = new Schema<IOrder>(
  {
    orderNumber: {
      type: String,
      required: true,
      trim: true,
    },
    idempotencyKey: {
      type: String,
      default: null,
      trim: true,
      maxlength: 128,
    },
    sessionKey: {
      type: String,
      required: true,
      trim: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    customer: {
      fullName: { type: String, required: true, trim: true },
      email: { type: String, required: true, lowercase: true, trim: true },
      phone: { type: String, required: true, trim: true },
    },
    shippingAddress: { type: addressSchema, required: true },
    billingAddress: { type: addressSchema, required: true },
    sameAsShipping: { type: Boolean, default: true },
    items: { type: [orderItemSchema], required: true },
    pricing: {
      subtotal: { type: Number, required: true, min: 0 },
      discountAmount: { type: Number, default: 0, min: 0 },
      couponCode: { type: String, default: null, trim: true, uppercase: true },
      shippingFee: { type: Number, required: true, min: 0 },
      shippingMethod: { type: String, default: 'standard', trim: true },
      taxRate: { type: Number, required: true, min: 0 },
      taxAmount: { type: Number, required: true, min: 0 },
      cgst: { type: Number, default: 0, min: 0 },
      sgst: { type: Number, default: 0, min: 0 },
      igst: { type: Number, default: 0, min: 0 },
      pricesIncludeGst: { type: Boolean, default: false },
      total: { type: Number, required: true, min: 0 },
      currency: { type: String, default: 'INR' },
    },
    couponId: { type: Schema.Types.ObjectId, ref: 'Coupon', default: null },
    couponReleasedAt: { type: Date, default: null },
    paymentMethod: {
      type: String,
      enum: ['cod', 'online', 'upi', 'bank_transfer'],
      default: 'cod',
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'refunded'],
      default: 'pending',
    },
    paymentProvider: {
      type: String,
      default: null,
      trim: true,
    },
    gatewayOrderId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    gatewayPaymentId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    paymentError: {
      type: String,
      default: null,
      maxlength: 300,
    },
    refundedAmount: { type: Number, default: 0, min: 0 },
    refunds: {
      type: [
        new Schema(
          {
            refundId: { type: String, required: true },
            amount: { type: Number, required: true, min: 0 },
            status: { type: String, enum: ['none', 'pending', 'processed', 'failed'], required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    refund: {
      status: {
        type: String,
        enum: ['none', 'pending', 'processed', 'failed'],
        default: 'none',
      },
      amount: { type: Number, default: null, min: 0 },
      reason: { type: String, default: '', maxlength: 300 },
      gatewayRefundId: { type: String, default: null, trim: true },
      requestedBy: { type: String, default: null },
      requestedAt: { type: Date, default: null },
      processedAt: { type: Date, default: null },
      error: { type: String, default: null, maxlength: 300 },
    },
    orderStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded'],
      default: 'confirmed',
      index: true,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
    tracking: {
      courier: { type: String, default: null, trim: true, maxlength: 80 },
      trackingNumber: { type: String, default: null, trim: true, maxlength: 120 },
      trackingUrl: { type: String, default: null, trim: true, maxlength: 500 },
    },
    cancellation: {
      reason: { type: String, default: '', maxlength: 300 },
      cancelledByRole: { type: String, enum: ['customer', 'store_owner', 'super_admin', 'system'] },
      cancelledAt: { type: Date },
    },
    confirmedAt: { type: Date, default: null },
    shippedAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    refundedAt: { type: Date, default: null },
    notes: {
      type: String,
      default: '',
      maxlength: 500,
    },
  },
  { ...createBaseSchemaOptions<IOrder>(), optimisticConcurrency: true },
);

orderSchema.plugin(tenantScopedPlugin);
orderSchema.index({ tenantId: 1, orderNumber: 1 }, { unique: true });
orderSchema.index({ tenantId: 1, createdAt: -1 });
orderSchema.index(
  { tenantId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);

orderSchema.index({ tenantId: 1, customerId: 1, createdAt: -1 });
orderSchema.index({ tenantId: 1, sessionKey: 1, createdAt: -1 });

export const OrderModel = model<IOrder>('Order', orderSchema);
