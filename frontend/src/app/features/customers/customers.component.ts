import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { OrderRecord } from '../../core/models/order.model';
import { AppStateService } from '../../core/services/app-state.service';
import { CustomerRecord, CustomerService } from '../../core/services/customer.service';
import { NotificationService } from '../../core/services/notification.service';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-customers',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, LoadingSpinnerComponent],
  templateUrl: './customers.component.html',
  styleUrl: './customers.component.css',
})
export class CustomersComponent implements OnInit {
  private readonly customerService = inject(CustomerService);
  private readonly notifications = inject(NotificationService);
  readonly appState = inject(AppStateService);

  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly customers = signal<CustomerRecord[]>([]);
  readonly selected = signal<{ customer: CustomerRecord; orders: OrderRecord[] } | null>(null);

  readonly page = signal(1);
  readonly totalPages = signal(1);
  searchTerm = '';
  notesInput = '';
  tagsInput = '';

  ngOnInit(): void {
    if (this.appState.activeTenantSlug()) {
      this.loadCustomers();
    }
  }

  loadCustomers(): void {
    this.loading.set(true);
    this.error.set(null);
    this.customerService
      .listCustomers({ search: this.searchTerm.trim() || undefined, page: this.page() })
      .subscribe({
        next: (res) => {
          this.customers.set(res.items);
          this.totalPages.set(res.pagination.totalPages);
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.loading.set(false);
        },
      });
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages()) return;
    this.page.set(page);
    this.loadCustomers();
  }

  search(): void {
    this.page.set(1);
    this.loadCustomers();
  }

  openCustomer(c: CustomerRecord): void {
    this.customerService.getCustomerDetail(c.id).subscribe({
      next: (detail) => {
        this.selected.set(detail);
        this.notesInput = detail.customer.notes ?? '';
        this.tagsInput = detail.customer.tags.join(', ');
      },
      error: (err: Error) => this.notifications.show(err.message, 'error', 4000),
    });
  }

  saveNotesAndTags(): void {
    const cur = this.selected();
    if (!cur) return;
    const tags = this.tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    this.saving.set(true);
    this.customerService
      .updateCustomer(cur.customer.id, { notes: this.notesInput, tags })
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.selected.set({ customer: updated, orders: cur.orders });
          this.customers.update((list) =>
            list.map((item) => (item.id === updated.id ? updated : item)),
          );
          this.notifications.show('Customer details saved', 'success', 2500);
        },
        error: (err: Error) => {
          this.saving.set(false);
          this.notifications.show(err.message, 'error', 4000);
        },
      });
  }
}
