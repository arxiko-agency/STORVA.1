import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { PlanId, StorvaPlan, SubscriptionStatus } from '../models/subscription.model';
import { ApiService } from './api.service';

export interface AdminStoreRow {
  id: string;
  ownerId: string | null;
  name: string;
  slug: string;
  domain: string;
  ownerEmail: string;
  status: 'trial' | 'active' | 'inactive' | 'suspended';
  planId: PlanId;
  subscriptionStatus: SubscriptionStatus;
  currentPeriodEnd: string | null;
  createdAt: string;
}

export interface AdminOverview {
  metrics: {
    totalUsers: number;
    totalStores: number;
    activeStores: number;
    inactiveStores: number;
    trialStores: number;
    suspendedStores: number;
    totalCustomers: number;
    activePaidSubscriptions: number;
    totalOrders: number;
    platformRevenue: number;
  };
  subscriptionBreakdown: Record<PlanId, number>;
  plans: StorvaPlan[];
  stores: AdminStoreRow[];
}

@Injectable({
  providedIn: 'root',
})
export class AdminService {
  private readonly api = inject(ApiService);

  getOverview(): Observable<AdminOverview> {
    return this.api.get<AdminOverview>('/admin/overview').pipe(map((res) => res.data));
  }

  setStoreStatus(
    storeId: string,
    status: 'trial' | 'active' | 'inactive' | 'suspended',
  ): Observable<AdminStoreRow> {
    return this.api
      .patch<AdminStoreRow>(`/admin/stores/${encodeURIComponent(storeId)}/status`, { status })
      .pipe(map((res) => res.data));
  }

  updateOwnerSubscription(
    ownerId: string,
    payload: { planId: PlanId; status: SubscriptionStatus; refunded?: boolean },
  ): Observable<unknown> {
    return this.api
      .patch<unknown>(`/admin/subscriptions/${encodeURIComponent(ownerId)}`, payload)
      .pipe(map((res) => res.data));
  }
}
