import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { AppStateService } from '../services/app-state.service';

/**
 * Attaches `x-tenant-slug` to outgoing API requests when a store workspace is active.
 */
export const tenantContextInterceptor: HttpInterceptorFn = (req, next) => {
  const appState = inject(AppStateService);
  const slug = appState.activeTenantSlug();

  if (!slug) {
    return next(req);
  }

  const scopedReq = req.clone({
    setHeaders: {
      'x-tenant-slug': slug,
    },
  });

  return next(scopedReq);
};
