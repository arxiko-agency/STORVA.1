import { HttpClient, HttpHeaders } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiSuccessResponse } from '../models/api-response.model';
import { OrderRecord, PaymentStatus } from '../models/order.model';
import { ApiService } from './api.service';
import { CartService } from './cart.service';

export interface PaymentSessionResponse {
  orderId: string;
  orderNumber: string;
  keyId: string;
  gatewayOrderId: string;
  amountPaise: number;
  currency: string;
  mode: 'test' | 'live';
  isSimulatedTest: boolean;
  testPaymentIdHint?: string;
  testSignatureHint?: string;
}

@Injectable({
  providedIn: 'root',
})
export class PaymentService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  private readonly cartService = inject(CartService);

  private sessionHeaders(slug: string): HttpHeaders {
    return new HttpHeaders({
      'x-cart-session': this.cartService.getSessionKey(slug),
    });
  }

  createPaymentSession(slug: string, orderId: string): Observable<PaymentSessionResponse> {
    return this.http
      .post<ApiSuccessResponse<PaymentSessionResponse>>(
        `${environment.apiBaseUrl}/storefront/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/pay/create`,
        {},
        { headers: this.sessionHeaders(slug), withCredentials: true },
      )
      .pipe(map((res) => res.data));
  }

  verifyPayment(
    slug: string,
    orderId: string,
    payload: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    },
  ): Observable<OrderRecord> {
    return this.http
      .post<ApiSuccessResponse<OrderRecord>>(
        `${environment.apiBaseUrl}/storefront/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/pay/verify`,
        payload,
        { headers: this.sessionHeaders(slug), withCredentials: true },
      )
      .pipe(map((res) => res.data));
  }

  reportPaymentFailure(
    slug: string,
    orderId: string,
    payload: { reason?: string; cancelled?: boolean },
  ): Observable<OrderRecord> {
    return this.http
      .post<ApiSuccessResponse<OrderRecord>>(
        `${environment.apiBaseUrl}/storefront/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/pay/fail`,
        payload,
        { headers: this.sessionHeaders(slug), withCredentials: true },
      )
      .pipe(map((res) => res.data));
  }

  updateCodPaymentStatus(
    orderId: string,
    paymentStatus: PaymentStatus,
    note?: string,
  ): Observable<OrderRecord> {
    return this.api
      .patch<OrderRecord>(`/orders/${encodeURIComponent(orderId)}/payment-status`, {
        paymentStatus,
        note,
      })
      .pipe(map((res) => res.data));
  }

  refundOrder(
    orderId: string,
    payload: { amount?: number; reason?: string },
  ): Observable<OrderRecord> {
    return this.api
      .post<OrderRecord>(`/orders/${encodeURIComponent(orderId)}/refund`, payload)
      .pipe(map((res) => res.data));
  }
}
