import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { CouponService } from './coupon.service';

describe('CouponService', () => {
  let service: CouponService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CouponService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('creates and toggles a store coupon', () => {
    service
      .createCoupon({ code: 'SAVE15', discountType: 'percent', discountValue: 15 })
      .subscribe((c) => {
        expect(c.code).toBe('SAVE15');
      });

    const createReq = httpMock.expectOne(`${environment.apiBaseUrl}/coupons`);
    expect(createReq.request.method).toBe('POST');
    createReq.flush({ success: true, data: { id: 'c1', code: 'SAVE15', isActive: true } });

    service.toggleStatus('c1', false).subscribe((c) => {
      expect(c.isActive).toBeFalse();
    });

    const toggleReq = httpMock.expectOne(`${environment.apiBaseUrl}/coupons/c1/status`);
    expect(toggleReq.request.method).toBe('PATCH');
    toggleReq.flush({ success: true, data: { id: 'c1', code: 'SAVE15', isActive: false } });
  });
});
