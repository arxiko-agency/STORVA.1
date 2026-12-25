import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AppStateService } from '../../core/services/app-state.service';
import { ThemeCustomizerComponent } from './theme-customizer.component';

describe('ThemeCustomizerComponent', () => {
  let httpMock: HttpTestingController;
  let appState: AppStateService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ThemeCustomizerComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    appState = TestBed.inject(AppStateService);
    appState.setActiveTenant('Botanical Studio', 'botanical-studio');
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads presets, updates live preview via preset, saves and publishes theme', () => {
    const fixture = TestBed.createComponent(ThemeCustomizerComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    const presetsReq = httpMock.expectOne(`${environment.apiBaseUrl}/themes/presets`);
    presetsReq.flush({
      success: true,
      data: [
        {
          id: 'obsidian-luxe',
          name: 'Obsidian Luxe',
          description: 'Dark theme',
          colors: {
            primary: '#10b981',
            secondary: '#059669',
            background: '#090d0c',
            surface: '#111917',
            text: '#f3faf6',
            accent: '#064e3b',
          },
          typography: { headingFont: 'Plus Jakarta Sans', bodyFont: 'Inter' },
          layout: { headerStyle: 'centered', productColumns: 4, cardStyle: 'elevated' },
        },
      ],
    });

    const currentReq = httpMock.expectOne(`${environment.apiBaseUrl}/themes/current`);
    currentReq.flush({
      success: true,
      data: {
        tenantId: 's1',
        presetId: 'verdant-classic',
        banner: { showBanner: true, title: 'Welcome', subtitle: 'Sub', ctaLabel: 'Shop' },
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
    });

    httpMock
      .expectOne(`${environment.apiBaseUrl}/products?limit=8`)
      .flush({ success: true, data: { items: [] } });
    httpMock
      .expectOne(`${environment.apiBaseUrl}/subscriptions/current`)
      .flush({ success: true, data: { entitlements: { effectivePlanId: 'growth' } } });

    expect(comp.isLocked({ ...comp.presets()[0], tier: 'FREE' })).toBeFalse();
    expect(comp.isLocked({ ...comp.presets()[0], tier: 'GROWTH' })).toBeFalse();
    expect(comp.isLocked({ ...comp.presets()[0], tier: 'PRO' })).toBeTrue();

    comp.presets.update((list) => [{ ...list[0], tier: 'PRO' }]);
    fixture.detectChanges();
    const link = (fixture.nativeElement as HTMLElement).querySelector('a.upgrade-link');
    expect(link?.getAttribute('href')).toBe('/subscriptions');

    comp.applyPreset(comp.presets()[0]);
    expect(comp.form.controls.primaryColor.value).toBe('#10b981');
    expect(comp.form.controls.productColumns.value).toBe(4);

    comp.saveTheme();
    const saveReq = httpMock.expectOne(`${environment.apiBaseUrl}/themes/current`);
    expect(saveReq.request.method).toBe('PUT');
    saveReq.flush({ success: true, data: {} });

    comp.publishTheme();
    const pubReq = httpMock.expectOne(`${environment.apiBaseUrl}/themes/current/publish`);
    expect(pubReq.request.method).toBe('POST');
    pubReq.flush({ success: true, data: { publishedAt: '2026-12-17T18:00:00Z' } });
  });
});
