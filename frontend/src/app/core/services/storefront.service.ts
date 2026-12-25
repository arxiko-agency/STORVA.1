import { inject, Injectable } from '@angular/core';
import { map, Observable, shareReplay, tap } from 'rxjs';
import { STORE_HOST_SLUG } from '../routing/store-host';
import {
  PublicProductDetailPayload,
  PublicStorefrontPayload,
  StoreThemeConfig,
  ThemePresetDefinition,
} from '../models/storefront.model';
import { ApiService } from './api.service';

@Injectable({
  providedIn: 'root',
})
export class StorefrontService {
  private readonly api = inject(ApiService);
  private readonly hostSlug = inject(STORE_HOST_SLUG);

  private readonly cache = new Map<string, { at: number; value$: Observable<unknown> }>();

  /** Public catalog data only: reused for 30 s, never kept after an error. */
  private cached<T>(key: string, source$: Observable<T>): Observable<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < 30_000) return hit.value$ as Observable<T>;
    const value$ = source$.pipe(tap({ error: () => this.cache.delete(key) }), shareReplay(1));
    this.cache.set(key, { at: Date.now(), value$ });
    return value$;
  }

  getPublicStorefront(
    slug: string,
    filters?: { categoryId?: string; search?: string; page?: number; limit?: number },
  ): Observable<PublicStorefrontPayload> {
    const params: Record<string, string | number> = {};
    if (filters?.categoryId) params['categoryId'] = filters.categoryId;
    if (filters?.search) params['search'] = filters.search;
    if (filters?.page) params['page'] = filters.page;
    if (filters?.limit) params['limit'] = filters.limit;

    // On a store subdomain the backend picks the tenant from the Host header.
    const path =
      slug === this.hostSlug ? '/storefront/resolve/by-host' : `/storefront/${encodeURIComponent(slug)}`;

    return this.cached(`list:${path}:${JSON.stringify(params)}`, this.api
      .get<PublicStorefrontPayload>(path, params)
      .pipe(map((res) => res.data)));
  }

  getPublicProductDetail(slug: string, productSlug: string): Observable<PublicProductDetailPayload> {
    return this.cached(`item:${slug}:${productSlug}`, this.api
      .get<PublicProductDetailPayload>(
        `/storefront/${encodeURIComponent(slug)}/products/${encodeURIComponent(productSlug)}`,
      )
      .pipe(map((res) => res.data)));
  }

  getThemePresets(): Observable<ThemePresetDefinition[]> {
    return this.api.get<ThemePresetDefinition[]>('/themes/presets').pipe(map((res) => res.data));
  }

  getCurrentTheme(): Observable<StoreThemeConfig> {
    return this.api.get<StoreThemeConfig>('/themes/current').pipe(map((res) => res.data));
  }

  saveCurrentTheme(payload: Partial<StoreThemeConfig>): Observable<StoreThemeConfig> {
    return this.api.put<StoreThemeConfig>('/themes/current', payload).pipe(map((res) => res.data));
  }

  publishCurrentTheme(): Observable<StoreThemeConfig> {
    return this.api
      .post<StoreThemeConfig>('/themes/current/publish', {})
      .pipe(map((res) => res.data));
  }
}
