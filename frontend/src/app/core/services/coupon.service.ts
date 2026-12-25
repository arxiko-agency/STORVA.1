import { HttpClient, HttpHeaders } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiSuccessResponse } from '../models/api-response.model';
import { CouponDiscountType, CouponRecord, CreateCouponPayload } from '../models/coupon.model';
import { ApiService } from './api.service';
import { CartService } from './cart.service';

@Injectable({
  providedIn: 'root',
})
export class CouponService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  private readonly cartService = inject(CartService);

  listCoupons(): Observable<CouponRecord[]> {
    return this.api.get<CouponRecord[]>('/coupons').pipe(map((res) => res.data));
  }

  createCoupon(payload: CreateCouponPayload): Observable<CouponRecord> {
    return this.api.post<CouponRecord>('/coupons', payload).pipe(map((res) => res.data));
  }

  updateCoupon(couponId: string, payload: Partial<CreateCouponPayload>): Observable<CouponRecord> {
    return this.api
      .patch<CouponRecord>(`/coupons/${encodeURIComponent(couponId)}`, payload)
      .pipe(map((res) => res.data));
  }

  toggleStatus(couponId: string, isActive: boolean): Observable<CouponRecord> {
    return this.api
      .patch<CouponRecord>(`/coupons/${encodeURIComponent(couponId)}/status`, { isActive })
      .pipe(map((res) => res.data));
  }

  deleteCoupon(couponId: string): Observable<{ deleted: boolean }> {
    return this.api
      .delete<{ deleted: boolean }>(`/coupons/${encodeURIComponent(couponId)}`)
      .pipe(map((res) => res.data));
  }

  validateStorefrontCoupon(
    slug: string,
    code: string,
    subtotal: number,
  ): Observable<{
    code: string;
    discountType: CouponDiscountType;
    discountValue: number;
    discountAmount: number;
  }> {
    return this.http
      .post<
        ApiSuccessResponse<{
          code: string;
          discountType: CouponDiscountType;
          discountValue: number;
          discountAmount: number;
        }>
      >(
        `${environment.apiBaseUrl}/storefront/${encodeURIComponent(slug)}/coupons/validate`,
        { code, subtotal },
        {
          headers: new HttpHeaders({
            'x-cart-session': this.cartService.getSessionKey(slug),
          }),
          withCredentials: true,
        },
      )
      .pipe(map((res) => res.data));
  }
}
