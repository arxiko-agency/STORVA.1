import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AppStateService } from '../../core/services/app-state.service';
import {
  NotificationCenterService,
  NotificationDeliveryItem,
  NotificationItem,
  NotificationPreferences,
} from '../../core/services/notification-center.service';
import { NotificationService } from '../../core/services/notification.service';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-notifications',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, LoadingSpinnerComponent],
  templateUrl: './notifications.component.html',
  styleUrl: './notifications.component.css',
})
export class NotificationsComponent implements OnInit {
  private readonly center = inject(NotificationCenterService);
  private readonly toast = inject(NotificationService);
  readonly appState = inject(AppStateService);

  readonly loading = signal(false);
  readonly savingPrefs = signal(false);
  readonly error = signal<string | null>(null);
  readonly notifications = signal<NotificationItem[]>([]);
  readonly deliveries = signal<NotificationDeliveryItem[]>([]);
  readonly emailConfigured = signal(false);
  readonly unreadOnly = signal(false);

  prefs: NotificationPreferences = {
    newOrderInApp: true,
    orderAlerts: true,
    lowStockInApp: true,
    lowStockEmail: false,
    lowStockThreshold: 5,
    customerEmailUpdates: true,
  };

  ngOnInit(): void {
    if (this.appState.activeTenantSlug()) {
      this.loadAll();
    }
  }

  loadAll(): void {
    this.loading.set(true);
    this.error.set(null);
    this.center.listNotifications(this.unreadOnly()).subscribe({
      next: (res) => {
        this.notifications.set(res.items);
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      },
    });

    this.center.getPreferences().subscribe({
      next: (res) => {
        this.prefs = { ...res.prefs };
        this.emailConfigured.set(res.emailConfigured);
      },
    });

    this.center.listDeliveries().subscribe({
      next: (list) => this.deliveries.set(list),
    });
  }

  markOneRead(item: NotificationItem): void {
    if (item.readAt) return;
    this.center.markRead([item.id]).subscribe({
      next: () => this.loadAll(),
      error: (err: Error) => this.toast.show(err.message, 'error', 3500),
    });
  }

  markAllRead(): void {
    this.center.markRead().subscribe({
      next: () => {
        this.toast.show('All notifications marked as read', 'success', 2500);
        this.loadAll();
      },
      error: (err: Error) => this.toast.show(err.message, 'error', 3500),
    });
  }

  clearRead(): void {
    this.center.clearRead().subscribe({
      next: () => {
        this.toast.show('Cleared read notifications', 'success', 2500);
        this.loadAll();
      },
      error: (err: Error) => this.toast.show(err.message, 'error', 3500),
    });
  }

  savePrefs(): void {
    this.savingPrefs.set(true);
    this.center.updatePreferences(this.prefs).subscribe({
      next: (updated) => {
        this.prefs = { ...updated };
        this.savingPrefs.set(false);
        this.toast.show('Notification preferences saved', 'success', 2500);
      },
      error: (err: Error) => {
        this.savingPrefs.set(false);
        this.toast.show(err.message, 'error', 3500);
      },
    });
  }
}
