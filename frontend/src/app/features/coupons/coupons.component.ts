import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CouponRecord } from '../../core/models/coupon.model';
import { AppStateService } from '../../core/services/app-state.service';
import { CouponService } from '../../core/services/coupon.service';
import { NotificationService } from '../../core/services/notification.service';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-coupons',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, LoadingSpinnerComponent],
  templateUrl: './coupons.component.html',
  styleUrl: './coupons.component.css',
})
export class CouponsComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly couponService = inject(CouponService);
  private readonly notifications = inject(NotificationService);
  readonly appState = inject(AppStateService);

  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly coupons = signal<CouponRecord[]>([]);
  readonly editingId = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    code: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(40)]],
    discountType: ['percent' as 'percent' | 'fixed', [Validators.required]],
    discountValue: [10, [Validators.required, Validators.min(1)]],
    minOrderAmount: [0, [Validators.min(0)]],
    maxDiscountAmount: [''],
    usageLimit: [''],
    expiresAt: [''],
    description: ['', [Validators.maxLength(240)]],
  });

  ngOnInit(): void {
    if (this.appState.activeTenantSlug()) {
      this.loadCoupons();
    }
  }

  loadCoupons(): void {
    this.loading.set(true);
    this.error.set(null);
    this.couponService.listCoupons().subscribe({
      next: (list) => {
        this.coupons.set(list);
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      },
    });
  }

  startEdit(c: CouponRecord): void {
    this.editingId.set(c.id);
    this.form.patchValue({
      code: c.code,
      discountType: c.discountType,
      discountValue: c.discountValue,
      minOrderAmount: c.minOrderAmount,
      maxDiscountAmount: c.maxDiscountAmount ? String(c.maxDiscountAmount) : '',
      usageLimit: c.usageLimit ? String(c.usageLimit) : '',
      expiresAt: c.expiresAt ? c.expiresAt.slice(0, 10) : '',
      description: c.description ?? '',
    });
  }

  resetForm(): void {
    this.editingId.set(null);
    this.form.reset({
      code: '',
      discountType: 'percent',
      discountValue: 10,
      minOrderAmount: 0,
      maxDiscountAmount: '',
      usageLimit: '',
      expiresAt: '',
      description: '',
    });
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const v = this.form.getRawValue();
    const payload = {
      code: v.code.trim().toUpperCase(),
      discountType: v.discountType,
      discountValue: Number(v.discountValue),
      minOrderAmount: Number(v.minOrderAmount) || 0,
      maxDiscountAmount: v.maxDiscountAmount.trim() ? Number(v.maxDiscountAmount) : null,
      usageLimit: v.usageLimit.trim() ? Number(v.usageLimit) : null,
      expiresAt: v.expiresAt.trim() ? new Date(`${v.expiresAt}T23:59:59.999+05:30`).toISOString() : null,
      description: v.description.trim(),
    };

    this.saving.set(true);
    const id = this.editingId();
    const req$ = id
      ? this.couponService.updateCoupon(id, payload)
      : this.couponService.createCoupon(payload);

    req$.subscribe({
      next: () => {
        this.saving.set(false);
        this.notifications.show(id ? 'Coupon updated' : 'Coupon created', 'success', 2500);
        this.resetForm();
        this.loadCoupons();
      },
      error: (err: Error) => {
        this.saving.set(false);
        this.notifications.show(err.message, 'error', 4000);
      },
    });
  }

  toggleActive(c: CouponRecord): void {
    this.couponService.toggleStatus(c.id, !c.isActive).subscribe({
      next: (updated) => {
        this.coupons.update((list) => list.map((item) => (item.id === updated.id ? updated : item)));
        this.notifications.show(
          `Coupon ${updated.code} ${updated.isActive ? 'activated' : 'deactivated'}`,
          'success',
          2500,
        );
      },
      error: (err: Error) => this.notifications.show(err.message, 'error', 4000),
    });
  }

  deleteCoupon(c: CouponRecord): void {
    if (!window.confirm(`Delete coupon ${c.code}?`)) return;
    this.couponService.deleteCoupon(c.id).subscribe({
      next: () => {
        this.coupons.update((list) => list.filter((item) => item.id !== c.id));
        this.notifications.show(`Coupon ${c.code} deleted`, 'success', 2500);
      },
      error: (err: Error) => this.notifications.show(err.message, 'error', 4000),
    });
  }
}
