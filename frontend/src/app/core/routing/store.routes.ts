import { Route, Routes, UrlMatcher, UrlSegment } from '@angular/router';

/**
 * Matches an exact path and supplies the host's store as the `slug` route param,
 * so the storefront components work the same as under /shop/:slug.
 */
function storeMatcher(slug: string, pattern: string[]): UrlMatcher {
  return (segments) => {
    if (segments.length !== pattern.length) return null;
    const posParams: Record<string, UrlSegment> = { slug: new UrlSegment(slug, {}) };
    for (const [i, part] of pattern.entries()) {
      if (part.startsWith(':')) posParams[part.slice(1)] = segments[i];
      else if (segments[i].path !== part) return null;
    }
    return { consumed: segments, posParams };
  };
}

/** Routes served on `<slug>.storva.online`. */
export function buildStoreRoutes(slug: string, pages: Routes): Routes {
  const page = (source: string, pattern: string[]): Route => {
    const route: Route = { ...pages.find((r) => r.path === source)! };
    delete route.path;
    return { ...route, matcher: storeMatcher(slug, pattern) };
  };
  const pick = (path: string): Route => pages.find((r) => r.path === path)!;

  return [
    page('shop/:slug', []),
    page('shop/:slug/products/:productSlug', ['products', ':productSlug']),
    page('shop/:slug/checkout', ['checkout']),
    page('shop/:slug/orders', ['orders']),
    pick('login'),
    pick('register'),
    // Old /shop/... links keep working and are rewritten to the clean URL.
    { path: 'shop/:slug/products/:productSlug', redirectTo: '/products/:productSlug' },
    { path: 'shop/:slug/checkout', redirectTo: '/checkout' },
    { path: 'shop/:slug/orders', redirectTo: '/orders' },
    { path: 'shop/:slug', redirectTo: '/' },
    pick('**'),
  ];
}
