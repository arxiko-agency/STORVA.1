import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { StorefrontService } from './storefront.service';

describe('StorefrontService', () => {
  let service: StorefrontService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(StorefrontService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads public storefront by slug with search & category filters', () => {
    service
      .getPublicStorefront('botanical-studio', { categoryId: 'c1', search: 'serum', page: 1 })
      .subscribe((sf) => {
        expect(sf.store.domain).toBe('botanical-studio.storva.online');
      });

    const req = httpMock.expectOne(
      `${environment.apiBaseUrl}/storefront/botanical-studio?categoryId=c1&search=serum&page=1`,
    );
    expect(req.request.method).toBe('GET');
    req.flush({
      success: true,
      data: {
        store: {
          id: 's1',
          name: 'Botanical Studio',
          slug: 'botanical-studio',
          domain: 'botanical-studio.storva.online',
          storeUrl: 'https://botanical-studio.storva.online',
          description: '',
          currency: 'INR',
        },
        theme: {
          tenantId: 's1',
          presetId: 'verdant-classic',
          banner: { showBanner: true, title: 'Hi', subtitle: 'Sub', ctaLabel: 'Shop' },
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
        categories: [],
        products: [],
        pagination: { page: 1, limit: 12, total: 0, totalPages: 1 },
      },
    });
  });
});
