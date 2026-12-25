import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-not-found',
  standalone: true,
  imports: [RouterLink],
  template: `
    <section class="not-found">
      <h1>404 — Page Not Found</h1>
      <p>The requested route does not exist in STORVA.</p>
      <a class="back-link" routerLink="/">Return to Architecture Overview</a>
    </section>
  `,
  styles: [
    `
      .not-found {
        padding: 3rem 1.5rem;
        text-align: center;
      }
      .not-found p {
        color: var(--color-text-muted);
        margin-bottom: 1.5rem;
      }
      .back-link {
        color: var(--color-primary);
        font-weight: 600;
      }
    `,
  ],
})
export class NotFoundComponent {}
