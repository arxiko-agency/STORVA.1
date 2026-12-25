import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { CatalogService } from './catalog.service';

describe('CatalogService', () => {
  let service: CatalogService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CatalogService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('creates a product and updates inventory via API', () => {
    service
      .createProduct({ name: 'Botanical Serum', sku: 'BS-01', price: 899, stockQuantity: 15 })
      .subscribe((prod) => {
        expect(prod.sku).toBe('BS-01');
        expect(prod.stockQuantity).toBe(15);
      });

    const createReq = httpMock.expectOne(`${environment.apiBaseUrl}/products`);
    expect(createReq.request.method).toBe('POST');
    createReq.flush({
      success: true,
      data: {
        id: 'p1',
        tenantId: 't1',
        name: 'Botanical Serum',
        slug: 'botanical-serum',
        sku: 'BS-01',
        price: 899,
        images: [],
        categoryIds: [],
        stockQuantity: 15,
        lowStockThreshold: 5,
        trackInventory: true,
        isAvailable: true,
        isActive: true,
        status: 'active',
        createdAt: '',
        updatedAt: '',
      },
    });
  });

  it('fetches paginated products with stockStatus filter', () => {
    service.listProducts({ stockStatus: 'low_stock', page: 2, limit: 12 }).subscribe((res) => {
      expect(res.pagination.page).toBe(2);
      expect(res.items.length).toBe(0);
    });

    const req = httpMock.expectOne(
      `${environment.apiBaseUrl}/products?stockStatus=low_stock&page=2&limit=12`,
    );
    expect(req.request.method).toBe('GET');
    req.flush({
      success: true,
      data: {
        items: [],
        pagination: { page: 2, limit: 12, total: 12, totalPages: 2 },
      },
    });
  });
});
