import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AppStateService } from '../../core/services/app-state.service';
import { CartService } from '../../core/services/cart.service';
import { AiStudioComponent } from '../ai-studio/ai-studio.component';
import { AnalyticsComponent } from '../analytics/analytics.component';
import { ShippingRulesComponent } from '../settings/shipping-rules.component';
import { MarketingComponent } from './marketing.component';

describe('New store pages', () => {
  let http: HttpTestingController;
  const api = environment.apiBaseUrl;
  const mine = `${api}/stores/mine`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AppStateService).setActiveTenant('Shop', 'shop');
  });

  afterEach(() => http.verify());

  it('shipping rules never fall back to another store', () => {
    const fixture = TestBed.createComponent(ShippingRulesComponent);
    fixture.detectChanges();
    http.expectOne(mine).flush({ success: true, data: [{ id: 'x', slug: 'other', settings: {} }] });
    expect(fixture.componentInstance.storeId).toBe('');
    fixture.componentInstance.save();
  });

  it('shipping rules save an empty zone rate as null', () => {
    const fixture = TestBed.createComponent(ShippingRulesComponent);
    fixture.detectChanges();
    http.expectOne(mine).flush({ success: true, data: [{ id: 's1', slug: 'shop', settings: {} }] });
    fixture.componentInstance.addZone();
    fixture.componentInstance.zones[0].state = 'Kerala';
    fixture.componentInstance.save();
    const req = http.expectOne(`${api}/stores/s1`);
    expect(req.request.body.settings.shippingZones[0].rate).toBeNull();
    req.flush({ success: true, data: {} });
  });

  it('analytics loads the report and shows errors', () => {
    const fixture = TestBed.createComponent(AnalyticsComponent);
    fixture.detectChanges();
    http.expectOne((r) => r.url === `${api}/analytics`).flush({ message: 'no' }, { status: 500, statusText: 'x' });
    expect(fixture.componentInstance.error()).not.toBe('');
  });

  it('AI Studio says coming soon without a server key', () => {
    const fixture = TestBed.createComponent(AiStudioComponent);
    fixture.detectChanges();
    http.expectOne(`${api}/ai/status`).flush({ success: true, data: { configured: false } });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Coming soon');
  });

  it('marketing lists only active coupons', () => {
    const fixture = TestBed.createComponent(MarketingComponent);
    fixture.detectChanges();
    http.expectOne(`${api}/coupons`).flush({ success: true, data: [
      { id: '1', code: 'ON', isActive: true },
      { id: '2', code: 'OFF', isActive: false },
    ] });
    http.expectOne(mine).flush({ success: true, data: [] });
    expect(fixture.componentInstance.coupons().map((c) => c.code)).toEqual(['ON']);
  });

  it('checkout quote sends the state and shipping method', () => {
    TestBed.inject(CartService)
      .getCheckoutQuote('shop', undefined, { shippingState: 'Kerala', shippingMethodId: 'express' })
      .subscribe();
    const req = http.expectOne(`${api}/storefront/shop/checkout/quote`);
    expect(req.request.body).toEqual({ shippingState: 'Kerala', shippingMethodId: 'express' });
    req.flush({ success: true, data: {} });
  });
});
