import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { StorefrontComponent } from './storefront.component';

describe('StorefrontComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StorefrontComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads storefront products and filters by category', () => {
    const fixture = TestBed.createComponent(StorefrontComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();
    comp.slug.set('botanical-studio');
    comp.loadStorefront();

    const req = httpMock.expectOne(
      `${environment.apiBaseUrl}/storefront/botanical-studio?page=1&limit=12`,
    );
    req.flush({
      success: true,
      data: {
        store: {
          id: 's1',
          name: 'Botanical Studio',
          slug: 'botanical-studio',
          domain: 'botanical-studio.storva.online',
          storeUrl: 'https://botanical-studio.storva.online',
          description: 'Natural skincare',
          currency: 'INR',
        },
        theme: {
          tenantId: 's1',
          presetId: 'verdant-classic',
          banner: { showBanner: true, title: 'Welcome', subtitle: 'Pure', ctaLabel: 'Shop' },
          colors: {
            primary: '#163832',
            secondary: '#235347',
            background: '#f6faf7',
            surface: '#ffffff',
            text: '#051f20',
            accent: '#daf1de',
          },
          typography: { headingFont: 'Inter', bodyFont: 'Inter' },
          layout: {
            headerStyle: 'left',
            productColumns: 3,
            cardStyle: 'rounded',
            showSearch: true,
            showCategoryFilter: true,
          },
          announcementBar: { enabled: false, text: '' },
          isPublished: true,
        },
        categories: [
          {
            id: 'c1',
            tenantId: 's1',
            name: 'Serums',
            slug: 'serums',
            isActive: true,
            sortOrder: 0,
            createdAt: '',
            updatedAt: '',
          },
        ],
        products: [
          {
            id: 'p1',
            tenantId: 's1',
            name: 'Glow Serum',
            slug: 'glow-serum',
            sku: 'GS-01',
            price: 999,
            salePrice: 799,
            images: [],
            categoryIds: ['c1'],
            stockQuantity: 5,
            lowStockThreshold: 2,
            trackInventory: true,
            isAvailable: true,
            isActive: true,
            status: 'active',
            createdAt: '',
            updatedAt: '',
          },
        ],
        pagination: { page: 1, limit: 12, total: 1, totalPages: 1 },
      },
    });

    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Botanical Studio');
    expect(el.textContent).toContain('Glow Serum');
    expect(el.textContent).toContain('Serums');

    comp.selectCategory('c1');
    const filterReq = httpMock.expectOne(
      `${environment.apiBaseUrl}/storefront/botanical-studio?categoryId=c1&page=1&limit=12`,
    );
    expect(filterReq.request.method).toBe('GET');
    filterReq.flush({
      success: true,
      data: {
        store: comp.data()!.store,
        theme: comp.data()!.theme,
        categories: comp.data()!.categories,
        products: [],
        pagination: { page: 1, limit: 12, total: 0, totalPages: 1 },
      },
    });
  });
});
