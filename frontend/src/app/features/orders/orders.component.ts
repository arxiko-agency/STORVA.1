import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { OrderRecord, OrderStatus, PaymentStatus } from '../../core/models/order.model';
import { AppStateService } from '../../core/services/app-state.service';
import { NotificationService } from '../../core/services/notification.service';
import { OrderService } from '../../core/services/order.service';
import { PaymentService } from '../../core/services/payment.service';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';
import { BadgeVariant, StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';

const ALLOWED_NEXT: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'processing', 'cancelled'],
  confirmed: ['processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'refunded'],
  delivered: ['refunded'],
  cancelled: ['refunded'],
  refunded: [],
};

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-orders',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    LoadingSpinnerComponent,
    StatusBadgeComponent,
  ],
  templateUrl: './orders.component.html',
  styleUrl: './orders.component.css',
})
export class OrdersComponent implements OnInit {
  private readonly orderService = inject(OrderService);
  private readonly paymentService = inject(PaymentService);
  private readonly notifications = inject(NotificationService);
  readonly appState = inject(AppStateService);

  readonly loading = signal(false);
  readonly updating = signal(false);
  readonly error = signal<string | null>(null);

  readonly orders = signal<OrderRecord[]>([]);
  readonly selectedOrder = signal<OrderRecord | null>(null);
  readonly activeInvoice = signal<{
    invoiceNumber: string;
    issuedAt: string;
    orderNumber: string;
    seller: { storeName: string; legalName: string; gstin: string | null; address: string; state: string | null };
    buyer: { fullName: string; email: string; phone: string };
    taxBreakdown: {
      subtotal: number;
      discountAmount: number;
      shippingFee: number;
      taxRate: number;
      taxAmount: number;
      cgst: number;
      sgst: number;
      igst: number;
      total: number;
      amountInWords: string;
    };
  } | null>(null);

  readonly searchTerm = signal('');
  readonly statusFilter = signal<OrderStatus | ''>('');
  readonly paymentFilter = signal<PaymentStatus | ''>('');
  readonly page = signal(1);
  readonly totalPages = signal(1);
  readonly totalOrders = signal(0);

  nextStatus: OrderStatus = 'confirmed';
  statusNote = '';
  courier = '';
  trackingNumber = '';
  refundReason = '';
  refundAmount: number | null = null;

  refundable(order: OrderRecord): number {
    return Math.round((order.pricing.total - (order.refundedAmount ?? 0)) * 100) / 100;
  }

  ngOnInit(): void {
    if (this.appState.activeTenantSlug()) {
      this.loadOrders();
    }
  }

  loadOrders(): void {
    this.loading.set(true);
    this.error.set(null);

    this.orderService
      .listStoreOrders({
        status: (this.statusFilter() || undefined) as OrderStatus | undefined,
        paymentStatus: (this.paymentFilter() || undefined) as PaymentStatus | undefined,
        search: this.searchTerm().trim() || undefined,
        page: this.page(),
        limit: 15,
      })
      .subscribe({
        next: (res) => {
          this.orders.set(res.items);
          this.totalPages.set(res.pagination.totalPages);
          this.totalOrders.set(res.pagination.total);
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.loading.set(false);
        },
      });
  }

  applyFilters(): void {
    this.page.set(1);
    this.loadOrders();
  }

  goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) return;
    this.page.set(nextPage);
    this.loadOrders();
  }

  openOrder(order: OrderRecord): void {
    this.refundAmount = null;
    this.refundReason = '';
    this.selectedOrder.set(order);
    this.activeInvoice.set(null);
    const next = ALLOWED_NEXT[order.orderStatus] ?? [];
    this.nextStatus = next[0] ?? order.orderStatus;
    this.statusNote = '';
    this.courier = order.tracking?.courier ?? '';
    this.trackingNumber = order.tracking?.trackingNumber ?? '';
  }

  allowedNextStatuses(status: OrderStatus): OrderStatus[] {
    return ALLOWED_NEXT[status] ?? [];
  }

  submitStatusUpdate(): void {
    const order = this.selectedOrder();
    if (!order) return;

    this.updating.set(true);
    this.orderService
      .updateOrderStatus(order.id, {
        status: this.nextStatus,
        note: this.statusNote.trim() || undefined,
        courier: this.courier.trim() || undefined,
        trackingNumber: this.trackingNumber.trim() || undefined,
      })
      .subscribe({
        next: (updated) => {
          this.updating.set(false);
          this.selectedOrder.set(updated);
          this.orders.update((list) => list.map((o) => (o.id === updated.id ? updated : o)));
          const next = ALLOWED_NEXT[updated.orderStatus] ?? [];
          this.nextStatus = next[0] ?? updated.orderStatus;
          this.statusNote = '';
          this.notifications.show(`Order ${updated.orderNumber} updated to ${updated.orderStatus}`, 'success', 2500);
        },
        error: (err: Error) => {
          this.updating.set(false);
          this.notifications.show(err.message, 'error', 4000);
        },
      });
  }

  badgeVariant(status: OrderStatus): BadgeVariant {
    if (status === 'delivered' || status === 'confirmed') return 'online';
    if (status === 'cancelled' || status === 'refunded') return 'offline';
    return 'degraded';
  }

  markCodPayment(order: OrderRecord, paymentStatus: 'paid' | 'failed'): void {
    this.updating.set(true);
    this.paymentService
      .updateCodPaymentStatus(order.id, paymentStatus, `COD marked ${paymentStatus} by store owner`)
      .subscribe({
        next: (updated) => {
          this.updating.set(false);
          this.selectedOrder.set(updated);
          this.orders.update((list) => list.map((o) => (o.id === updated.id ? updated : o)));
          this.notifications.show(`Payment marked ${paymentStatus}`, 'success', 2500);
        },
        error: (err: Error) => {
          this.updating.set(false);
          this.notifications.show(err.message, 'error', 4000);
        },
      });
  }

  issueRefund(order: OrderRecord): void {
    if (!window.confirm(`Refund ₹${this.refundAmount ?? this.refundable(order)} for ${order.orderNumber}?`)) return;
    this.updating.set(true);
    this.paymentService
      .refundOrder(order.id, {
        amount: this.refundAmount ?? undefined,
        reason: this.refundReason.trim() || undefined,
      })
      .subscribe({
        next: (updated) => {
          this.updating.set(false);
          this.refundReason = '';
          this.refundAmount = null;
          this.selectedOrder.set(updated);
          this.orders.update((list) => list.map((o) => (o.id === updated.id ? updated : o)));
          this.notifications.show(`Refund ${updated.refund?.status ?? 'processed'} for ${updated.orderNumber}`, 'success', 3000);
        },
        error: (err: Error) => {
          this.updating.set(false);
          this.notifications.show(err.message, 'error', 4000);
        },
      });
  }

  loadInvoice(order: OrderRecord): void {
    this.orderService.getStoreInvoice(order.id).subscribe({
      next: (inv) => this.activeInvoice.set(inv),
      error: (err: Error) => this.notifications.show(err.message, 'error', 4000),
    });
  }

  printInvoice(): void {
    window.print();
  }
}
