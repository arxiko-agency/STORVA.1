import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { AnalyticsService } from './analytics.service';

describe('AnalyticsService', () => {
  let service: AnalyticsService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AnalyticsService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('fetches store analytics for the requested day window', () => {
    service.getStoreAnalytics(7).subscribe((report) => {
      expect(report.summary.totalOrders).toBe(4);
    });

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/analytics?days=7`);
    expect(req.request.method).toBe('GET');
    req.flush({
      success: true,
      data: {
        days: 7,
        summary: { totalOrders: 4, totalSales: 1200 },
        salesTrends: [],
        bestSellingProducts: [],
        productPerformance: [],
        recentOrders: [],
      },
    });
  });
});
