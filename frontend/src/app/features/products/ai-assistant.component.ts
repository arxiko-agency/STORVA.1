import { Component, inject, input, OnInit, output, signal } from '@angular/core';
import { ApiService } from '../../core/services/api.service';

interface AiStatus {
  configured: boolean;
  allowed: boolean;
  unlimited: boolean;
  remaining: number | null;
  resetsAt: string;
}

@Component({
  selector: 'app-ai-assistant',
  template: `
    @if (status(); as s) {
      <fieldset style="margin: 1rem 0; padding: 0.75rem; border: 1px solid #ddd; border-radius: 8px">
        <legend>AI Studio</legend>
        @if (!s.configured) {
          <p>AI Studio: Coming soon.</p>
        } @else if (!s.allowed) {
          <p>AI Studio is locked. Upgrade your plan to use it.</p>
        } @else {
          <p>
            {{ s.unlimited ? 'Unlimited' : s.remaining + ' credits left' }}
            @if (!s.unlimited) { · resets {{ s.resetsAt.slice(0, 10) }} }
          </p>
          <div style="display: flex; flex-wrap: wrap; gap: 0.5rem">
            @for (t of tasks; track t.id) {
              <button type="button" class="btn-secondary" [disabled]="busy()" (click)="run(t.id)">{{ t.label }}</button>
            }
            <label>From photo (3)
              <input type="file" accept="image/jpeg,image/png,image/webp" [disabled]="busy()" (change)="photo($event)" />
            </label>
          </div>
          @if (busy()) { <p>Generating…</p> }
          @if (error()) { <p role="alert" style="color: #b00020">{{ error() }}</p> }
          @for (r of results(); track r.key) {
            <label style="display: block; margin-top: 0.5rem">{{ r.key }}
              <textarea #box rows="3" style="width: 100%" [value]="r.value"></textarea>
            </label>
            @if (r.key === 'title') {
              <button type="button" class="btn-secondary" (click)="apply.emit({ name: box.value })">Use as name</button>
            } @else if (r.key === 'description') {
              <button type="button" class="btn-secondary" (click)="apply.emit({ description: box.value })">Use as description</button>
            } @else {
              <button type="button" class="btn-secondary" (click)="copy(box.value)">Copy</button>
            }
          }
        }
      </fieldset>
    }
  `,
})
export class AiAssistantComponent implements OnInit {
  readonly name = input('');
  readonly description = input('');
  readonly apply = output<{ name?: string; description?: string }>();

  private readonly api = inject(ApiService);
  readonly status = signal<AiStatus | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly results = signal<{ key: string; value: string }[]>([]);
  readonly tasks = [
    { id: 'title', label: 'Title (1)' },
    { id: 'description', label: 'Description (2)' },
    { id: 'seo', label: 'SEO (2)' },
    { id: 'caption', label: 'Caption (1)' },
  ];

  ngOnInit(): void {
    this.api.get<AiStatus>('/ai/status').subscribe({ next: (r) => this.status.set(r.data) });
  }

  run(task: string, image?: File): void {
    const body = new FormData();
    body.set('task', task);
    body.set('name', this.name());
    body.set('description', this.description());
    if (image) body.set('image', image);
    this.busy.set(true);
    this.error.set('');
    this.api.post<{ result: Record<string, string>; status: AiStatus }>('/ai/generate', body).subscribe({
      next: (r) => {
        this.results.set(Object.entries(r.data.result).map(([key, value]) => ({ key, value })));
        this.status.set(r.data.status);
        this.busy.set(false);
      },
      error: (e: Error) => {
        this.error.set(e.message);
        this.busy.set(false);
      },
    });
  }

  photo(event: Event): void {
    const el = event.target as HTMLInputElement;
    const file = el.files?.[0];
    if (file) this.run('extract', file);
    el.value = '';
  }

  copy(text: string): void {
    void navigator.clipboard?.writeText(text);
  }
}
