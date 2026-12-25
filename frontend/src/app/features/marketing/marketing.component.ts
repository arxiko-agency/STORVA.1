import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import * as QRCode from 'qrcode';
import { CouponRecord } from '../../core/models/coupon.model';
import { storefrontUrl } from '../../core/routing/store-host';
import { AppStateService } from '../../core/services/app-state.service';
import { CouponService } from '../../core/services/coupon.service';
import { NotificationService } from '../../core/services/notification.service';
import { StoreService } from '../../core/services/store.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-marketing',
  imports: [FormsModule, RouterLink],
  styles: `
    section { margin-bottom: 1.5rem; }
    code { overflow-wrap: anywhere; }
    img { display: block; max-width: 100%; }
    .row { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; margin: 0.5rem 0; }
  `,
  template: `
    <h1>Marketing</h1>
    @if (!link) {
      <p class="muted">Select or create a store first.</p>
    } @else {
      <section>
        <h2>Share your store</h2>
        <code>{{ link }}</code>
        <div class="row">
          <button type="button" class="btn-secondary" (click)="copy()">Copy link</button>
          <a class="btn-primary" [href]="whatsapp('Shop with us: ' + link)" target="_blank" rel="noopener">Share on WhatsApp</a>
        </div>
        @if (qr()) {
          <img [src]="qr()" alt="QR code for your store" width="200" height="200" />
          <a [href]="qr()" download="store-qr.png">Download QR code</a>
        }
      </section>
      <section>
        <h2>Active coupons</h2>
        @for (c of coupons(); track c.id) {
          <div class="row">
            <strong>{{ c.code }}</strong>
            <a [href]="whatsapp(couponText(c))" target="_blank" rel="noopener">Share on WhatsApp</a>
          </div>
        } @empty {
          <p class="muted">No active coupons.</p>
        }
        <a routerLink="/coupons">Manage coupons</a>
      </section>
      @if (storeId) {
        <section>
          <h2>Cart reminders</h2>
          <label class="row"><input type="checkbox" [(ngModel)]="reminders" /> Email shoppers who opted in and left a cart</label>
          <label class="row">Send after (hours, 1–72) <input type="number" min="1" max="72" [(ngModel)]="hours" /></label>
          <button type="button" class="btn-primary" (click)="save()">Save</button>
          <p class="muted">Works only when email sending is set up on the STORVA server.</p>
        </section>
      }
    }
  `,
})
export class MarketingComponent implements OnInit {
  private readonly appState = inject(AppStateService);
  private readonly couponApi = inject(CouponService);
  private readonly stores = inject(StoreService);
  private readonly notifications = inject(NotificationService);
  readonly coupons = signal<CouponRecord[]>([]);
  readonly qr = signal('');
  link = '';
  storeId = '';
  reminders = false;
  hours = 4;

  ngOnInit(): void {
    const slug = this.appState.activeTenantSlug();
    if (!slug) return;
    this.link = new URL(storefrontUrl(slug), location.origin).href;
    void QRCode.toDataURL(this.link, { width: 400, margin: 2 }).then((url) => this.qr.set(url));
    this.couponApi.listCoupons().subscribe({
      next: (list) =>
        this.coupons.set(list.filter((c) => c.isActive && (!c.expiresAt || Date.parse(c.expiresAt) > Date.now()))),
      error: (e: Error) => this.notifications.show(e.message, 'error'),
    });
    this.stores.getMyStores().subscribe({
      next: (list) => {
        const store = list.find((s) => s.slug === slug);
        if (!store) return;
        this.storeId = store.id;
        this.reminders = store.settings?.cartReminderEnabled ?? false;
        this.hours = store.settings?.cartReminderDelayHours ?? 4;
      },
      error: (e: Error) => this.notifications.show(e.message, 'error'),
    });
  }

  whatsapp(text: string): string {
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  couponText(c: CouponRecord): string {
    return `Use code ${c.code} at ${this.link}`;
  }

  copy(): void {
    navigator.clipboard?.writeText(this.link).then(
      () => this.notifications.show('Link copied', 'success'),
      () => this.notifications.show('Could not copy the link', 'error'),
    );
  }

  save(): void {
    const cartReminderDelayHours = Math.min(72, Math.max(1, Math.round(Number(this.hours) || 4)));
    this.stores
      .updateStore(this.storeId, { settings: { cartReminderEnabled: this.reminders, cartReminderDelayHours } })
      .subscribe({
        next: () => this.notifications.show('Cart reminder settings saved', 'success'),
        error: (e: Error) => this.notifications.show(e.message, 'error'),
      });
  }
}
