import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { ApiService } from '../../core/services/api.service';
import { AppStateService } from '../../core/services/app-state.service';

type Status = 'pending' | 'approved' | 'rejected';

interface StoreReview {
  id: string;
  productName: string;
  rating: number;
  text: string;
  authorName: string;
  status: Status;
  createdAt: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-reviews',
  standalone: true,
  imports: [DatePipe],
  template: `
    <h1>Product Reviews</h1>
    <p class="muted">Only verified buyers with a delivered order can review. Approve a review to show it in your store.</p>

    @if (!appState.activeTenantSlug()) {
      <p>Select a store first.</p>
    } @else {
      <div style="display:flex;gap:0.5rem;margin:1rem 0">
        @for (s of statuses; track s) {
          <button type="button" [class]="s === status() ? 'btn-primary' : 'btn-secondary'" (click)="load(s)">{{ s }}</button>
        }
      </div>
      @if (error()) { <p role="alert" style="color:#b00020">{{ error() }}</p> }
      @if (loading()) {
        <p>Loading...</p>
      } @else {
        @for (r of reviews(); track r.id) {
          <article style="border:1px solid #d1d5db;border-radius:8px;padding:1rem;margin-bottom:0.75rem">
            <strong>{{ r.productName }}</strong> · {{ r.rating }}/5
            <p style="white-space:pre-line;overflow-wrap:anywhere">{{ r.text }}</p>
            <small>{{ r.authorName }} · {{ r.createdAt | date: 'mediumDate' }}</small>
            <div style="display:flex;gap:0.5rem;margin-top:0.5rem">
              @if (r.status !== 'approved') {
                <button type="button" class="btn-primary" (click)="moderate(r.id, 'approved')">Approve</button>
              }
              @if (r.status !== 'rejected') {
                <button type="button" class="btn-secondary" (click)="moderate(r.id, 'rejected')">Reject</button>
              }
            </div>
          </article>
        } @empty {
          <p>No {{ status() }} reviews.</p>
        }
      }
    }
  `,
})
export class ReviewsComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly appState = inject(AppStateService);
  readonly statuses: Status[] = ['pending', 'approved', 'rejected'];
  readonly status = signal<Status>('pending');
  readonly reviews = signal<StoreReview[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');

  ngOnInit(): void {
    if (this.appState.activeTenantSlug()) this.load('pending');
  }

  load(status: Status): void {
    this.status.set(status);
    this.loading.set(true);
    this.error.set('');
    this.api.get<StoreReview[]>('/reviews', { status }).subscribe({
      next: (res) => {
        this.reviews.set(res.data);
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.loading.set(false);
      },
    });
  }

  moderate(id: string, status: 'approved' | 'rejected'): void {
    this.api.patch(`/reviews/${encodeURIComponent(id)}`, { status }).subscribe({
      next: () => this.reviews.update((list) => list.filter((r) => r.id !== id)),
      error: (err: Error) => this.error.set(err.message),
    });
  }
}
