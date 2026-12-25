import { inject, Injectable, signal } from '@angular/core';
import { map, Observable, tap } from 'rxjs';
import { ApiService } from './api.service';

export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  link?: string | null;
  readAt?: string | null;
  createdAt: string;
}

export interface NotificationPreferences {
  newOrderInApp: boolean;
  orderAlerts: boolean;
  lowStockInApp: boolean;
  lowStockEmail: boolean;
  lowStockThreshold: number;
  customerEmailUpdates: boolean;
}

export interface NotificationDeliveryItem {
  id: string;
  channel: 'email';
  kind: string;
  recipient: string;
  subject: string;
  status: 'sent' | 'skipped' | 'failed';
  error?: string | null;
  sentAt?: string | null;
  createdAt: string;
}

@Injectable({
  providedIn: 'root',
})
export class NotificationCenterService {
  private readonly api = inject(ApiService);
  readonly unreadCount = signal(0);

  listNotifications(unreadOnly = false): Observable<{ items: NotificationItem[]; unreadCount: number }> {
    return this.api
      .get<{ items: NotificationItem[]; unreadCount: number }>(
        `/notifications${unreadOnly ? '?unreadOnly=true' : ''}`,
      )
      .pipe(
        map((res) => res.data),
        tap((data) => this.unreadCount.set(data.unreadCount)),
      );
  }

  markRead(ids?: string[]): Observable<{ updated: number }> {
    return this.api
      .post<{ updated: number }>('/notifications/read', ids ? { ids } : {})
      .pipe(map((res) => res.data));
  }

  clearRead(): Observable<{ deleted: number }> {
    return this.api
      .delete<{ deleted: number }>('/notifications/read')
      .pipe(map((res) => res.data));
  }

  getPreferences(): Observable<{ prefs: NotificationPreferences; emailConfigured: boolean }> {
    return this.api
      .get<{ prefs: NotificationPreferences; emailConfigured: boolean }>('/notifications/preferences')
      .pipe(map((res) => res.data));
  }

  updatePreferences(prefs: Partial<NotificationPreferences>): Observable<NotificationPreferences> {
    return this.api
      .put<NotificationPreferences>('/notifications/preferences', prefs)
      .pipe(map((res) => res.data));
  }

  listDeliveries(): Observable<NotificationDeliveryItem[]> {
    return this.api
      .get<NotificationDeliveryItem[]>('/notifications/deliveries')
      .pipe(map((res) => res.data));
  }
}
