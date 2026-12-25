import { HttpClient, HttpHeaders } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiSuccessResponse } from '../models/api-response.model';
import {
  OrderRecord,
  OrderStatus,
  PaginatedOrders,
  PaymentStatus,
} from '../models/order.model';
import { ApiService } from './api.service';
import { CartService } from './cart.service';

@Injectable({
  providedIn: 'root',
})
export class OrderService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  private readonly cartService = inject(CartService);

  listStoreOrders(filters?: {
    status?: OrderStatus;
    paymentStatus?: PaymentStatus;
    search?: string;
    page?: number;
    limit?: number;
  }): Observable<PaginatedOrders> {
    const params: Record<string, string | number> = {};
    if (filters?.status) params['status'] = filters.status;
    if (filters?.paymentStatus) params['paymentStatus'] = filters.paymentStatus;
    if (filters?.search) params['search'] = filters.search;
    if (filters?.page) params['page'] = filters.page;
    if (filters?.limit) params['limit'] = filters.limit;

    return this.api.get<PaginatedOrders>('/orders', params).pipe(map((res) => res.data));
  }

  getStoreOrder(orderId: string): Observable<OrderRecord> {
    return this.api.get<OrderRecord>(`/orders/${orderId}`).pipe(map((res) => res.data));
  }

  updateOrderStatus(
    orderId: string,
    payload: {
      status: OrderStatus;
      note?: string;
      courier?: string;
      trackingNumber?: string;
      trackingUrl?: string;
    },
  ): Observable<OrderRecord> {
    return this.api
      .patch<OrderRecord>(`/orders/${orderId}/status`, payload)
      .pipe(map((res) => res.data));
  }

  listCustomerOrders(slug: string): Observable<OrderRecord[]> {
    const headers = new HttpHeaders({
      'x-cart-session': this.cartService.getSessionKey(slug),
    });
    return this.http
      .get<ApiSuccessResponse<OrderRecord[]>>(
        `${environment.apiBaseUrl}/storefront/${encodeURIComponent(slug)}/orders`,
        { headers, withCredentials: true },
      )
      .pipe(map((res) => res.data));
  }

  private shopperHeaders(slug: string): HttpHeaders {
    return new HttpHeaders({ 'x-cart-session': this.cartService.getSessionKey(slug) });
  }

  listMyReviews(slug: string): Observable<{ orderId: string; productId: string }[]> {
    return this.http
      .get<ApiSuccessResponse<{ orderId: string; productId: string }[]>>(
        `${environment.apiBaseUrl}/storefront/${encodeURIComponent(slug)}/reviews/mine`,
        { headers: this.shopperHeaders(slug), withCredentials: true },
      )
      .pipe(map((res) => res.data));
  }

  submitReview(
    slug: string,
    orderId: string,
    body: { productId: string; rating: number; text: string },
  ): Observable<unknown> {
    return this.http.post(
      `${environment.apiBaseUrl}/storefront/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/reviews`,
      body,
      { headers: this.shopperHeaders(slug), withCredentials: true },
    );
  }

  cancelCustomerOrder(slug: string, orderId: string, reason?: string): Observable<OrderRecord> {
    const headers = new HttpHeaders({
      'x-cart-session': this.cartService.getSessionKey(slug),
    });
    return this.http
      .post<ApiSuccessResponse<OrderRecord>>(
        `${environment.apiBaseUrl}/storefront/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/cancel`,
        { reason },
        { headers, withCredentials: true },
      )
      .pipe(map((res) => res.data));
  }

  getStoreInvoice(orderId: string): Observable<{
    invoiceNumber: string;
    financialYear: string;
    issuedAt: string;
    orderNumber: string;
    seller: { storeName: string; legalName: string; gstin: string | null; address: string; state: string | null };
    buyer: { fullName: string; email: string; phone: string };
    taxBreakdown: {
      subtotal: number;
      discountAmount: number;
      shippingFee: number;
      taxRate: number;
      taxAmount: number;
      cgst: number;
      sgst: number;
      igst: number;
      total: number;
      amountInWords: string;
    };
  }> {
    return this.api
      .get<{
        invoiceNumber: string;
        financialYear: string;
        issuedAt: string;
        orderNumber: string;
        seller: { storeName: string; legalName: string; gstin: string | null; address: string; state: string | null };
        buyer: { fullName: string; email: string; phone: string };
        taxBreakdown: {
          subtotal: number;
          discountAmount: number;
          shippingFee: number;
          taxRate: number;
          taxAmount: number;
          cgst: number;
          sgst: number;
          igst: number;
          total: number;
          amountInWords: string;
        };
      }>(`/orders/${encodeURIComponent(orderId)}/invoice`)
      .pipe(map((res) => res.data));
  }
}
