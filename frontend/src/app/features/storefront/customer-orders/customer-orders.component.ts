import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { OrderRecord, OrderStatus } from '../../../core/models/order.model';
import { NotificationService } from '../../../core/services/notification.service';
import { OrderService } from '../../../core/services/order.service';
import { LoadingSpinnerComponent } from '../../../shared/components/loading-spinner/loading-spinner.component';
import { BadgeVariant, StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { storeLink } from '../../../core/routing/store-host';
import { ReviewFormComponent } from './review-form.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-customer-orders',
  standalone: true,
  imports: [CommonModule, RouterLink, LoadingSpinnerComponent, StatusBadgeComponent, ReviewFormComponent],
  templateUrl: './customer-orders.component.html',
  styleUrl: './customer-orders.component.css',
})
export class CustomerOrdersComponent implements OnInit {
  readonly storeLink = storeLink;
  private readonly route = inject(ActivatedRoute);
  private readonly orderService = inject(OrderService);
  private readonly notifications = inject(NotificationService);

  readonly slug = signal('');
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly orders = signal<OrderRecord[]>([]);
  /** `orderId:productId` pairs already reviewed; null until known. */
  readonly reviewed = signal<Set<string> | null>(null);

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const s = params.get('slug') ?? '';
      this.slug.set(s);
      if (s) this.loadOrders();
    });
  }

  loadOrders(): void {
    this.loading.set(true);
    this.error.set(null);

    this.reviewed.set(null);
    this.orderService.listMyReviews(this.slug()).subscribe({
      next: (list) => this.reviewed.set(new Set(list.map((r) => `${r.orderId}:${r.productId}`))),
      error: () => this.reviewed.set(null),
    });

    this.orderService.listCustomerOrders(this.slug()).subscribe({
      next: (list) => {
        this.orders.set(list);
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      },
    });
  }

  canCancel(status: OrderStatus): boolean {
    return status === 'pending' || status === 'confirmed' || status === 'processing';
  }

  cancelOrder(order: OrderRecord): void {
    this.orderService.cancelCustomerOrder(this.slug(), order.id, 'Cancelled by customer').subscribe({
      next: (updated) => {
        this.orders.update((list) => list.map((o) => (o.id === updated.id ? updated : o)));
        this.notifications.show(`Order ${updated.orderNumber} cancelled`, 'success', 2500);
      },
      error: (err: Error) => this.notifications.show(err.message, 'error', 4000),
    });
  }

  badgeVariant(status: OrderStatus): BadgeVariant {
    if (status === 'delivered' || status === 'confirmed') return 'online';
    if (status === 'cancelled' || status === 'refunded') return 'offline';
    return 'degraded';
  }
}
