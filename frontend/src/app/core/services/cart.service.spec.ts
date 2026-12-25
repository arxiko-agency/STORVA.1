import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { CartService } from './cart.service';

describe('CartService', () => {
  let service: CartService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CartService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('isolates cart session keys per store slug and sends x-cart-session header', () => {
    const sessA = service.getSessionKey('store-a');
    const sessB = service.getSessionKey('store-b');
    expect(sessA).not.toBe(sessB);

    service.addItem('store-a', 'p1', 2).subscribe((cart) => {
      expect(cart.itemCount).toBe(2);
      expect(cart.subtotal).toBe(600);
    });

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/storefront/store-a/cart/items`);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('x-cart-session')).toBe(sessA);
    req.flush({
      success: true,
      data: {
        storeSlug: 'store-a',
        currency: 'INR',
        items: [],
        itemCount: 2,
        subtotal: 600,
        hasStockIssues: false,
      },
    });
  });

  it('updates quantity, removes items, and sends x-idempotency-key on placeOrder', () => {
    const sess = service.getSessionKey('store-a');

    service.updateQuantity('store-a', 'p1', 3).subscribe((cart) => {
      expect(cart.itemCount).toBe(3);
    });
    const patchReq = httpMock.expectOne(`${environment.apiBaseUrl}/storefront/store-a/cart/items/p1`);
    expect(patchReq.request.method).toBe('PATCH');
    patchReq.flush({
      success: true,
      data: { storeSlug: 'store-a', currency: 'INR', items: [], itemCount: 3, subtotal: 900, hasStockIssues: false },
    });

    service.removeItem('store-a', 'p1').subscribe((cart) => {
      expect(cart.itemCount).toBe(0);
    });
    const delReq = httpMock.expectOne(`${environment.apiBaseUrl}/storefront/store-a/cart/items/p1`);
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush({
      success: true,
      data: { storeSlug: 'store-a', currency: 'INR', items: [], itemCount: 0, subtotal: 0, hasStockIssues: false },
    });

    service
      .placeOrder(
        'store-a',
        {
          customer: { fullName: 'Diya', email: 'diya@test.com', phone: '9876543210' },
          shippingAddress: {
            line1: '12 MG Road',
            city: 'Kochi',
            state: 'Kerala',
            postalCode: '682001',
            country: 'India',
          },
          sameAsShipping: true,
          paymentMethod: 'cod',
        },
        'idem-123',
      )
      .subscribe((order) => {
        expect(order.orderNumber).toBe('STR-100');
      });

    const orderReq = httpMock.expectOne(`${environment.apiBaseUrl}/storefront/store-a/checkout`);
    expect(orderReq.request.method).toBe('POST');
    expect(orderReq.request.headers.get('x-cart-session')).toBe(sess);
    expect(orderReq.request.headers.get('x-idempotency-key')).toBe('idem-123');
    orderReq.flush({
      success: true,
      data: {
        id: 'o1',
        orderNumber: 'STR-100',
        orderStatus: 'confirmed',
        paymentStatus: 'pending',
        paymentMethod: 'cod',
        pricing: { subtotal: 900, shippingFee: 0, taxRate: 18, taxAmount: 162, total: 1062, currency: 'INR' },
        items: [],
        createdAt: '',
      },
    });
  });
});
