import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppStateService } from '../../core/services/app-state.service';
import { AiAssistantComponent } from '../products/ai-assistant.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-ai-studio',
  imports: [AiAssistantComponent, RouterLink],
  styles: `label { display: block; margin-bottom: 0.75rem; } input, textarea { width: 100%; }`,
  template: `
    <h1>AI Studio</h1>
    @if (!appState.activeTenantSlug()) {
      <p class="muted">Select or create a store first.</p>
    } @else {
      <p class="muted">Write product titles, descriptions, SEO text and captions.</p>
      <label>Product name <input type="text" maxlength="160" [value]="name()" (input)="name.set($any($event.target).value)" /></label>
      <label>Description <textarea rows="4" maxlength="5000" [value]="description()" (input)="description.set($any($event.target).value)"></textarea></label>
      <app-ai-assistant [name]="name()" [description]="description()" (apply)="use($event)" />
      <p><a routerLink="/subscriptions">Plans and AI credits</a></p>
    }
  `,
})
export class AiStudioComponent {
  readonly appState = inject(AppStateService);
  readonly name = signal('');
  readonly description = signal('');

  use(value: { name?: string; description?: string }): void {
    if (value.name !== undefined) this.name.set(value.name);
    if (value.description !== undefined) this.description.set(value.description);
  }
}
