import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { PaymentService } from './payment.service';

describe('PaymentService', () => {
  let service: PaymentService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(PaymentService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('creates backend payment order, verifies signature, and updates COD status', () => {
    service.createPaymentSession('store-a', 'o1').subscribe((session) => {
      expect(session.gatewayOrderId).toBe('order_test_123');
    });

    const createReq = httpMock.expectOne(
      `${environment.apiBaseUrl}/storefront/store-a/orders/o1/pay/create`,
    );
    expect(createReq.request.method).toBe('POST');
    createReq.flush({
      success: true,
      data: {
        orderId: 'o1',
        orderNumber: 'STR-1',
        keyId: 'rzp_test_storva_sandbox',
        gatewayOrderId: 'order_test_123',
        amountPaise: 50000,
        currency: 'INR',
        mode: 'test',
        isSimulatedTest: true,
      },
    });

    service
      .verifyPayment('store-a', 'o1', {
        razorpayOrderId: 'order_test_123',
        razorpayPaymentId: 'pay_test_123',
        razorpaySignature: 'sig_1234567890',
      })
      .subscribe((order) => {
        expect(order.paymentStatus).toBe('paid');
      });

    const verifyReq = httpMock.expectOne(
      `${environment.apiBaseUrl}/storefront/store-a/orders/o1/pay/verify`,
    );
    expect(verifyReq.request.method).toBe('POST');
    verifyReq.flush({
      success: true,
      data: { id: 'o1', paymentStatus: 'paid', orderStatus: 'confirmed' },
    });

    service.updateCodPaymentStatus('o2', 'paid', 'Collected').subscribe((order) => {
      expect(order.paymentStatus).toBe('paid');
    });

    const codReq = httpMock.expectOne(`${environment.apiBaseUrl}/orders/o2/payment-status`);
    expect(codReq.request.method).toBe('PATCH');
    codReq.flush({ success: true, data: { id: 'o2', paymentStatus: 'paid' } });
  });
});
