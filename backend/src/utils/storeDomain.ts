import { AppError } from './AppError';

export const STORVA_ROOT_DOMAIN = 'storva.online';

export const RESERVED_STORE_SLUGS = new Set([
  'www',
  'api',
  'admin',
  'app',
  'auth',
  'billing',
  'cdn',
  'dashboard',
  'docs',
  'help',
  'login',
  'mail',
  'register',
  'shop',
  'static',
  'status',
  'store',
  'stores',
  'storva',
  'support',
]);

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function normalizeStoreSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function validateStoreSlug(rawSlug: string): string {
  const slug = rawSlug.trim().toLowerCase();

  if (slug.length < 3 || slug.length > 63 || !SLUG_REGEX.test(slug)) {
    throw new AppError(
      'Store domain identifier must be 3-63 characters using lowercase letters, numbers, and hyphens (cannot start or end with a hyphen)',
      400,
      'INVALID_STORE_SLUG',
    );
  }

  if (RESERVED_STORE_SLUGS.has(slug)) {
    throw new AppError(
      `Store domain identifier "${slug}" is reserved`,
      400,
      'RESERVED_STORE_SLUG',
    );
  }

  return slug;
}

export function buildStoreDomain(slug: string): { domain: string; storeUrl: string } {
  const domain = `${slug}.${STORVA_ROOT_DOMAIN}`;
  return {
    domain,
    storeUrl: `https://${domain}`,
  };
}

/**
 * Returns the store slug for a `<slug>.storva.online` Host header, otherwise null.
 * Only a single, non-reserved label counts as a store.
 */
export function extractSlugFromHost(hostHeader?: string): string | null {
  if (!hostHeader) return null;
  const host = (hostHeader.split(':')[0] ?? '').trim().toLowerCase().replace(/\.$/, '');
  const suffix = `.${STORVA_ROOT_DOMAIN}`;
  if (!host.endsWith(suffix)) return null;
  const slug = host.slice(0, -suffix.length);
  return SLUG_REGEX.test(slug) && !RESERVED_STORE_SLUGS.has(slug) ? slug : null;
}
