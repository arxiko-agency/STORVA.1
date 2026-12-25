import { InjectionToken } from '@angular/core';

export const ROOT_DOMAIN = 'storva.online';

/** Mirrors RESERVED_STORE_SLUGS in backend/src/utils/storeDomain.ts. */
const RESERVED = new Set([
  'www', 'api', 'admin', 'app', 'auth', 'billing', 'cdn', 'dashboard', 'docs', 'help',
  'login', 'mail', 'register', 'shop', 'static', 'status', 'store', 'stores', 'storva', 'support',
]);

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;

const browserHost = (): string => (typeof window === 'undefined' ? '' : window.location.hostname);

/** Returns the store slug for `<slug>.storva.online`, otherwise null. */
export function getStoreSlugFromHost(hostname: string = browserHost()): string | null {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  const suffix = `.${ROOT_DOMAIN}`;
  if (!host.endsWith(suffix)) return null;
  const slug = host.slice(0, -suffix.length);
  return SLUG_REGEX.test(slug) && !RESERVED.has(slug) ? slug : null;
}

/** Store slug of the current hostname; a token so specs can stand in for a subdomain. */
export const STORE_HOST_SLUG = new InjectionToken<string | null>('STORE_HOST_SLUG', {
  providedIn: 'root',
  factory: () => getStoreSlugFromHost(),
});

/** Router commands for a storefront page: clean paths on a store subdomain. */
export function storeLink(slug: string, ...rest: string[]): string[] {
  return getStoreSlugFromHost() ? ['/', ...rest] : ['/shop', slug, ...rest];
}

/** Public address of a store, for links opened from the merchant dashboard. */
export function storefrontUrl(slug: string, hostname: string = browserHost()): string {
  const onPlatform = hostname === ROOT_DOMAIN || hostname === `www.${ROOT_DOMAIN}`;
  return onPlatform ? `https://${slug}.${ROOT_DOMAIN}` : `/shop/${slug}`;
}
