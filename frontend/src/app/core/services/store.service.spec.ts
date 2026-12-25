import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { StoreService } from './store.service';

describe('StoreService', () => {
  let service: StoreService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(StoreService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('creates a store and returns storename.storva.online domain', () => {
    service
      .createStore({ name: 'Botanical Studio', slug: 'botanical-studio' })
      .subscribe((store) => {
        expect(store.domain).toBe('botanical-studio.storva.online');
        expect(store.storeUrl).toBe('https://botanical-studio.storva.online');
      });

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/stores`);
    expect(req.request.method).toBe('POST');
    req.flush({
      success: true,
      data: {
        id: 's1',
        ownerId: 'u1',
        name: 'Botanical Studio',
        slug: 'botanical-studio',
        domain: 'botanical-studio.storva.online',
        storeUrl: 'https://botanical-studio.storva.online',
        ownerEmail: 'owner@storva.test',
        plan: 'free',
        status: 'active',
        settings: { timezone: 'Asia/Kolkata', currency: 'INR', showPhone: false, showAddress: false },
        createdAt: '',
        updatedAt: '',
      },
    });
  });
});
