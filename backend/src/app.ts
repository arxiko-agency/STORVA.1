import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Application, NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { env } from './config/env';
import { UPLOAD_ROOT_DIR } from './config/upload';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { apiRateLimiter } from './middleware/rateLimiter';
import { requestLogger } from './middleware/requestLogger';
import { resolveTenantContext } from './middleware/tenantContext';
import { apiV1Router } from './routes';
import { webhooksRouter } from './routes/webhooks.routes';

/**
 * Sets strict cache-control headers on API responses so sensitive data is not cached.
 */
function noCacheHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
}

function stripMongoOperators(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripMongoOperators);
  }
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.startsWith('$') || k.includes('.')) continue;
      clean[k] = stripMongoOperators(v);
    }
    return clean;
  }
  return value;
}

function sanitizeInputs(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    req.body = stripMongoOperators(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = stripMongoOperators(req.query) as Request['query'];
  }
  next();
}

/**
 * Creates and configures the Express application with security middleware.
 */
export function createApp(): Application {
  mongoose.set('strictQuery', true);
  // Do not enable Mongoose sanitizeFilter globally: it rewrites our own $gte/$in/$exists filters.
  // User input is stripped of operator keys by sanitizeInputs in app.ts.
  mongoose.set('sanitizeFilter', false);

  const app = express();

  app.disable('x-powered-by');
  if (env.IS_PRODUCTION) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'x-tenant-id',
        'x-tenant-slug',
        'x-cart-session',
        'x-idempotency-key',
      ],
      credentials: true,
      maxAge: 600,
    }),
  );

  // Mount raw-body payment webhooks BEFORE express.json() so HMAC signatures verify exact bytes
  app.use('/api/v1/webhooks', requestLogger, webhooksRouter);

  app.use('/api/v1/whatsapp/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));
  app.use(sanitizeInputs);
  app.use(cookieParser());
  app.use(requestLogger);

  app.use(
    '/uploads',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      next();
    },
    express.static(UPLOAD_ROOT_DIR, { dotfiles: 'deny', index: false }),
  );

  app.use('/api/v1', noCacheHeaders, apiRateLimiter, resolveTenantContext, apiV1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
