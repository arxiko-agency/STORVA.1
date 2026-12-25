import { INDIAN_STATES, normalizeState } from '../../core/config/indian-states';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { AppStateService } from '../../core/services/app-state.service';
import { NotificationService } from '../../core/services/notification.service';
import { StoreService } from '../../core/services/store.service';
import { ShippingRulesComponent } from './shipping-rules.component';
import { WhatsappLinkComponent } from './whatsapp-link.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-settings',
  standalone: true,
  imports: [ShippingRulesComponent, WhatsappLinkComponent, CommonModule, FormsModule],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
})
export class SettingsComponent implements OnInit {
  readonly states = INDIAN_STATES;
  private readonly storeService = inject(StoreService);
  private readonly notifications = inject(NotificationService);
  readonly appState = inject(AppStateService);
  readonly env = environment;

  readonly gstRates = [0, 0.25, 3, 5, 12, 18, 28];
  readonly saving = signal(false);

  storeId = '';
  shippingFee = 0;
  freeShippingAbove: number | null = null;
  gstEnabled = false;
  pricesIncludeGst = false;
  gstRate = 18;
  invoicePrefix = 'INV';
  legalBusinessName = '';
  gstin = '';
  businessState = '';
  codEnabled = true;
  onlinePaymentsEnabled = true;
  cartReminderEnabled = false;
  cartReminderDelayHours = 4;

  ngOnInit(): void {
    const slug = this.appState.activeTenantSlug();
    if (!slug) return;
    this.storeService.getMyStores().subscribe({
      next: (stores) => {
        const active = stores.find((s) => s.slug === slug);
        if (!active) {
          this.notifications.show('The selected store is not one of your stores, so its settings cannot be edited here.', 'error', 6000);
          return;
        }
        this.storeId = active.id;
        this.shippingFee = active.settings?.shippingFee ?? 0;
        this.freeShippingAbove = active.settings?.freeShippingAbove ?? null;
        this.gstEnabled = active.settings?.gstEnabled ?? false;
        this.pricesIncludeGst = active.settings?.pricesIncludeGst ?? false;
        this.gstRate = active.settings?.gstRate ?? 18;
        this.invoicePrefix = active.settings?.invoicePrefix ?? 'INV';
        this.legalBusinessName = active.settings?.legalBusinessName ?? '';
        this.gstin = active.settings?.gstin ?? '';
        this.businessState =
          normalizeState(active.settings?.state) ?? active.settings?.state ?? '';
        this.codEnabled = active.settings?.codEnabled ?? true;
        this.onlinePaymentsEnabled = active.settings?.onlinePaymentsEnabled ?? true;
        this.cartReminderEnabled = active.settings?.cartReminderEnabled ?? false;
        this.cartReminderDelayHours = active.settings?.cartReminderDelayHours ?? 4;
      },
    });
  }

  saveStoreCommerceSettings(): void {
    if (!this.storeId) {
      this.notifications.show('No editable store is selected. Nothing was saved.', 'error', 4000);
      return;
    }
    this.saving.set(true);
    this.storeService
      .updateStore(this.storeId, {
        settings: {
          shippingFee: Number(this.shippingFee) || 0,
          freeShippingAbove:
            this.freeShippingAbove !== null && String(this.freeShippingAbove) !== ''
              ? Number(this.freeShippingAbove)
              : null,
          gstEnabled: this.gstEnabled,
          pricesIncludeGst: this.pricesIncludeGst,
          gstRate: Number(this.gstRate),
          invoicePrefix: this.invoicePrefix.trim().toUpperCase() || 'INV',
          legalBusinessName: this.legalBusinessName.trim() || null,
          gstin: this.gstin.trim().toUpperCase() || null,
          state: this.businessState.trim() || null,
          codEnabled: this.codEnabled,
          onlinePaymentsEnabled: this.onlinePaymentsEnabled,
          cartReminderEnabled: this.cartReminderEnabled,
          cartReminderDelayHours: Math.min(72, Math.max(1, Math.round(Number(this.cartReminderDelayHours) || 4))),
        },
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.notifications.show('Shipping & GST settings saved', 'success', 2500);
        },
        error: (err: Error) => {
          this.saving.set(false);
          this.notifications.show(err.message, 'error', 4000);
        },
      });
  }
}
