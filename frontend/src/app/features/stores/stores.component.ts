import { INDIAN_STATES, normalizeState } from '../../core/config/indian-states';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { StoreRecord, StoreStatus } from '../../core/models/store.model';
import { AppStateService } from '../../core/services/app-state.service';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { StoreService } from '../../core/services/store.service';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';
import { BadgeVariant, StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-stores',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, LoadingSpinnerComponent, StatusBadgeComponent],
  templateUrl: './stores.component.html',
  styleUrl: './stores.component.css',
})
export class StoresComponent implements OnInit {
  readonly states = INDIAN_STATES;
  private readonly fb = inject(FormBuilder);
  private readonly storeService = inject(StoreService);
  private readonly appState = inject(AppStateService);
  private readonly notifications = inject(NotificationService);
  readonly auth = inject(AuthService);

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly stores = signal<StoreRecord[]>([]);
  readonly viewMode = signal<'mine' | 'all'>('mine');
  readonly editingStore = signal<StoreRecord | null>(null);
  readonly showForm = signal(false);

  readonly isSuperAdmin = computed(() => this.auth.hasRole('super_admin'));

  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    slug: [
      '',
      [
        Validators.required,
        Validators.minLength(3),
        Validators.maxLength(63),
        Validators.pattern(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/),
      ],
    ],
    description: ['', [Validators.maxLength(1000)]],
    logoUrl: [''],
    contactEmail: ['', [Validators.email]],
    contactPhone: [''],
    legalBusinessName: [''],
    gstin: ['', [Validators.pattern(/^$|^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/)]],
    currency: ['INR', [Validators.required, Validators.minLength(3), Validators.maxLength(3)]],
    timezone: ['Asia/Kolkata', [Validators.required]],
    addressLine1: [''],
    city: [''],
    state: [''],
    postalCode: [''],
    country: ['India'],
    showPhone: [false],
    whatsappNumber: ['', [Validators.pattern(/^$|^\+?[0-9\s()-]{10,20}$/)]],
    showAddress: [false],
  });

  ngOnInit(): void {
    this.loadStores();
  }

  setViewMode(mode: 'mine' | 'all'): void {
    this.viewMode.set(mode);
    this.loadStores();
  }

  loadStores(): void {
    this.loading.set(true);
    this.error.set(null);

    const request$ =
      this.viewMode() === 'all' && this.isSuperAdmin()
        ? this.storeService.getAllStores()
        : this.storeService.getMyStores();

    request$.subscribe({
      next: (list) => {
        this.stores.set(list);
        this.loading.set(false);
        if (list.length > 0 && !this.appState.activeTenantSlug()) {
          this.appState.setActiveTenant(list[0].name, list[0].slug);
        }
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      },
    });
  }

  openCreate(): void {
    this.editingStore.set(null);
    this.form.reset({
      name: '',
      slug: '',
      description: '',
      logoUrl: '',
      contactEmail: this.auth.user()?.email ?? '',
      contactPhone: '',
      legalBusinessName: '',
      gstin: '',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      addressLine1: '',
      city: '',
      state: '',
      postalCode: '',
      country: 'India',
      showPhone: false,
      whatsappNumber: '',
      showAddress: false,
    });
    this.showForm.set(true);
  }

  openEdit(store: StoreRecord): void {
    this.editingStore.set(store);
    this.form.reset({
      name: store.name,
      slug: store.slug,
      description: store.description ?? '',
      logoUrl: store.logoUrl ?? '',
      contactEmail: store.contactEmail ?? '',
      contactPhone: store.contactPhone ?? '',
      legalBusinessName: store.settings.legalBusinessName ?? '',
      gstin: store.settings.gstin ?? '',
      currency: store.settings.currency ?? 'INR',
      timezone: store.settings.timezone ?? 'Asia/Kolkata',
      addressLine1: store.settings.addressLine1 ?? '',
      city: store.settings.city ?? '',
      state: normalizeState(store.settings.state) ?? store.settings.state ?? '',
      postalCode: store.settings.postalCode ?? '',
      country: store.settings.country ?? 'India',
      showPhone: store.settings.showPhone,
      whatsappNumber: store.settings.whatsappNumber ?? '',
      showAddress: store.settings.showAddress,
    });
    this.showForm.set(true);
  }

  cancelForm(): void {
    this.showForm.set(false);
    this.editingStore.set(null);
  }

  onNameInput(): void {
    if (this.editingStore() || this.form.controls.slug.dirty) return;
    const generated = this.form.controls.name.value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '');
    this.form.controls.slug.setValue(generated);
  }

  saveStore(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.saving.set(true);
    this.error.set(null);
    const v = this.form.getRawValue();

    const payload = {
      name: v.name.trim(),
      slug: v.slug.trim().toLowerCase(),
      description: v.description.trim(),
      logoUrl: v.logoUrl.trim(),
      contactEmail: v.contactEmail.trim(),
      contactPhone: v.contactPhone.trim(),
      settings: {
        timezone: v.timezone.trim(),
        currency: v.currency.trim().toUpperCase(),
        legalBusinessName: v.legalBusinessName.trim() || null,
        gstin: v.gstin.trim().toUpperCase() || null,
        addressLine1: v.addressLine1.trim() || null,
        city: v.city.trim() || null,
        state: v.state.trim() || null,
        postalCode: v.postalCode.trim() || null,
        country: v.country.trim() || null,
        showPhone: v.showPhone,
        whatsappNumber: v.whatsappNumber.trim() || null,
        showAddress: v.showAddress,
      },
    };

    const target = this.editingStore();
    const op$ = target
      ? this.storeService.updateStore(target.id, payload)
      : this.storeService.createStore(payload);

    op$.subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.showForm.set(false);
        this.editingStore.set(null);
        this.appState.setActiveTenant(saved.name, saved.slug);
        this.notifications.show(
          target ? 'Store updated successfully' : `Store created at ${saved.domain}`,
          'success',
          3000,
        );
        this.loadStores();
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.saving.set(false);
      },
    });
  }

  setStatus(store: StoreRecord, status: StoreStatus): void {
    const warning =
      status === 'suspended' ? `Suspend "${store.name}"? Its storefront goes offline.`
      : status === 'inactive' ? `Deactivate "${store.name}"? Its storefront goes offline.`
      : null;
    if (warning && !window.confirm(warning)) return;
    this.storeService.updateStoreStatus(store.id, status).subscribe({
      next: (updated) => {
        this.stores.update((items) => items.map((s) => (s.id === updated.id ? updated : s)));
        this.notifications.show(`Store "${updated.name}" marked ${updated.status}`, 'success', 2500);
      },
      error: (err: Error) => {
        this.notifications.show(err.message, 'error', 4000);
      },
    });
  }

  selectWorkspace(store: StoreRecord): void {
    this.appState.setActiveTenant(store.name, store.slug);
    this.notifications.show(`Switched active workspace to ${store.name}`, 'info', 2500);
  }

  badgeVariant(status: StoreStatus): BadgeVariant {
    if (status === 'active') return 'online';
    if (status === 'trial' || status === 'inactive') return 'degraded';
    return 'offline';
  }
}
