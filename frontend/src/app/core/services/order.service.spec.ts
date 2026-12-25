import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { OrderService } from './order.service';

describe('OrderService', () => {
  let service: OrderService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OrderService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('lists store orders with filters and updates order status', () => {
    service.listStoreOrders({ status: 'confirmed', page: 1, limit: 15 }).subscribe((res) => {
      expect(res.items.length).toBe(0);
    });

    const listReq = httpMock.expectOne(
      `${environment.apiBaseUrl}/orders?status=confirmed&page=1&limit=15`,
    );
    expect(listReq.request.method).toBe('GET');
    listReq.flush({
      success: true,
      data: { items: [], pagination: { page: 1, limit: 15, total: 0, totalPages: 1 } },
    });

    service
      .updateOrderStatus('o1', { status: 'shipped', courier: 'Delhivery', trackingNumber: 'D123' })
      .subscribe((order) => {
        expect(order.orderStatus).toBe('shipped');
      });

    const patchReq = httpMock.expectOne(`${environment.apiBaseUrl}/orders/o1/status`);
    expect(patchReq.request.method).toBe('PATCH');
    patchReq.flush({
      success: true,
      data: { id: 'o1', orderStatus: 'shipped' },
    });
  });
});
