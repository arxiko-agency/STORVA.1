import { Types } from 'mongoose';
import { OrderModel, ProductModel } from '../models';
import { requireTenantContext } from '../utils/tenantContext';

export type ReportGranularity = 'daily' | 'weekly' | 'monthly';

export interface SalesTrendPoint {
  key: string;
  label: string;
  date: string;
  orders: number;
  sales: number;
  collectedRevenue: number;
}

export interface BestSellingProduct {
  productId: string;
  name: string;
  sku: string;
  unitsSold: number;
  revenue: number;
}

export interface ProductPerformanceRow {
  productId: string;
  name: string;
  sku: string;
  price: number;
  stockQuantity: number;
  unitsSold: number;
  revenue: number;
  revenueSharePct: number;
  isAvailable: boolean;
}

export interface StoreAnalyticsReport {
  days: number;
  from: string;
  to: string;
  granularity: ReportGranularity;
  summary: {
    totalOrders: number;
    totalSales: number;
    collectedRevenue: number;
    pendingPayments: number;
    refundedAmount: number;
    netRevenue: number;
    pendingOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    averageOrderValue: number;
  };
  salesTrends: SalesTrendPoint[];
  bestSellingProducts: BestSellingProduct[];
  productPerformance: ProductPerformanceRow[];
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    customerName: string;
    total: number;
    orderStatus: string;
    paymentStatus: string;
    paymentMethod: string;
    createdAt: string;
  }>;
}

const istDay = (ms: number): string => new Date(ms + 19_800_000).toISOString().slice(0, 10);

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

function groupTrendKey(dayIso: string, granularity: ReportGranularity): { key: string; label: string } {
  if (granularity === 'monthly') {
    const ym = dayIso.slice(0, 7);
    return { key: ym, label: ym };
  }
  if (granularity === 'weekly') {
    const d = new Date(`${dayIso}T00:00:00Z`);
    const day = d.getUTCDay();
    const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff));
    const key = monday.toISOString().slice(0, 10);
    return { key, label: `Wk ${key.slice(5)}` };
  }
  return { key: dayIso, label: dayIso.slice(5) };
}

