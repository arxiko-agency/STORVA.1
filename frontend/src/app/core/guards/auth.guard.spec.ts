import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { authGuard, roleGuard } from './auth.guard';
import { AuthService } from '../services/auth.service';

describe('Auth & Role Guards', () => {
  let authService: AuthService;
  let router: Router;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    authService = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('authGuard redirects unauthenticated users to /login', () => {
    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as never, { url: '/dashboard' } as never),
    );
    expect(result instanceof UrlTree).toBeTrue();
    expect(router.serializeUrl(result as UrlTree)).toBe('/login?redirect=%2Fdashboard');
  });

  it('roleGuard allows matching roles and blocks unauthorized roles', () => {
    authService.accessToken.set('token');
    authService.user.set({
      id: 'c1',
      email: 'cust@storva.test',
      fullName: 'Customer',
      role: 'customer',
      tenantId: 't1',
      authProvider: 'local',
    });

    const ownerOnly = roleGuard('store_owner', 'super_admin');
    const blocked = TestBed.runInInjectionContext(() =>
      ownerOnly({} as never, { url: '/settings' } as never),
    );
    expect(blocked instanceof UrlTree).toBeTrue();
    expect(router.serializeUrl(blocked as UrlTree)).toBe('/dashboard');

    const customerAllowed = roleGuard('customer', 'store_owner');
    const allowed = TestBed.runInInjectionContext(() =>
      customerAllowed({} as never, { url: '/dashboard' } as never),
    );
    expect(allowed).toBeTrue();
  });
});
