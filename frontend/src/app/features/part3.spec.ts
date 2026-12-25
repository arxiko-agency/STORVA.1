import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CouponsComponent } from './coupons/coupons.component';
import { CustomersComponent } from './customers/customers.component';
import { OrdersComponent } from './orders/orders.component';
import { ProductsComponent } from './products/products.component';
import { ThemeCustomizerComponent } from './theme-customizer/theme-customizer.component';

describe('Part 3 fixes', () => {
  let http: HttpTestingController;
  const make = <T>(type: new () => T): T => TestBed.runInInjectionContext(() => new type());
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    http = TestBed.inject(HttpTestingController);
  });

  it('does nothing when a delete or refund is not confirmed', () => {
    const confirm = spyOn(window, 'confirm').and.returnValue(false);
    make(ProductsComponent).deleteProduct({ id: '1', name: 'a' } as never);
    make(ProductsComponent).deleteCategory({ id: '1', name: 'a' } as never);
    make(CouponsComponent).deleteCoupon({ id: '1', code: 'A' } as never);
    make(OrdersComponent).issueRefund({ id: '1', orderNumber: 'o', pricing: { total: 5 } } as never);
    expect(confirm).toHaveBeenCalledTimes(4);
    http.expectNone(() => true);
  });

  it('keeps live stock on edit and re-enables a restocked product', () => {
    const c = make(ProductsComponent);
    const product = { id: '1', name: 'Tea', sku: 'T', price: 5, images: [], categoryIds: [], stockQuantity: 0, lowStockThreshold: 1, trackInventory: true, isAvailable: false, isActive: true, status: 'active' };
    c.openEditProduct(product as never);
    c.saveProduct();
    expect('stockQuantity' in http.expectOne((r) => r.method !== 'GET').request.body).toBeFalse();
    c.openEditProduct(product as never);
    c.productForm.controls.stockQuantity.setValue(4);
    c.saveProduct();
    expect(http.expectOne((r) => r.method !== 'GET').request.body.isAvailable).toBeTrue();
  });

  it('saves the theme before publishing', () => {
    make(ThemeCustomizerComponent).publishTheme();
    expect(http.expectOne((r) => r.url.endsWith('/themes/current')).request.method).toBe('PUT');
    http.expectNone((r) => r.url.endsWith('/publish'));
  });

  it('expires a coupon at the end of the India day', () => {
    const c = make(CouponsComponent);
    c.form.patchValue({ code: 'AB', expiresAt: '2026-12-31' });
    c.submit();
    expect(http.expectOne((r) => r.method === 'POST').request.body.expiresAt).toBe('2026-12-31T18:29:59.999Z');
  });

  it('requests the next customer page', () => {
    const c = make(CustomersComponent);
    c.totalPages.set(3);
    c.goToPage(2);
    expect(http.expectOne((r) => r.method === 'GET').request.urlWithParams).toContain('page=2');
  });
});
