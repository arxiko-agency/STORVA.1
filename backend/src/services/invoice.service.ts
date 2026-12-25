import { Types } from 'mongoose';
import { OrderModel, TenantModel } from '../models';
import { AppError } from '../utils/AppError';
import { financialYearLabel, rupeesInWords } from '../utils/pricing';
import { requireTenantContext } from '../utils/tenantContext';
import { resolveActiveStoreForShop, validateSessionKey } from './cart.service';

export interface OrderInvoiceDto {
  invoiceNumber: string;
  financialYear: string;
  issuedAt: string;
  orderNumber: string;
  orderStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  seller: {
    storeName: string;
    legalName: string;
    gstin: string | null;
    address: string;
    state: string | null;
  };
  buyer: {
    fullName: string;
    email: string;
    phone: string;
    shippingAddress: {
      line1: string;
      line2?: string;
      city: string;
      state: string;
      postalCode: string;
      country: string;
    };
  };
  items: Array<{
    name: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  taxBreakdown: {
    subtotal: number;
    discountAmount: number;
    couponCode: string | null;
    shippingFee: number;
    taxRate: number;
    taxAmount: number;
    cgst: number;
    sgst: number;
    igst: number;
    pricesIncludeGst: boolean;
    total: number;
    currency: string;
    amountInWords: string;
  };
}

function buildInvoiceDto(
  order: {
    orderNumber: string;
    orderStatus: string;
    paymentMethod: string;
    paymentStatus: string;
    createdAt: Date;
    customer: { fullName: string; email: string; phone: string };
    shippingAddress: {
      line1: string;
      line2?: string;
      city: string;
      state: string;
      postalCode: string;
      country: string;
    };
    items: Array<{
      name: string;
      sku: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }>;
    pricing: {
      subtotal: number;
      discountAmount?: number;
      couponCode?: string | null;
      shippingFee: number;
      taxRate: number;
      taxAmount: number;
      cgst?: number;
      sgst?: number;
      igst?: number;
      pricesIncludeGst?: boolean;
      total: number;
      currency: string;
    };
  },
  store: {
    name: string;
    settings?: {
      legalBusinessName?: string | null;
      gstin?: string | null;
      addressLine1?: string | null;
      city?: string | null;
      state?: string | null;
      postalCode?: string | null;
      invoicePrefix?: string;
    };
  },
): OrderInvoiceDto {
  const created = order.createdAt ? new Date(order.createdAt) : new Date();
  const fy = financialYearLabel(created);
  const prefix = store.settings?.invoicePrefix || 'INV';
  const invoiceNumber = `${prefix}-${fy}-${order.orderNumber}`;

  const sellerState = store.settings?.state ?? null;
  const isIntra =
    Boolean(sellerState && order.shippingAddress.state) &&
    sellerState!.trim().toLowerCase() === order.shippingAddress.state.trim().toLowerCase();

  const taxAmount = order.pricing.taxAmount ?? 0;
  const cgst =
    typeof order.pricing.cgst === 'number'
      ? order.pricing.cgst
      : isIntra
        ? Math.round((taxAmount / 2) * 100) / 100
        : 0;
  const sgst =
    typeof order.pricing.sgst === 'number'
      ? order.pricing.sgst
      : isIntra
        ? Math.round((taxAmount - cgst) * 100) / 100
        : 0;
  const igst =
    typeof order.pricing.igst === 'number'
      ? order.pricing.igst
      : !isIntra
        ? taxAmount
        : 0;

  const addrParts = [
    store.settings?.addressLine1,
    store.settings?.city,
    store.settings?.state,
    store.settings?.postalCode,
  ].filter(Boolean);

  return {
    invoiceNumber,
    financialYear: fy,
    issuedAt: created.toISOString(),
    orderNumber: order.orderNumber,
    orderStatus: order.orderStatus,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    seller: {
      storeName: store.name,
      legalName: store.settings?.legalBusinessName || store.name,
      gstin: store.settings?.gstin ?? null,
      address: addrParts.join(', ') || 'India',
      state: sellerState,
    },
    buyer: {
      fullName: order.customer.fullName,
      email: order.customer.email,
      phone: order.customer.phone,
      shippingAddress: order.shippingAddress,
    },
    items: order.items.map((i) => ({
      name: i.name,
      sku: i.sku,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      lineTotal: i.lineTotal,
    })),
    taxBreakdown: {
      subtotal: order.pricing.subtotal,
      discountAmount: order.pricing.discountAmount ?? 0,
      couponCode: order.pricing.couponCode ?? null,
      shippingFee: order.pricing.shippingFee,
      taxRate: order.pricing.taxRate,
      taxAmount,
      cgst,
      sgst,
      igst,
      pricesIncludeGst: Boolean(order.pricing.pricesIncludeGst),
      total: order.pricing.total,
      currency: order.pricing.currency || 'INR',
      amountInWords: rupeesInWords(order.pricing.total),
    },
  };
}

export async function getStoreOrderInvoice(orderId: string): Promise<OrderInvoiceDto> {
  const { tenantId } = requireTenantContext();
  if (!Types.ObjectId.isValid(orderId)) {
    throw new AppError('Invalid order identifier', 400, 'INVALID_ORDER_ID');
  }

  const [order, store] = await Promise.all([
    OrderModel.findOne({ _id: orderId, tenantId: new Types.ObjectId(tenantId) }).lean().exec(),
    TenantModel.findById(tenantId).lean().exec(),
  ]);

  if (!order || !store) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }

  return buildInvoiceDto(order, store);
}

export async function getCustomerOrderInvoice(
  slug: string,
  orderId: string,
  sessionKey: string,
  customerId?: string | null,
): Promise<OrderInvoiceDto> {
  const store = await resolveActiveStoreForShop(slug);
  if (!Types.ObjectId.isValid(orderId)) {
    throw new AppError('Invalid order identifier', 400, 'INVALID_ORDER_ID');
  }
  const validKey = validateSessionKey(sessionKey);
  const orConds: Array<Record<string, unknown>> = [{ sessionKey: validKey }];
  if (customerId && Types.ObjectId.isValid(customerId)) {
    orConds.push({ customerId: new Types.ObjectId(customerId) });
  }

  const order = await OrderModel.findOne({
    _id: orderId,
    tenantId: new Types.ObjectId(String(store._id)),
    $or: orConds,
  })
    .lean()
    .exec();

  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }

  return buildInvoiceDto(order, store);
}
