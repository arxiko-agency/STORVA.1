import { NextFunction, Request, Response } from 'express';

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'password',
  'secret',
  'apikey',
  'api_key',
  'search', // order and customer searches carry names, emails and phone numbers
]);

function sanitizeUrlForLog(originalUrl: string): string {
  const [pathname, queryString] = originalUrl.split('?');
  if (!queryString) {
    return pathname ?? '/';
  }

  const params = new URLSearchParams(queryString);
  for (const key of params.keys()) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      params.set(key, '[REDACTED]');
    }
  }
  return `${pathname}?${params.toString()}`;
}

/**
 * Secure HTTP request logger:
 * - Never logs request bodies, cookies, or Authorization headers
 * - Redacts sensitive query parameters
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = performance.now();
  const safeUrl = sanitizeUrlForLog(req.originalUrl);

  res.on('finish', () => {
    const durationMs = (performance.now() - start).toFixed(1);
    console.info(
      `[STORVA API] ${new Date().toISOString()} ${req.method} ${safeUrl} -> ${res.statusCode} (${durationMs}ms)`,
    );
  });

  next();
}
