import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { apiErrorInterceptor } from './core/interceptors/api-error.interceptor';
import { authTokenInterceptor } from './core/interceptors/auth-token.interceptor';
import { tenantContextInterceptor } from './core/interceptors/tenant-context.interceptor';
import { routes } from './app.routes';
import { getStoreSlugFromHost } from './core/routing/store-host';
import { buildStoreRoutes } from './core/routing/store.routes';

const storeSlug = getStoreSlugFromHost();

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(storeSlug ? buildStoreRoutes(storeSlug, routes) : routes),
    provideHttpClient(
      withXhr(),
      withInterceptors([authTokenInterceptor, tenantContextInterceptor, apiErrorInterceptor]),
    ),
  ],
};
