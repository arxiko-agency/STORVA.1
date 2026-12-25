import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { OrderService } from '../../../core/services/order.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-review-form',
  standalone: true,
  imports: [FormsModule],
  template: `
    @if (done()) {
      <small>Review of {{ name() }} submitted. It appears after the store approves it.</small>
    } @else if (!open()) {
      <button type="button" class="btn-secondary" (click)="open.set(true)">Review {{ name() }}</button>
    } @else {
      <form (ngSubmit)="submit()" style="display:grid;gap:0.5rem">
        <label>Rating for {{ name() }}
          <select [(ngModel)]="rating" name="rating">
            @for (n of [5, 4, 3, 2, 1]; track n) { <option [ngValue]="n">{{ n }} / 5</option> }
          </select>
        </label>
        <label>Your review
          <textarea [(ngModel)]="text" name="text" rows="3" minlength="3" maxlength="1000" required style="width:100%"></textarea>
        </label>
        @if (error()) { <small role="alert" style="color:#b91c1c">{{ error() }}</small> }
        <button type="submit" class="btn-primary" [disabled]="busy() || text.trim().length < 3">Submit review</button>
      </form>
    }
  `,
})
export class ReviewFormComponent {
  private readonly orders = inject(OrderService);
  readonly slug = input.required<string>();
  readonly orderId = input.required<string>();
  readonly productId = input.required<string>();
  readonly name = input.required<string>();

  readonly open = signal(false);
  readonly busy = signal(false);
  readonly done = signal(false);
  readonly error = signal('');
  rating = 5;
  text = '';

  submit(): void {
    this.busy.set(true);
    this.error.set('');
    this.orders
      .submitReview(this.slug(), this.orderId(), {
        productId: this.productId(),
        rating: this.rating,
        text: this.text.trim(),
      })
      .subscribe({
        next: () => this.done.set(true),
        error: (err: Error) => {
          this.error.set(err.message);
          this.busy.set(false);
        },
      });
  }
}
