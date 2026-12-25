import type { TodaySummary } from '../../core/services/analytics.service';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  AnalyticsService,
  ReportGranularity,
  StoreAnalyticsReport,
} from '../../core/services/analytics.service';
import { AppStateService } from '../../core/services/app-state.service';
import { AuthService } from '../../core/services/auth.service';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, LoadingSpinnerComponent, StatusBadgeComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent implements OnInit {
  private readonly analytics = inject(AnalyticsService);
  readonly appState = inject(AppStateService);
  readonly auth = inject(AuthService);

  readonly days = signal(30);
  readonly granularity = signal<ReportGranularity>('daily');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly report = signal<StoreAnalyticsReport | null>(null);
  fromDate = '';
  toDate = '';

  readonly today = signal<TodaySummary | null>(null);

  ngOnInit(): void {
    if (this.appState.activeTenantSlug() && this.auth.user()?.role !== 'customer') {
      this.loadAnalytics(this.days());
    }
  }

  loadAnalytics(days = this.days()): void {
    this.days.set(days);
    this.analytics.getToday().subscribe({
      next: (t) => this.today.set(t),
      error: () => this.today.set(null),
    });
    this.loading.set(true);
    this.error.set(null);

    this.analytics
      .getStoreAnalytics(days, {
        granularity: this.granularity(),
        from: this.fromDate || undefined,
        to: this.toDate || undefined,
      })
      .subscribe({
        next: (data) => {
          this.report.set(data);
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.loading.set(false);
        },
      });
  }

  setGranularity(g: ReportGranularity): void {
    this.granularity.set(g);
    this.loadAnalytics(this.days());
  }

  hasAnySales(trends: StoreAnalyticsReport['salesTrends']): boolean {
    return trends.some((t) => t.sales > 0 || t.orders > 0);
  }

  maxDailySales(trends: StoreAnalyticsReport['salesTrends']): number {
    return Math.max(1, ...trends.map((t) => t.sales));
  }
}
