export interface CartItem {
  productId: string;
  sku: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  unitPrice: number;
  regularPrice: number;
  quantity: number;
  lineTotal: number;
  stockQuantity: number;
  trackInventory: boolean;
  isAvailable: boolean;
  stockWarning: string | null;
}

export interface StoreCart {
  storeSlug: string;
  currency: string;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  hasStockIssues: boolean;
}

export interface OrderAddress {
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface CheckoutQuote {
  onlinePaymentAvailable: boolean;
  codAvailable: boolean;
  cartRemindersAvailable?: boolean;
  shippingMethods?: Array<{ id: string; name: string; rate: number; estimatedDays?: string }>;
  store: {
    name: string;
    slug: string;
    domain: string;
  };
  items: CartItem[];
  pricing: {
    subtotal: number;
    discountAmount?: number;
    couponCode?: string | null;
    shippingFee: number;
    taxRate: number;
    taxAmount: number;
    total: number;
    currency: string;
  };
}

export interface PlaceOrderPayload {
  customer: {
    fullName: string;
    email: string;
    phone: string;
  };
  shippingAddress: OrderAddress;
  sameAsShipping: boolean;
  billingAddress?: OrderAddress;
  paymentMethod: 'cod' | 'online';
  couponCode?: string;
  shippingMethodId?: string;
  notes?: string;
}

export interface OrderConfirmation {
  id: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  paymentMethod: string;
  pricing: CheckoutQuote['pricing'];
  items: Array<{
    productId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  createdAt: string;
}
