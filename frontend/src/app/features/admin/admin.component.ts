import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PlanId, SubscriptionStatus } from '../../core/models/subscription.model';
import { AdminOverview, AdminService, AdminStoreRow } from '../../core/services/admin.service';
import { NotificationService } from '../../core/services/notification.service';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-admin',
  standalone: true,
  imports: [CommonModule, FormsModule, LoadingSpinnerComponent],
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.css',
})
export class AdminComponent implements OnInit {
  private readonly adminService = inject(AdminService);
  private readonly notifications = inject(NotificationService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly overview = signal<AdminOverview | null>(null);
  readonly busyId = signal<string | null>(null);

  ngOnInit(): void {
    this.loadOverview();
  }

  loadOverview(): void {
    this.loading.set(true);
    this.error.set(null);
    this.adminService.getOverview().subscribe({
      next: (data) => {
        this.overview.set(data);
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      },
    });
  }

  toggleStoreSuspension(store: AdminStoreRow): void {
    const nextStatus = store.status === 'suspended' ? 'active' : 'suspended';
    this.busyId.set(store.id);
    this.adminService.setStoreStatus(store.id, nextStatus).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notifications.show(`Store ${store.name} marked ${nextStatus}`, 'success', 2500);
        this.loadOverview();
      },
      error: (err: Error) => {
        this.busyId.set(null);
        this.notifications.show(err.message, 'error', 4000);
      },
    });
  }

  refundSubscription(store: AdminStoreRow): void {
    if (!store.ownerId) return;
    if (!window.confirm(`Has the money for ${store.name} been returned? Paid access ends now. This does not send the refund.`)) return;
    this.busyId.set(store.id);
    this.adminService.updateOwnerSubscription(store.ownerId, { planId: 'free', status: 'expired', refunded: true }).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notifications.show(`Paid access removed for ${store.name}`, 'success', 3000);
        this.loadOverview();
      },
      error: (err: Error) => {
        this.busyId.set(null);
        this.notifications.show(err.message, 'error', 4000);
      },
    });
  }

  updateSubscription(store: AdminStoreRow, planId: PlanId, status: SubscriptionStatus): void {
    if (!store.ownerId) return;
    this.busyId.set(store.id);
    this.adminService.updateOwnerSubscription(store.ownerId, { planId, status }).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notifications.show(`Updated ${store.name} subscription to ${planId} (${status})`, 'success', 3000);
        this.loadOverview();
      },
      error: (err: Error) => {
        this.busyId.set(null);
        this.notifications.show(err.message, 'error', 4000);
      },
    });
  }
}
