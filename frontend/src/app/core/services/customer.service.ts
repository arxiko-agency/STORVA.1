import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { OrderRecord } from '../models/order.model';
import { ApiService } from './api.service';

export interface CustomerRecord {
  id: string;
  tenantId: string;
  fullName: string;
  email: string;
  phone: string;
  ordersCount: number;
  totalSpent: number;
  lastOrderAt?: string | null;
  notes?: string;
  tags: string[];
}

export interface PaginatedCustomers {
  items: CustomerRecord[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

@Injectable({
  providedIn: 'root',
})
export class CustomerService {
  private readonly api = inject(ApiService);

  listCustomers(params: { search?: string; tag?: string; page?: number } = {}): Observable<PaginatedCustomers> {
    const q = new URLSearchParams();
    if (params.search) q.set('search', params.search);
    if (params.tag) q.set('tag', params.tag);
    if (params.page) q.set('page', String(params.page));
    const qs = q.toString();
    return this.api
      .get<PaginatedCustomers>(`/customers${qs ? `?${qs}` : ''}`)
      .pipe(map((res) => res.data));
  }

  getCustomerDetail(customerId: string): Observable<{ customer: CustomerRecord; orders: OrderRecord[] }> {
    return this.api
      .get<{ customer: CustomerRecord; orders: OrderRecord[] }>(
        `/customers/${encodeURIComponent(customerId)}`,
      )
      .pipe(map((res) => res.data));
  }

  updateCustomer(customerId: string, payload: { notes?: string; tags?: string[] }): Observable<CustomerRecord> {
    return this.api
      .patch<CustomerRecord>(`/customers/${encodeURIComponent(customerId)}`, payload)
      .pipe(map((res) => res.data));
  }
}
