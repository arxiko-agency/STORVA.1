import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import {
  CreateStorePayload,
  StoreAvailability,
  StoreRecord,
  StoreStatus,
  UpdateStorePayload,
} from '../models/store.model';
import { ApiService } from './api.service';

@Injectable({
  providedIn: 'root',
})
export class StoreService {
  private readonly api = inject(ApiService);

  getMyStores(): Observable<StoreRecord[]> {
    return this.api.get<StoreRecord[]>('/stores/mine').pipe(map((res) => res.data));
  }

  getAllStores(status?: StoreStatus): Observable<StoreRecord[]> {
    const params = status ? { status } : undefined;
    return this.api.get<StoreRecord[]>('/stores', params).pipe(map((res) => res.data));
  }

  checkAvailability(name?: string, slug?: string): Observable<StoreAvailability> {
    const params: Record<string, string> = {};
    if (name) params['name'] = name;
    if (slug) params['slug'] = slug;
    return this.api
      .get<StoreAvailability>('/stores/availability', params)
      .pipe(map((res) => res.data));
  }

  createStore(payload: CreateStorePayload): Observable<StoreRecord> {
    return this.api.post<StoreRecord>('/stores', payload).pipe(map((res) => res.data));
  }

  updateStore(storeId: string, payload: UpdateStorePayload): Observable<StoreRecord> {
    return this.api.patch<StoreRecord>(`/stores/${storeId}`, payload).pipe(map((res) => res.data));
  }

  updateStoreStatus(storeId: string, status: StoreStatus): Observable<StoreRecord> {
    return this.api
      .patch<StoreRecord>(`/stores/${storeId}/status`, { status })
      .pipe(map((res) => res.data));
  }
}
