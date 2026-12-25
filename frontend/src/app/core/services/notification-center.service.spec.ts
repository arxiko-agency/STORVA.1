import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { NotificationCenterService } from './notification-center.service';

describe('NotificationCenterService', () => {
  let service: NotificationCenterService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(NotificationCenterService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads notifications, updates unreadCount, and marks notifications read', () => {
    service.listNotifications().subscribe((res) => {
      expect(res.unreadCount).toBe(2);
      expect(service.unreadCount()).toBe(2);
    });

    const listReq = httpMock.expectOne(`${environment.apiBaseUrl}/notifications`);
    expect(listReq.request.method).toBe('GET');
    listReq.flush({
      success: true,
      data: {
        unreadCount: 2,
        items: [{ id: 'n1', kind: 'new_order', title: 'Order', body: 'New', createdAt: '' }],
      },
    });

    service.markRead(['n1']).subscribe((res) => {
      expect(res.updated).toBe(1);
    });

    const readReq = httpMock.expectOne(`${environment.apiBaseUrl}/notifications/read`);
    expect(readReq.request.method).toBe('POST');
    readReq.flush({ success: true, data: { updated: 1 } });
  });
});
