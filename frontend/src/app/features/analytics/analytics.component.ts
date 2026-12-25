import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AnalyticsService, StoreAnalyticsReport } from '../../core/services/analytics.service';
import { AppStateService } from '../../core/services/app-state.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-analytics',
  imports: [FormsModule],
  styles: `
    .row, .cards { display: flex; flex-wrap: wrap; gap: 0.75rem; margin-bottom: 1rem; }
    .cards > div { flex: 1 1 9rem; border: 1px solid #ddd; border-radius: 8px; padding: 0.75rem; }
    .cards strong { display: block; font-size: 1.3rem; }
    .bar { height: 0.6rem; background: var(--color-primary); border-radius: 4px; }
    .scroll { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; }
    th, td { text-align: left; padding: 0.35rem 0.5rem; border-bottom: 1px solid #eee; }
  `,
  template: `
    <h1>Analytics</h1>
    @if (!appState.activeTenantSlug()) {
      <p class="muted">Select or create a store first.</p>
    } @else {
      <div class="row">
        <label>From <input type="date" [(ngModel)]="from" /></label>
        <label>To <input type="date" [(ngModel)]="to" /></label>
        <button type="button" class="btn-primary" (click)="load()">Apply</button>
        <span class="muted">Empty dates show the last 30 days.</span>
      </div>
      @if (error()) { <div class="alert-error" role="alert">{{ error() }}</div> }
      @if (report(); as r) {
        <div class="cards">
          <div>Orders<strong>{{ r.summary.totalOrders }}</strong></div>
          <div>Sales<strong>₹{{ r.summary.totalSales }}</strong></div>
          <div>Net revenue<strong>₹{{ r.summary.netRevenue }}</strong></div>
          <div>Average order<strong>₹{{ r.summary.averageOrderValue }}</strong></div>
        </div>
        <h2>Sales over time</h2>
        @for (t of r.salesTrends; track t.key) {
          <div>
            <small>{{ t.label }} · ₹{{ t.sales }} · {{ t.orders }} orders</small>
            <div class="bar" [style.width.%]="barWidth(t.sales)"></div>
          </div>
        }
        <h2>Product performance</h2>
        <div class="scroll">
          <table>
            <thead><tr><th>Product</th><th>Sold</th><th>Revenue</th><th>Share</th><th>Stock</th></tr></thead>
            <tbody>
              @for (p of r.productPerformance; track p.productId) {
                <tr><td>{{ p.name }}</td><td>{{ p.unitsSold }}</td><td>₹{{ p.revenue }}</td><td>{{ p.revenueSharePct }}%</td><td>{{ p.stockQuantity }}</td></tr>
              } @empty {
                <tr><td colspan="5">No products yet.</td></tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
  `,
})
export class AnalyticsComponent implements OnInit {
  private readonly api = inject(AnalyticsService);
  readonly appState = inject(AppStateService);
  readonly report = signal<StoreAnalyticsReport | null>(null);
  readonly error = signal('');
  from = '';
  to = '';

  ngOnInit(): void {
    if (this.appState.activeTenantSlug()) this.load();
  }

  load(): void {
    this.error.set('');
    this.api.getStoreAnalytics(30, { from: this.from || undefined, to: this.to || undefined }).subscribe({
      next: (r) => this.report.set(r),
      error: (e: Error) => {
        this.report.set(null);
        this.error.set(e.message);
      },
    });
  }

  barWidth(sales: number): number {
    const max = Math.max(0, ...(this.report()?.salesTrends.map((t) => t.sales) ?? []));
    return max ? (sales / max) * 100 : 0;
  }
}
