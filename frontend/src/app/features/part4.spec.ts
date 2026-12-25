import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AppStateService } from '../core/services/app-state.service';
import { AuthService } from '../core/services/auth.service';
import { AppShellComponent } from '../shared/layouts/app-shell/app-shell.component';
import { ProductsComponent } from './products/products.component';
import { SettingsComponent } from './settings/settings.component';
import { StoresComponent } from './stores/stores.component';
import { SubscriptionsComponent } from './subscriptions/subscriptions.component';

describe('Part 4 fixes', () => {
  let http: HttpTestingController;
  const make = <T>(type: new () => T): T => TestBed.runInInjectionContext(() => new type());
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    http = TestBed.inject(HttpTestingController);
  });

  it('sends cleared store fields', () => {
    const c = make(StoresComponent);
    c.openEdit({ id: '1', name: 'Shop', slug: 'shop', settings: {} } as never);
    c.saveStore();
    const body = http.expectOne((r) => r.method !== 'GET').request.body;
    expect([body.logoUrl, body.contactEmail, body.contactPhone]).toEqual(['', '', '']);
  });

  it('asks before cancelling, deactivating or suspending', () => {
    const confirm = spyOn(window, 'confirm').and.returnValue(false);
    make(SubscriptionsComponent).cancelSubscription();
    make(StoresComponent).setStatus({ id: '1', name: 'a' } as never, 'inactive');
    make(StoresComponent).setStatus({ id: '1', name: 'a' } as never, 'suspended');
    expect(confirm).toHaveBeenCalledTimes(3);
    http.expectNone((r) => r.method !== 'GET');
  });

  it('never saves settings to another store', () => {
    TestBed.inject(AppStateService).setActiveTenant('Other', 'other');
    const c = make(SettingsComponent);
    c.ngOnInit();
    http.expectOne((r) => r.url.endsWith('/stores/mine')).flush({ success: true, data: [{ id: '1', slug: 'mine', settings: {} }] });
    c.saveStoreCommerceSettings();
    http.expectNone((r) => r.method === 'PATCH');
  });

  it('sends the stock it was edited from', () => {
    const c = make(ProductsComponent);
    c.openEditProduct({ id: '1', name: 'Tea', sku: 'T', price: 5, images: [], categoryIds: [], stockQuantity: 10, lowStockThreshold: 1, trackInventory: true, isAvailable: true, isActive: true, status: 'active' } as never);
    c.productForm.controls.stockQuantity.setValue(20);
    c.saveProduct();
    expect(http.expectOne((r) => r.method !== 'GET').request.body.expectedStockQuantity).toBe(10);
  });

  it('runs the action once the user confirms', () => {
    spyOn(window, 'confirm').and.returnValue(true);
    make(SubscriptionsComponent).cancelSubscription();
    http.expectOne((r) => r.method !== 'GET');
    for (const status of ['inactive', 'suspended'] as const) {
      make(StoresComponent).setStatus({ id: '1', name: 'a' } as never, status);
      expect(http.expectOne((r) => r.method === 'PATCH').request.body).toEqual({ status });
    }
  });

  it('keeps a super admin\'s selected store after a reload', () => {
    spyOn(TestBed.inject(AuthService), 'user').and.returnValue({ role: 'super_admin' } as never);
    const state = TestBed.inject(AppStateService);
    state.setActiveTenant('Other', 'other');
    make(AppShellComponent).ngOnInit();
    http.expectOne((r) => r.url.endsWith('/stores/mine')).flush({ success: true, data: [{ id: '1', name: 'Mine', slug: 'mine' }] });
    expect(state.activeTenantSlug()).toBe('other');
    state.setActiveTenant('Default Workspace', null);
  });
});
