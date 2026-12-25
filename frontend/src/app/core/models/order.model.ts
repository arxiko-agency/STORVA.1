import { OrderAddress } from './cart.model';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'refunded';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';
export type PaymentMethod = 'cod' | 'online' | 'upi';

export interface OrderStatusHistoryEntry {
  status: OrderStatus;
  note?: string;
  actorId?: string | null;
  actorRole: 'system' | 'customer' | 'store_owner' | 'super_admin';
  changedAt: string;
}

export interface OrderRecord {
  id: string;
  tenantId: string;
  orderNumber: string;
  customer: {
    fullName: string;
    email: string;
    phone: string;
  };
  shippingAddress: OrderAddress;
  billingAddress: OrderAddress;
  sameAsShipping: boolean;
  items: Array<{
    productId: string;
    sku: string;
    name: string;
    imageUrl?: string | null;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
  pricing: {
    subtotal: number;
    shippingFee: number;
    taxRate: number;
    taxAmount: number;
    total: number;
    currency: string;
  };
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentProvider?: string | null;
  gatewayOrderId?: string | null;
  gatewayPaymentId?: string | null;
  paymentError?: string | null;
  refundedAmount?: number;
  refund?: {
    status: 'none' | 'pending' | 'processed' | 'failed';
    amount?: number | null;
    reason?: string;
    gatewayRefundId?: string | null;
    requestedAt?: string | null;
    processedAt?: string | null;
    error?: string | null;
  };
  orderStatus: OrderStatus;
  statusHistory: OrderStatusHistoryEntry[];
  tracking?: {
    courier?: string | null;
    trackingNumber?: string | null;
    trackingUrl?: string | null;
  };
  cancellation?: {
    reason?: string;
    cancelledByRole?: string;
    cancelledAt?: string;
  };
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedOrders {
  items: OrderRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
