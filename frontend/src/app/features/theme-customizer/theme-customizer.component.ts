import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  ThemePresetDefinition,
  ThemePresetId,
} from '../../core/models/storefront.model';
import { AppStateService } from '../../core/services/app-state.service';
import { NotificationService } from '../../core/services/notification.service';
import { StorefrontService } from '../../core/services/storefront.service';
import { CatalogService } from '../../core/services/catalog.service';
import { SubscriptionService } from '../../core/services/subscription.service';
import { PlanId } from '../../core/models/subscription.model';
import { ProductRecord } from '../../core/models/catalog.model';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';
import { storefrontUrl } from '../../core/routing/store-host';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-theme-customizer',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, LoadingSpinnerComponent],
  templateUrl: './theme-customizer.component.html',
  styleUrl: './theme-customizer.component.css',
})
export class ThemeCustomizerComponent implements OnInit {
  readonly storefrontUrl = storefrontUrl;
  private readonly fb = inject(FormBuilder);
  private readonly storefrontApi = inject(StorefrontService);
  private readonly catalogApi = inject(CatalogService);
  private readonly notifications = inject(NotificationService);
  private readonly subscriptionApi = inject(SubscriptionService);
  readonly appState = inject(AppStateService);

  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly publishing = signal(false);
  readonly error = signal<string | null>(null);
  readonly presets = signal<ThemePresetDefinition[]>([]);
  readonly publishedAt = signal<string | null>(null);
  readonly previewMode = signal<'desktop' | 'mobile'>('desktop');
  readonly selectedTier = signal<'ALL' | 'FREE' | 'GROWTH' | 'PRO'>('ALL');
  readonly previewProducts = signal<ProductRecord[]>([]);
  readonly uploadingLogo = signal(false);
  readonly uploadingBanner = signal(false);

  /** Null until known: show no locks then; the server still enforces the plan. */
  readonly planId = signal<PlanId | null>(null);

  isLocked(preset: ThemePresetDefinition): boolean {
    const plan = this.planId();
    const tier = preset.tier ?? 'FREE';
    if (!plan || tier === 'FREE' || plan === 'pro' || plan === 'enterprise') return false;
    return !(tier === 'GROWTH' && plan === 'growth');
  }

  filteredPresets(): ThemePresetDefinition[] {
    const tier = this.selectedTier();
    if (tier === 'ALL') return this.presets();
    return this.presets().filter((p) => (p.tier ?? 'FREE') === tier);
  }

  onLogoFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.uploadingLogo.set(true);
    this.catalogApi.uploadProductImages([file]).subscribe({
      next: (uploaded) => {
        if (uploaded[0]?.url) this.form.controls.logoUrl.setValue(uploaded[0].url);
        this.uploadingLogo.set(false);
      },
      error: (err: Error) => {
        this.notifications.show(`Logo upload failed: ${err.message}`, 'error');
        this.uploadingLogo.set(false);
      },
    });
  }

  onBannerFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.uploadingBanner.set(true);
    this.catalogApi.uploadProductImages([file]).subscribe({
      next: (uploaded) => {
        if (uploaded[0]?.url) this.form.controls.bannerImageUrl.setValue(uploaded[0].url);
        this.uploadingBanner.set(false);
      },
      error: (err: Error) => {
        this.notifications.show(`Banner upload failed: ${err.message}`, 'error');
        this.uploadingBanner.set(false);
      },
    });
  }

  readonly form = this.fb.nonNullable.group({
    presetId: ['verdant-classic' as ThemePresetId],
    logoUrl: [''],
    showBanner: [true],
    bannerTitle: ['Welcome to our store'],
    bannerSubtitle: ['Curated products crafted with care.'],
    bannerCtaLabel: ['Shop Collection'],
    bannerImageUrl: [''],
    primaryColor: ['#163832'],
    secondaryColor: ['#235347'],
    backgroundColor: ['#f6faf7'],
    surfaceColor: ['#ffffff'],
    textColor: ['#051f20'],
    accentColor: ['#daf1de'],
    headingFont: ['Inter'],
    bodyFont: ['Inter'],
    headerStyle: ['left' as 'left' | 'centered'],
    productColumns: [3 as 2 | 3 | 4],
    cardStyle: ['rounded' as 'rounded' | 'sharp' | 'elevated'],
    showSearch: [true],
    showCategoryFilter: [true],
    announcementEnabled: [false],
    announcementText: [''],
  });

  ngOnInit(): void {
    this.storefrontApi.getThemePresets().subscribe({
      next: (list) => this.presets.set(list),
      error: () => undefined,
    });

    if (this.appState.activeTenantSlug()) {
      this.loadTheme();
      this.subscriptionApi.getOverview().subscribe({
        next: (overview) => this.planId.set(overview.entitlements.effectivePlanId),
        error: () => undefined,
      });
      this.catalogApi.listProducts({ limit: 8 }).subscribe({
        next: (res) => this.previewProducts.set(res.items ?? []),
        error: () => undefined,
      });
    }
  }

  loadTheme(): void {
    this.loading.set(true);
    this.error.set(null);

    this.storefrontApi.getCurrentTheme().subscribe({
      next: (t) => {
        this.publishedAt.set(t.publishedAt ?? null);
        this.form.reset({
          presetId: t.presetId,
          logoUrl: t.logoUrl ?? '',
          showBanner: t.banner.showBanner,
          bannerTitle: t.banner.title,
          bannerSubtitle: t.banner.subtitle,
          bannerCtaLabel: t.banner.ctaLabel,
          bannerImageUrl: t.banner.imageUrl ?? '',
          primaryColor: t.colors.primary,
          secondaryColor: t.colors.secondary,
          backgroundColor: t.colors.background,
          surfaceColor: t.colors.surface,
          textColor: t.colors.text,
          accentColor: t.colors.accent,
          headingFont: t.typography.headingFont,
          bodyFont: t.typography.bodyFont,
          headerStyle: t.layout.headerStyle,
          productColumns: t.layout.productColumns,
          cardStyle: t.layout.cardStyle,
          showSearch: t.layout.showSearch,
          showCategoryFilter: t.layout.showCategoryFilter,
          announcementEnabled: t.announcementBar.enabled,
          announcementText: t.announcementBar.text,
        });
        this.savedForm = JSON.stringify(this.form.getRawValue());
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      },
    });
  }

  applyPreset(preset: ThemePresetDefinition): void {
    this.form.patchValue({
      presetId: preset.id,
      primaryColor: preset.colors.primary,
      secondaryColor: preset.colors.secondary,
      backgroundColor: preset.colors.background,
      surfaceColor: preset.colors.surface,
      textColor: preset.colors.text,
      accentColor: preset.colors.accent,
      headingFont: preset.typography.headingFont,
      bodyFont: preset.typography.bodyFont,
      headerStyle: preset.layout.headerStyle,
      productColumns: preset.layout.productColumns,
      cardStyle: preset.layout.cardStyle,
    });
  }

  private savedForm = '';

  saveTheme(thenPublish = false): void {
    const v = this.form.getRawValue();
    const sent = JSON.stringify(v);
    this.saving.set(true);
    this.error.set(null);

    this.storefrontApi
      .saveCurrentTheme({
        presetId: v.presetId,
        logoUrl: v.logoUrl.trim() || null,
        banner: {
          showBanner: v.showBanner,
          title: v.bannerTitle.trim(),
          subtitle: v.bannerSubtitle.trim(),
          ctaLabel: v.bannerCtaLabel.trim(),
          imageUrl: v.bannerImageUrl.trim() || null,
        },
        colors: {
          primary: v.primaryColor,
          secondary: v.secondaryColor,
          background: v.backgroundColor,
          surface: v.surfaceColor,
          text: v.textColor,
          accent: v.accentColor,
        },
        typography: {
          headingFont: v.headingFont,
          bodyFont: v.bodyFont,
        },
        layout: {
          headerStyle: v.headerStyle,
          productColumns: Number(v.productColumns) as 2 | 3 | 4,
          cardStyle: v.cardStyle,
          showSearch: v.showSearch,
          showCategoryFilter: v.showCategoryFilter,
        },
        announcementBar: {
          enabled: v.announcementEnabled,
          text: v.announcementText.trim(),
        },
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.savedForm = sent;
          if (thenPublish) this.publishSaved();
          else this.notifications.show('Theme draft saved', 'success', 2500);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.saving.set(false);
          this.publishing.set(false);
        },
      });
  }

  /** Saves what is on screen first, so publishing never skips unsaved edits. */
  publishTheme(): void {
    this.publishing.set(true);
    if (JSON.stringify(this.form.getRawValue()) === this.savedForm) this.publishSaved();
    else this.saveTheme(true);
  }

  private publishSaved(): void {
    this.storefrontApi.publishCurrentTheme().subscribe({
      next: (t) => {
        this.publishing.set(false);
        this.publishedAt.set(t.publishedAt ?? null);
        this.notifications.show('Storefront theme published live', 'success', 2500);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.publishing.set(false);
      },
    });
  }
}
