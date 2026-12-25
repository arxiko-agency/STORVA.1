import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { routes } from './app.routes';
import { buildStoreRoutes } from './core/routing/store.routes';

describe('store subdomain routes', () => {
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter(buildStoreRoutes('my-shop', routes))],
    });
    router = TestBed.inject(Router);
  });

  const current = () => router.routerState.snapshot.root.firstChild!;

  it('opens the storefront at the root', async () => {
    await router.navigateByUrl('/');
    expect(current().paramMap.get('slug')).toBe('my-shop');
    expect(current().title).toBe('STORVA · Storefront');
  });

  it('passes the product slug', async () => {
    await router.navigateByUrl('/products/soap');
    expect(current().paramMap.get('slug')).toBe('my-shop');
    expect(current().paramMap.get('productSlug')).toBe('soap');
  });

  it('rewrites old /shop links', async () => {
    await router.navigateByUrl('/shop/my-shop/checkout');
    expect(router.url).toBe('/checkout');
  });

  it('does not expose the dashboard', async () => {
    await router.navigateByUrl('/dashboard');
    expect(current().title).toBe('STORVA · Not Found');
  });
});