export function buildStoreAnalyticsFromData(
  days: number,
  orders: Array<{
    _id: unknown;
    orderNumber: string;
    customer: { fullName: string };
    items: Array<{
      productId: unknown;
      sku: string;
      name: string;
      quantity: number;
      lineTotal: number;
    }>;
    pricing: { total: number };
    orderStatus: string;
    paymentStatus: string;
    paymentMethod: string;
    refund?: { amount?: number | null; status?: string };
    refundedAmount?: number;
    createdAt: Date;
  }>,
  products: Array<{
    _id: unknown;
    name: string;
    sku: string;
    price: number;
    salePrice?: number | null;
    stockQuantity: number;
    isAvailable: boolean;
  }>,
  nowMs = Date.now(),
  opts?: { granularity?: ReportGranularity; from?: string; to?: string },
): StoreAnalyticsReport {
  const safeDays = Math.min(365, Math.max(1, Math.round(days)));
  const granularity: ReportGranularity = opts?.granularity ?? 'daily';
  const startMs = opts?.from ? Date.parse(`${opts.from}T00:00:00Z`) : Date.parse(istDay(nowMs)) - (safeDays - 1) * 86_400_000;
  const endMs = opts?.to ? Date.parse(`${opts.to}T00:00:00Z`) : Date.parse(istDay(nowMs));
  const fromStr = new Date(startMs).toISOString().slice(0, 10);
  const toStr = new Date(endMs).toISOString().slice(0, 10);

  // Build continuous daily buckets
  const dailyMap = new Map<string, SalesTrendPoint>();
  for (let ms = startMs; ms <= endMs && dailyMap.size <= 370; ms += 86_400_000) {
    const dayKey = new Date(ms).toISOString().slice(0, 10);
    dailyMap.set(dayKey, {
      key: dayKey,
      label: dayKey.slice(5),
      date: dayKey,
      orders: 0,
      sales: 0,
      collectedRevenue: 0,
    });
  }

  let totalOrders = 0;
  let totalSales = 0;
  let collectedRevenue = 0;
  let pendingPayments = 0;
  let refundedAmount = 0;
  let pendingOrders = 0;
  let completedOrders = 0;
  let cancelledOrders = 0;
  let unpaidCount = 0;

  const productStats = new Map<
    string,
    { productId: string; name: string; sku: string; unitsSold: number; revenue: number }
  >();

  for (const o of orders) {
    const total = Math.max(0, Number(o.pricing?.total ?? 0));
    const isCancelled = o.orderStatus === 'cancelled';
    const isFailed = o.paymentStatus === 'failed';
    // An online order with no money received is not a sale.
    const isUnpaidOnline = o.paymentMethod !== 'cod' && o.paymentStatus === 'pending';

    totalOrders += 1;
    if (!isCancelled && (isFailed || isUnpaidOnline)) unpaidCount += 1;
    if (isCancelled) cancelledOrders += 1;
    if (o.orderStatus === 'delivered') completedOrders += 1;
    if (
      o.orderStatus === 'pending' ||
      o.orderStatus === 'confirmed' ||
      o.orderStatus === 'processing'
    ) {
      pendingOrders += 1;
    }

    if (!isCancelled && !isFailed && !isUnpaidOnline) {
      totalSales += total;
    }
    if (o.paymentStatus === 'paid' || o.paymentStatus === 'refunded') {
      collectedRevenue += total;
    }
    if (o.paymentStatus === 'pending' && !isCancelled) {
      pendingPayments += total;
    }
    // Orders refunded before refundedAmount existed fall back to the single refund record.
    const refunded = Math.min(
      total,
      o.refundedAmount || (o.paymentStatus === 'refunded' ? Number(o.refund?.amount ?? total) || total : 0),
    );
    refundedAmount += refunded;

    const dayKey = istDay(new Date(o.createdAt).getTime());
    const bucket = dailyMap.get(dayKey);
    if (bucket && !isCancelled && !isFailed && !isUnpaidOnline) {
      bucket.orders += 1;
      bucket.sales = r2(bucket.sales + total);
      if (o.paymentStatus === 'paid') {
        bucket.collectedRevenue = r2(bucket.collectedRevenue + total - refunded);
      }
    }

    if (!isCancelled && !isFailed && !isUnpaidOnline) {
      for (const item of o.items ?? []) {
        const pid = String(item.productId);
        const existing = productStats.get(pid) ?? {
          productId: pid,
          name: item.name,
          sku: item.sku,
          unitsSold: 0,
          revenue: 0,
        };
        existing.unitsSold += Number(item.quantity ?? 0);
        existing.revenue = r2(existing.revenue + Number(item.lineTotal ?? 0));
        productStats.set(pid, existing);
      }
    }
  }

  const netRevenue = r2(Math.max(0, collectedRevenue - refundedAmount));
  const nonCancelledCount = Math.max(0, totalOrders - cancelledOrders - unpaidCount);
  const averageOrderValue = nonCancelledCount > 0 ? r2(totalSales / nonCancelledCount) : 0;

  const bestSellingProducts = Array.from(productStats.values())
    .sort((a, b) => b.unitsSold - a.unitsSold || b.revenue - a.revenue)
    .slice(0, 10);

  const totalProductRev = Array.from(productStats.values()).reduce(
    (sum, p) => sum + p.revenue,
    0,
  );

  const productPerformance: ProductPerformanceRow[] = products
    .map((p) => {
      const pid = String(p._id);
      const stat = productStats.get(pid);
      const rev = stat?.revenue ?? 0;
      return {
        productId: pid,
        name: p.name,
        sku: p.sku,
        price: p.salePrice ?? p.price,
        stockQuantity: p.stockQuantity,
        unitsSold: stat?.unitsSold ?? 0,
        revenue: rev,
        revenueSharePct: totalProductRev > 0 ? r2((rev / totalProductRev) * 100) : 0,
        isAvailable: p.isAvailable,
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold)
    .slice(0, 25);

  const recentOrders = [...orders]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 10)
    .map((o) => ({
      id: String(o._id),
      orderNumber: o.orderNumber,
      customerName: o.customer?.fullName ?? 'Customer',
      total: o.pricing?.total ?? 0,
      orderStatus: o.orderStatus,
      paymentStatus: o.paymentStatus,
      paymentMethod: o.paymentMethod,
      createdAt: new Date(o.createdAt).toISOString(),
    }));

  const groupedMap = new Map<string, SalesTrendPoint>();
  for (const pt of dailyMap.values()) {
    const { key, label } = groupTrendKey(pt.date, granularity);
    const existing = groupedMap.get(key) ?? {
      key,
      label,
      date: pt.date,
      orders: 0,
      sales: 0,
      collectedRevenue: 0,
    };
    existing.orders += pt.orders;
    existing.sales = r2(existing.sales + pt.sales);
    existing.collectedRevenue = r2(existing.collectedRevenue + pt.collectedRevenue);
    groupedMap.set(key, existing);
  }

  return {
    days: safeDays,
    from: fromStr,
    to: toStr,
    granularity,
    summary: {
      totalOrders,
      totalSales: r2(totalSales),
      collectedRevenue: r2(collectedRevenue),
      pendingPayments: r2(pendingPayments),
      refundedAmount: r2(refundedAmount),
      netRevenue,
      pendingOrders,
      completedOrders,
      cancelledOrders,
      averageOrderValue,
    },
    salesTrends: Array.from(groupedMap.values()),
    bestSellingProducts,
    productPerformance,
    recentOrders,
  };
}

export async function getStoreAnalytics(
  days = 30,
  opts?: { granularity?: ReportGranularity; from?: string; to?: string },
): Promise<StoreAnalyticsReport> {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);
  const safeDays = Math.min(365, Math.max(1, Math.round(days)));

  const since = opts?.from
    ? new Date(`${opts.from}T00:00:00.000+05:30`)
    : new Date(`${istDay(Date.now() - (safeDays - 1) * 86_400_000)}T00:00:00.000+05:30`);

  const until = opts?.to
    ? new Date(`${opts.to}T23:59:59.999+05:30`)
    : new Date();

  const [orders, products] = await Promise.all([
    OrderModel.find({
      tenantId: tenantObjectId,
      createdAt: { $gte: since, $lte: until },
    })
      .select('orderNumber customer.fullName items pricing.total orderStatus paymentStatus paymentMethod refund refundedAmount createdAt')
      .sort({ createdAt: -1 })
      .lean()
      .exec(),
    ProductModel.find({
      tenantId: tenantObjectId,
      deletedAt: null,
    })
      .select('name sku price salePrice stockQuantity isAvailable')
      .lean()
      .exec(),
  ]);

  return buildStoreAnalyticsFromData(safeDays, orders, products, Date.now(), opts);
}
