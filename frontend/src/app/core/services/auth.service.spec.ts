import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('logs in, stores session, and checks roles', () => {
    service.loginWithGoogle('google-id-token').subscribe((user) => {
      expect(user.role).toBe('store_owner');
    });

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/auth/google`);
    expect(req.request.method).toBe('POST');
    expect(req.request.withCredentials).toBeTrue();

    req.flush({
      success: true,
      data: {
        accessToken: 'jwt-token-123',
        user: {
          id: 'u1',
          email: 'owner@storva.test',
          fullName: 'Owner',
          role: 'store_owner',
          tenantId: 't1',
          authProvider: 'google',
        },
      },
    });

    expect(service.isAuthenticated()).toBeTrue();
    expect(service.hasRole('store_owner', 'super_admin')).toBeTrue();
    expect(service.hasRole('customer')).toBeFalse();
  });
});
