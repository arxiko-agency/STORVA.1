import { TEMPLATE_VARIANTS } from './template-variants';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { distinctUntilChanged, map, finalize } from 'rxjs';
import { PublicStorefrontPayload } from '../../core/models/storefront.model';
import { CartService } from '../../core/services/cart.service';
import { NotificationService } from '../../core/services/notification.service';
import { StorefrontService } from '../../core/services/storefront.service';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';
import { getStoreSlugFromHost, ROOT_DOMAIN, storeLink } from '../../core/routing/store-host';
import { whatsappOrderLink } from '../../core/utils/whatsapp';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-storefront',
  standalone: true,
  imports: [CommonModule, RouterLink, LoadingSpinnerComponent],
  templateUrl: './storefront.component.html',
  styleUrl: './storefront.component.css',
})
export class StorefrontComponent implements OnInit {
  readonly storeLink = storeLink;
  /** On a store subdomain "/" is the store itself, so leave for the platform site. */
  readonly platformUrl = getStoreSlugFromHost() ? `https://${ROOT_DOMAIN}` : '/';
  private readonly route = inject(ActivatedRoute);
  private readonly storefrontApi = inject(StorefrontService);
  private readonly notifications = inject(NotificationService);
  readonly cartService = inject(CartService);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly data = signal<PublicStorefrontPayload | null>(null);
  readonly cartOpen = signal(false);

  readonly slug = signal('');
  readonly searchTerm = signal('');
  readonly selectedCategoryId = signal('');
  readonly page = signal(1);

  readonly variant = computed(() => TEMPLATE_VARIANTS[this.data()?.theme.presetId ?? ''] ?? '');

  readonly themeVars = computed(() => {
    const t = this.data()?.theme;
    if (!t) return {};
    return {
      '--sf-primary': t.colors.primary,
      '--sf-secondary': t.colors.secondary,
      '--sf-bg': t.colors.background,
      '--sf-surface': t.colors.surface,
      '--sf-text': t.colors.text,
      '--sf-accent': t.colors.accent,
      '--sf-heading-font': t.typography.headingFont,
      '--sf-body-font': t.typography.bodyFont,
    };
  });

  readonly adding = signal<string | null>(null);

  ngOnInit(): void {
    this.route.paramMap
      .pipe(
        map((params) => params.get('slug') ?? ''),
        distinctUntilChanged(),
      )
      .subscribe((s) => {
        this.slug.set(s);
        this.page.set(1);
        if (s) {
          this.loadStorefront();
          this.cartService.loadCart(s).subscribe({ error: () => undefined });
        }
      });
  }

  loadStorefront(): void {
    this.loading.set(true);
    this.error.set(null);

    this.storefrontApi
      .getPublicStorefront(this.slug(), {
        categoryId: this.selectedCategoryId() || undefined,
        search: this.searchTerm().trim() || undefined,
        page: this.page(),
        limit: 12,
      })
      .subscribe({
        next: (payload) => {
          this.data.set(payload);
          this.title.setTitle(`${payload.store.name} · STORVA`);
          const desc =
            payload.store.description ||
            `Shop products from ${payload.store.name} on ${payload.store.domain}.`;
          this.meta.updateTag({ name: 'description', content: desc });
          this.meta.updateTag({ property: 'og:title', content: payload.store.name });
          this.meta.updateTag({ property: 'og:description', content: desc });
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.loading.set(false);
        },
      });
  }

  selectCategory(categoryId: string): void {
    this.selectedCategoryId.set(categoryId);
    this.page.set(1);
    this.loadStorefront();
  }

  applySearch(): void {
    this.page.set(1);
    this.loadStorefront();
  }

  goToPage(nextPage: number): void {
    const total = this.data()?.pagination.totalPages ?? 1;
    if (nextPage < 1 || nextPage > total) return;
    this.page.set(nextPage);
    this.loadStorefront();
  }

  preload(productSlug: string): void {
    this.storefrontApi.getPublicProductDetail(this.slug(), productSlug).subscribe({ error: () => undefined });
  }

  addToCart(productId: string, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.adding() === productId) return;
    this.adding.set(productId);
    this.cartService.addItem(this.slug(), productId, 1).pipe(finalize(() => this.adding.set(null))).subscribe({
      next: () => {
        this.notifications.show('Added to cart', 'success', 2000);
        this.cartOpen.set(true);
      },
      error: (err: Error) => this.notifications.show(err.message, 'error', 3500),
    });
  }

  changeCartQty(productId: string, quantity: number): void {
    this.cartService.updateQuantity(this.slug(), productId, quantity).subscribe({
      error: (err: Error) => this.notifications.show(err.message, 'error', 3500),
    });
  }

  removeFromCart(productId: string): void {
    this.cartService.removeItem(this.slug(), productId).subscribe({
      error: (err: Error) => this.notifications.show(err.message, 'error', 3500),
    });
  }

  /** A bare #catalog href resolves against <base href="/"> and leaves the store. */
  scrollToCatalog(event: Event): void {
    event.preventDefault();
    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
  }

  whatsappCartLink(
    store: { name: string; whatsappNumber?: string | null },
    cart: { subtotal: number; items: { name: string; quantity: number; lineTotal: number }[] },
  ): string | null {
    return whatsappOrderLink(store.whatsappNumber, [
      `Hi ${store.name}, I want to order:`,
      ...cart.items.map((i) => `${i.name} x ${i.quantity} = ₹${i.lineTotal}`),
      `Subtotal: ₹${cart.subtotal}`,
      window.location.origin + window.location.pathname,
    ]);
  }
}
