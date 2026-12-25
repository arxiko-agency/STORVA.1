import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { AppError } from '../utils/AppError';

interface NormalizedError {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  isOperational: boolean;
}

function normalizeError(err: unknown): NormalizedError {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      details: err.details,
      isOperational: true,
    };
  }

  if (err instanceof ZodError) {
    return {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
      isOperational: true,
    };
  }

  if (err instanceof mongoose.Error.ValidationError) {
    return {
      statusCode: 400,
      code: 'MONGOOSE_VALIDATION_ERROR',
      message: 'Database validation failed',
      details: Object.values(err.errors).map((e) => ({
        path: e.path,
        message: e.message,
      })),
      isOperational: true,
    };
  }

  if (err instanceof mongoose.Error.VersionError) {
    return { statusCode: 409, code: 'ORDER_CHANGED', message: 'This record changed. Please retry.', isOperational: true };
  }

  // Outages are temporary: answer 503 and keep driver details (hosts, ports) out of the response.
  if (
    err instanceof Error &&
    (/^Mongo(ose)?(ServerSelection|Network|NetworkTimeout|NotConnected)Error$/.test(err.name) ||
      /buffering timed out/.test(err.message))
  ) {
    console.error('[STORVA API] Database unavailable:', err.name);
    return {
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      message: 'The service is temporarily unavailable. Please try again.',
      isOperational: true,
    };
  }

  if (err instanceof mongoose.Error.CastError) {
    return {
      statusCode: 400,
      code: 'INVALID_IDENTIFIER',
      message: `Invalid value for ${err.path}`,
      isOperational: true,
    };
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  ) {
    return {
      statusCode: 409,
      code: 'DUPLICATE_RESOURCE',
      message: 'A resource with the provided unique identifier already exists',
      isOperational: true,
    };
  }

  if (err instanceof multer.MulterError) {
    return {
      statusCode: 400,
      code: 'UPLOAD_ERROR',
      message: err.message,
      isOperational: true,
    };
  }

  if (err instanceof SyntaxError && 'body' in err) {
    return {
      statusCode: 400,
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body',
      isOperational: true,
    };
  }

  // body-parser client errors (too large, bad charset) carry their own 4xx status.
  if (err instanceof Error && 'type' in err && 'status' in err) {
    const status = Number(err.status);
    if (status >= 400 && status < 500) {
      return { statusCode: status, code: 'BAD_REQUEST', message: err.message, isOperational: true };
    }
  }

  const fallbackMessage = err instanceof Error ? err.message : 'An unexpected error occurred';
  return {
    statusCode: 500,
    code: 'INTERNAL_ERROR',
    message: env.NODE_ENV !== 'production' ? fallbackMessage : 'An unexpected error occurred',
    isOperational: false,
  };
}

/**
 * Fallback middleware for unmatched routes.
 */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND'));
}

/**
 * Centralized Express error handler returning consistent JSON envelopes.
 */
export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const normalized = normalizeError(err);

  if (!normalized.isOperational) {
    console.error('[STORVA API] Unhandled error:', err);
  }

  res.status(normalized.statusCode).json({
    success: false,
    error: {
      code: normalized.code,
      message: normalized.message,
      ...(normalized.details !== undefined && { details: normalized.details }),
      ...(env.NODE_ENV === 'development' && { stack: err.stack }),
    },
  });
}
