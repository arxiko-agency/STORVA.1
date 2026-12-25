import { Component, inject, OnInit, signal } from '@angular/core';
import { ApiService } from '../../core/services/api.service';

@Component({
  selector: 'app-whatsapp-link',
  template: `
    <section style="margin-top: 1.5rem">
      <h2>WhatsApp product upload</h2>
      @if (error()) { <p role="alert" style="color: #b00020">{{ error() }}</p> }
      @if (info(); as i) {
        @if (!i.configured) {
          <p>WhatsApp upload is not available yet.</p>
        } @else if (i.phone) {
          <p>Linked number: +{{ i.phone }}</p>
          <button type="button" class="btn-secondary" (click)="remove()">Unlink</button>
        } @else if (!i.storvaNumber) {
          <p>WhatsApp linking is not available yet.</p>
        } @else {
          <p>STORVA WhatsApp number: <a [href]="'https://wa.me/' + i.storvaNumber" target="_blank" rel="noopener">+{{ i.storvaNumber }}</a></p>
          <p>Link your WhatsApp number to add products by sending a photo (paid plans).</p>
          <button type="button" class="btn-primary" (click)="getCode()">Get link code</button>
          @if (code()) {
            <p>Within 10 minutes, send <strong>LINK {{ code() }}</strong> to +{{ i.storvaNumber }}.</p>
            <p><a [href]="'https://wa.me/' + i.storvaNumber + '?text=LINK%20' + code()" target="_blank" rel="noopener">Open WhatsApp with this message</a></p>
            <button type="button" class="btn-secondary" (click)="load()">I have sent it</button>
          }
        }
      }
    </section>
  `,
})
export class WhatsappLinkComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly info = signal<{ configured: boolean; phone: string | null; storvaNumber: string | null } | null>(null);
  readonly code = signal('');
  readonly error = signal('');
  private readonly fail = (e: Error) => this.error.set(e.message);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.error.set('');
    this.api.get<{ configured: boolean; phone: string | null; storvaNumber: string | null }>('/whatsapp/link').subscribe({
      next: (r) => this.info.set(r.data),
      error: this.fail,
    });
  }

  getCode(): void {
    this.api.post<{ code: string }>('/whatsapp/link', {}).subscribe({
      next: (r) => this.code.set(r.data.code),
      error: this.fail,
    });
  }

  remove(): void {
    this.api.delete('/whatsapp/link').subscribe({ next: () => this.load(), error: this.fail });
  }
}
