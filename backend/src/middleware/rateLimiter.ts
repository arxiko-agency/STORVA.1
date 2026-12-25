import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../config/env';

/**
 * General API rate limiter applied to /api/v1 routes.
 */
export const apiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.IS_PRODUCTION ? 1500 : 3000,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests, please try again later.',
      },
    });
  },
});

/**
 * Stricter rate limiter for sensitive write or authentication endpoints.
 */
export const strictRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.IS_PRODUCTION ? 20 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many attempts, please try again later.',
      },
    });
  },
});

/**
 * Brute-force protection limiter for Google sign-in and session refresh endpoints.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.IS_PRODUCTION ? 10 : 50,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'AUTH_RATE_LIMIT_EXCEEDED',
        message: 'Too many authentication attempts, please try again in 15 minutes.',
      },
    });
  },
});

/** Store-subdomain sign-in; counted apart so it does not use up the login and refresh budget. */
export const handoffRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.IS_PRODUCTION ? 40 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'AUTH_RATE_LIMIT_EXCEEDED', message: 'Too many sign-in attempts, please try again later.' },
  },
});

/** Coupon, checkout and cancel actions by shoppers. */
export const shoppingRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.IS_PRODUCTION ? 100 : 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many requests, please try again later.' },
  },
});

/** Payment endpoints, counted separately from other actions. */
export const paymentRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.IS_PRODUCTION ? 20 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many requests, please try again later.' },
  },
});

/** Checkout quotes that carry a coupon code, so the quote endpoint cannot be used to guess codes. */
export const couponQuoteRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.IS_PRODUCTION ? 60 : 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => !req.body?.couponCode,
  message: {
    success: false,
    error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many requests, please try again later.' },
  },
});

/** Orders placed from one network at one store. Failed attempts are not counted. */
export const orderPlacementRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: env.IS_PRODUCTION ? 20 : 300,
  skipFailedRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}:${String(req.params.slug).toLowerCase()}`,
  message: {
    success: false,
    error: { code: 'ORDER_RATE_LIMITED', message: 'Too many orders, please try again later.' },
  },
});
