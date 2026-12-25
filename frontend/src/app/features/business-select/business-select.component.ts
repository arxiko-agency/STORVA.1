import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-business-select',
  standalone: true,
  imports: [RouterLink],
  template: `
    <h1>What would you like to set up?</h1>
    <p>Both options use the same Google account.</p>
    <div class="choices">
      <a class="choice" routerLink="/dashboard">
        <h2>Mobile Online Store</h2>
        <p>Manage your products, orders and customers.</p>
        <strong>Open Online Store</strong>
      </a>
      <a class="choice" routerLink="/qr-menu-demo">
        <span class="tag">Demo</span>
        <h2>QR Digital Menu</h2>
        <p>Try setting up a restaurant menu. Nothing is saved or published.</p>
        <strong>Try the demo</strong>
      </a>
    </div>
  `,
  styles: `
    .choices { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); }
    .choice { display: block; padding: 1.5rem; background: var(--color-surface); border: 2px solid var(--color-border); border-radius: var(--radius-lg); }
    .choice:hover, .choice:focus-visible { border-color: var(--color-primary); }
    .tag { display: inline-block; padding: 0.1rem 0.6rem; border-radius: 999px; background: #fef3c7; color: var(--color-warning); font-weight: 700; font-size: 0.8rem; }
  `,
})
export class BusinessSelectComponent {}
