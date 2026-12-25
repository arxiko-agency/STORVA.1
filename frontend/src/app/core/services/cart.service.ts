import { HttpClient, HttpHeaders } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { AsyncSubject, catchError, concatMap, defer, finalize, map, Observable, of, tap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiSuccessResponse } from '../models/api-response.model';
import {
  CheckoutQuote,
  OrderConfirmation,
  PlaceOrderPayload,
  StoreCart,
} from '../models/cart.model';

/** Local estimate until the server replies. A brand-new line only bumps the badge count. */
function withQuantity(cart: StoreCart, id: string, next: (q: number) => number): StoreCart {
  const found = cart.items.find((i) => i.productId === id);
  const quantity = Math.max(0, next(found?.quantity ?? 0));
  const delta = quantity - (found?.quantity ?? 0);
  const items = cart.items
    .map((i) => (i === found ? { ...i, quantity, lineTotal: i.unitPrice * quantity } : i))
    .filter((i) => i.quantity > 0);
  return {
    ...cart,
    items,
    itemCount: Math.max(0, cart.itemCount + delta),
    subtotal: cart.subtotal + delta * (found?.unitPrice ?? 0),
  };
}

@Injectable({
  providedIn: 'root',
})
export class CartService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiBaseUrl;

  readonly cart = signal<StoreCart | null>(null);
  readonly itemCount = computed(() => this.cart()?.itemCount ?? 0);

  /**
   * Returns a persistent, store-isolated cart session key (`storva_cart_session:<slug>`).
   */
  getSessionKey(slug: string): string {
    const storageKey = `storva_cart_session:${slug.toLowerCase()}`;
    if (typeof localStorage === 'undefined') {
      return `ssr_${slug.toLowerCase()}_session`;
    }
    let existing = localStorage.getItem(storageKey);
    if (!existing || existing.length < 8) {
      const rand =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
      existing = rand;
      localStorage.setItem(storageKey, existing);
    }
    return existing;
  }

  private headersFor(slug: string): HttpHeaders {
    return new HttpHeaders({
      'x-cart-session': this.getSessionKey(slug),
    });
  }

  loadCart(slug: string): Observable<StoreCart> {
    return this.http
      .get<ApiSuccessResponse<StoreCart>>(
        `${this.baseUrl}/storefront/${encodeURIComponent(slug)}/cart`,
        { headers: this.headersFor(slug) },
      )
      .pipe(
        map((res) => res.data),
        tap((cart) => this.cart.set(cart)),
      );
  }

  private pending = 0;
  private tail: Observable<unknown> = of(null);

  /** Completes once every queued cart change has reached the server. */
  whenSettled(): Observable<unknown> {
    return this.tail;
  }

  private url(slug: string, productId?: string): string {
    const base = `${this.baseUrl}/storefront/${encodeURIComponent(slug)}/cart/items`;
    return productId ? `${base}/${encodeURIComponent(productId)}` : base;
  }

  /** Shows the change at once, sends changes one at a time, and restores the server cart on error. */
  private mutate(
    slug: string,
    productId: string,
    next: (quantity: number) => number,
    request: Observable<ApiSuccessResponse<StoreCart>>,
  ): Observable<StoreCart> {
    return defer(() => {
      const before = this.cart();
      if (before?.storeSlug === slug) this.cart.set(withQuantity(before, productId, next));
      const previous = this.tail;
      const done = new AsyncSubject<null>();
      this.tail = done;
      this.pending++;
      return previous.pipe(
        concatMap(() => request),
        map((res) => res.data),
        tap((cart) => {
          if (this.pending === 1) this.cart.set(cart);
        }),
        catchError((error) =>
          this.loadCart(slug).pipe(
            catchError(() => of(this.cart.set(before))),
            concatMap(() => throwError(() => error)),
          ),
        ),
        finalize(() => {
          this.pending--;
          done.next(null);
          done.complete();
        }),
      );
    });
  }

  addItem(slug: string, productId: string, quantity = 1): Observable<StoreCart> {
    return this.mutate(slug, productId, (q) => q + quantity,
      this.http.post<ApiSuccessResponse<StoreCart>>(this.url(slug), { productId, quantity }, { headers: this.headersFor(slug) }));
  }

  updateQuantity(slug: string, productId: string, quantity: number): Observable<StoreCart> {
    return this.mutate(slug, productId, () => quantity,
      this.http.patch<ApiSuccessResponse<StoreCart>>(this.url(slug, productId), { quantity }, { headers: this.headersFor(slug) }));
  }

  removeItem(slug: string, productId: string): Observable<StoreCart> {
    return this.mutate(slug, productId, () => 0,
      this.http.delete<ApiSuccessResponse<StoreCart>>(this.url(slug, productId), { headers: this.headersFor(slug) }));
  }

  setReminderConsent(
    slug: string,
    body: { consent: boolean; email?: string; onStoreHost?: boolean },
  ): Observable<{ saved: boolean }> {
    return this.http
      .post<ApiSuccessResponse<{ saved: boolean }>>(
        `${this.baseUrl}/storefront/${encodeURIComponent(slug)}/cart/reminder-consent`,
        body,
        { headers: this.headersFor(slug) },
      )
      .pipe(map((res) => res.data));
  }

  getCheckoutQuote(
    slug: string,
    couponCode?: string,
    delivery: { shippingState?: string; shippingMethodId?: string } = {},
  ): Observable<CheckoutQuote> {
    return this.http
      .post<ApiSuccessResponse<CheckoutQuote>>(
        `${this.baseUrl}/storefront/${encodeURIComponent(slug)}/checkout/quote`,
        {
          ...(couponCode ? { couponCode } : {}),
          ...(delivery.shippingState ? { shippingState: delivery.shippingState } : {}),
          ...(delivery.shippingMethodId ? { shippingMethodId: delivery.shippingMethodId } : {}),
        },
        { headers: this.headersFor(slug) },
      )
      .pipe(map((res) => res.data));
  }

  placeOrder(
    slug: string,
    payload: PlaceOrderPayload,
    idempotencyKey?: string,
  ): Observable<OrderConfirmation> {
    let headers = this.headersFor(slug);
    if (idempotencyKey) {
      headers = headers.set('x-idempotency-key', idempotencyKey);
    }
    return this.http
      .post<ApiSuccessResponse<OrderConfirmation>>(
        `${this.baseUrl}/storefront/${encodeURIComponent(slug)}/checkout`,
        payload,
        { headers },
      )
      .pipe(
        map((res) => res.data),
        tap(() => this.cart.set(null)),
      );
  }
}
