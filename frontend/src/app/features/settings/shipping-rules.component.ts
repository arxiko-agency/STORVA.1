import { INDIAN_STATES, normalizeState } from '../../core/config/indian-states';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ShippingMethod, ShippingZone } from '../../core/models/store.model';
import { AppStateService } from '../../core/services/app-state.service';
import { NotificationService } from '../../core/services/notification.service';
import { StoreService } from '../../core/services/store.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-shipping-rules',
  imports: [FormsModule],
  styles: `
    .row { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin-bottom: 0.5rem; }
    .row select, .row input[type='text'], .row input[type='number'] { flex: 1 1 8rem; min-width: 0; }
  `,
  template: `
    @if (storeId) {
      <div class="settings-card" style="margin-bottom: 1.25rem">
        <h2>Shipping zones</h2>
        <p class="muted">Rules per state. Leave the rate empty to use the flat fee.</p>
        @for (z of zones; track z) {
          <div class="row">
            <select [(ngModel)]="z.state" aria-label="State">
              <option value="">Select state</option>
              @if (z.state && !states.includes(z.state)) {
                <option [value]="z.state">{{ z.state }} (not valid, choose again)</option>
              }
              @for (s of states; track s) {
                <option [value]="s">{{ s }}</option>
              }
            </select>
            <input type="number" min="0" [(ngModel)]="z.rate" placeholder="Rate ₹" aria-label="Zone rate" />
            <label><input type="checkbox" [(ngModel)]="z.deliver" /> Deliver</label>
            <label><input type="checkbox" [(ngModel)]="z.cod" /> COD</label>
            <button type="button" class="btn-secondary" (click)="removeZone(z)">Remove</button>
          </div>
        }
        <button type="button" class="btn-secondary" (click)="addZone()">Add zone</button>

        <h2>Shipping methods</h2>
        <p class="muted">Extra choices at checkout. A chosen method's rate replaces the zone or flat rate.</p>
        @for (m of methods; track m.id) {
          <div class="row">
            <input type="text" [(ngModel)]="m.name" placeholder="Name, e.g. Express" aria-label="Method name" />
            <input type="number" min="0" [(ngModel)]="m.rate" placeholder="Rate ₹" aria-label="Method rate" />
            <input type="text" [(ngModel)]="m.estimatedDays" placeholder="e.g. 2 days" aria-label="Estimated days" />
            <label><input type="checkbox" [(ngModel)]="m.enabled" /> On</label>
            <button type="button" class="btn-secondary" (click)="removeMethod(m)">Remove</button>
          </div>
        }
        <button type="button" class="btn-secondary" (click)="addMethod()">Add method</button>
        <p><button type="button" class="btn-primary" [disabled]="saving()" (click)="save()">Save shipping rules</button></p>
      </div>
    }
  `,
})
export class ShippingRulesComponent implements OnInit {
  readonly states = INDIAN_STATES;
  private readonly stores = inject(StoreService);
  private readonly notifications = inject(NotificationService);
  private readonly appState = inject(AppStateService);
  readonly saving = signal(false);
  storeId = '';
  zones: ShippingZone[] = [];
  methods: ShippingMethod[] = [];

  ngOnInit(): void {
    this.stores.getMyStores().subscribe({
      next: (list) => {
        // Only ever edit the active store: no fallback to another one.
        const store = list.find((s) => s.slug === this.appState.activeTenantSlug());
        if (!store) return;
        this.storeId = store.id;
        this.zones = (store.settings?.shippingZones ?? []).map((z) => ({
          ...z,
          state: normalizeState(z.state) ?? z.state,
        }));
        this.methods = (store.settings?.shippingMethods ?? []).map((m) => ({ ...m }));
      },
      error: (e: Error) => this.notifications.show(e.message, 'error'),
    });
  }

  addZone(): void {
    this.zones = [...this.zones, { state: '', rate: null, cod: true, deliver: true }];
  }
  removeZone(zone: ShippingZone): void {
    this.zones = this.zones.filter((z) => z !== zone);
  }
  addMethod(): void {
    this.methods = [...this.methods, { id: `m${Date.now().toString(36)}`, name: '', rate: 0, enabled: true }];
  }
  removeMethod(method: ShippingMethod): void {
    this.methods = this.methods.filter((m) => m !== method);
  }

  save(): void {
    if (!this.storeId) return;
    if (this.zones.some((z) => !this.states.includes(z.state)) || this.methods.some((m) => !m.name.trim())) {
      this.notifications.show('Choose a state and method name in every row, or remove the row.', 'error');
      return;
    }
    this.saving.set(true);
    this.stores
      .updateStore(this.storeId, {
        settings: {
          shippingZones: this.zones.map((z) => ({
            ...z,
            state: z.state.trim(),
            rate: z.rate === null || String(z.rate) === '' ? null : Number(z.rate),
          })),
          shippingMethods: this.methods.map((m) => ({ ...m, name: m.name.trim(), rate: Number(m.rate) || 0 })),
        },
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.notifications.show('Shipping rules saved', 'success');
        },
        error: (e: Error) => {
          this.saving.set(false);
          this.notifications.show(e.message, 'error');
        },
      });
  }
}
