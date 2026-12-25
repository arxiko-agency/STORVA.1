import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ApiService } from './api.service';

export type ReportGranularity = 'daily' | 'weekly' | 'monthly';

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
  salesTrends: Array<{
    key: string;
    label: string;
    date: string;
    orders: number;
    sales: number;
    collectedRevenue: number;
  }>;
  bestSellingProducts: Array<{
    productId: string;
    name: string;
    sku: string;
    unitsSold: number;
    revenue: number;
  }>;
  productPerformance: Array<{
    productId: string;
    name: string;
    sku: string;
    price: number;
    stockQuantity: number;
    unitsSold: number;
    revenue: number;
    revenueSharePct: number;
    isAvailable: boolean;
  }>;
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

export interface TodaySummary {
  ordersToday: number;
  revenueToday: number;
  toConfirm: number;
  toShip: number;
  fulfilment: Array<{ status: string; count: number }>;
  setup: Array<{ label: string; done: boolean }>;
}

@Injectable({
  providedIn: 'root',
})
export class AnalyticsService {
  private readonly api = inject(ApiService);

  getToday(): Observable<TodaySummary> {
    return this.api.get<TodaySummary>('/analytics/today').pipe(map((res) => res.data));
  }

  getStoreAnalytics(
    days = 30,
    opts?: { granularity?: ReportGranularity; from?: string; to?: string },
  ): Observable<StoreAnalyticsReport> {
    const params: Record<string, string | number> = { days };
    if (opts?.granularity) params['granularity'] = opts.granularity;
    if (opts?.from) params['from'] = opts.from;
    if (opts?.to) params['to'] = opts.to;
    return this.api
      .get<StoreAnalyticsReport>('/analytics', params)
      .pipe(map((res) => res.data));
  }
}
