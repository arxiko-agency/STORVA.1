import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PublicProductDetailPayload } from '../../../core/models/storefront.model';
import { CartService } from '../../../core/services/cart.service';
import { NotificationService } from '../../../core/services/notification.service';
import { StorefrontService } from '../../../core/services/storefront.service';
import { LoadingSpinnerComponent } from '../../../shared/components/loading-spinner/loading-spinner.component';
import { getStoreSlugFromHost, ROOT_DOMAIN, storeLink } from '../../../core/routing/store-host';
import { whatsappOrderLink } from '../../../core/utils/whatsapp';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-product-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, LoadingSpinnerComponent],
  templateUrl: './product-detail.component.html',
  styleUrl: './product-detail.component.css',
})
export class ProductDetailComponent implements OnInit {
  readonly storeLink = storeLink;
  /** On a store subdomain "/" is the store itself, so leave for the platform site. */
  readonly platformUrl = getStoreSlugFromHost() ? `https://${ROOT_DOMAIN}` : '/';
  private readonly route = inject(ActivatedRoute);
  private readonly storefrontApi = inject(StorefrontService);
  private readonly cartService = inject(CartService);
  private readonly notifications = inject(NotificationService);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);

  readonly loading = signal(true);
  readonly adding = signal(false);
  readonly error = signal<string | null>(null);
  readonly detail = signal<PublicProductDetailPayload | null>(null);
  readonly activeImageIndex = signal(0);

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const slug = params.get('slug') ?? '';
      const productSlug = params.get('productSlug') ?? '';
      if (!slug || !productSlug) return;

      this.loading.set(true);
      this.error.set(null);
      this.activeImageIndex.set(0);

      this.storefrontApi.getPublicProductDetail(slug, productSlug).subscribe({
        next: (res) => {
          this.detail.set(res);
          this.title.setTitle(`${res.product.name} · ${res.store.name}`);
          this.meta.updateTag({
            name: 'description',
            content: res.product.description || `${res.product.name} at ${res.store.name}`,
          });
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.loading.set(false);
        },
      });
    });
  }

  addToCart(): void {
    const d = this.detail();
    if (!d || this.adding()) return;
    this.adding.set(true);
    this.cartService.addItem(d.store.slug, d.product.id, 1).subscribe({
      next: () => {
        this.adding.set(false);
        this.notifications.show('Added to cart', 'success', 2000);
      },
      error: (err: Error) => {
        this.adding.set(false);
        this.notifications.show(err.message, 'error', 3500);
      },
    });
  }

  whatsappLink(store: { name: string; storeUrl?: string; whatsappNumber?: string | null }, product: { name: string; price: number; salePrice?: number | null }): string | null {
    return whatsappOrderLink(store.whatsappNumber, [
      `Hi ${store.name}, I want to order:`,
      `${product.name} - ₹${product.salePrice ?? product.price}`,
      window.location.href,
    ]);
  }
}
