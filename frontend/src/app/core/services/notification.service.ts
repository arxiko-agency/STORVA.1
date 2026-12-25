import { Injectable, signal } from '@angular/core';

export type ToastLevel = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: number;
  level: ToastLevel;
  text: string;
}

@Injectable({
  providedIn: 'root',
})
export class NotificationService {
  private nextId = 1;
  readonly messages = signal<ToastMessage[]>([]);

  show(text: string, level: ToastLevel = 'info', durationMs = 4000): void {
    const id = this.nextId++;
    this.messages.update((list) => [...list, { id, level, text }]);

    if (durationMs > 0) {
      setTimeout(() => this.dismiss(id), durationMs);
    }
  }

  dismiss(id: number): void {
    this.messages.update((list) => list.filter((item) => item.id !== id));
  }
}
