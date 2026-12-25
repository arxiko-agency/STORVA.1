import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { STORE_HOST_SLUG } from '../routing/store-host';
import { StorefrontService } from './storefront.service';

describe('StorefrontService tenant routing', () => {
  const base = `${environment.apiBaseUrl}/storefront`;

  const setup = (hostSlug: string | null) => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: STORE_HOST_SLUG, useValue: hostSlug },
      ],
    });
    return {
      service: TestBed.inject(StorefrontService),
      http: TestBed.inject(HttpTestingController),
    };
  };

  for (const slug of ['alpha-soaps', 'beta-crafts']) {
    it(`resolves ${slug} by host on its own subdomain`, () => {
      const { service, http } = setup(slug);
      service.getPublicStorefront(slug, { page: 2 }).subscribe();
      http.expectOne(`${base}/resolve/by-host?page=2`);
      http.verify();
    });
  }

  it('uses the slug path on the platform host', () => {
    const { service, http } = setup(null);
    service.getPublicStorefront('alpha-soaps').subscribe();
    http.expectOne(`${base}/alpha-soaps`);
    http.verify();
  });
});
