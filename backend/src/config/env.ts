import crypto from 'crypto';
import dotenv from 'dotenv';
import { z } from 'zod';
import { productionConfigIssues } from './productionChecks';

dotenv.config();

const rawEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    MONGODB_URI: z.string().trim().optional(),
    CORS_ORIGIN: z.string().trim().optional(),
    JWT_SECRET: z.string().trim().optional(),
    JWT_EXPIRES_IN: z.string().trim().default('15m'),
    JWT_REFRESH_SECRET: z.string().trim().optional(),
    JWT_REFRESH_EXPIRES_IN: z.string().trim().default('7d'),
    GOOGLE_CLIENT_ID: z.string().trim().optional(),
    ADMIN_EMAILS: z.string().trim().default(''),
    COOKIE_SECURE: z.enum(['true', 'false']).optional(),
    RAZORPAY_KEY_ID: z.string().trim().optional(),
    RAZORPAY_KEY_SECRET: z.string().trim().optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().trim().optional(),
    PAYMENT_TEST_MODE: z.enum(['true', 'false']).optional(),
    GEMINI_API_KEY: z.string().trim().optional(),
    GEMINI_MODEL: z.string().trim().default('gemini-3.5-flash-lite'),
    WHATSAPP_ACCESS_TOKEN: z.string().trim().optional(),
    WHATSAPP_PHONE_NUMBER_ID: z.string().trim().optional(),
    WHATSAPP_APP_SECRET: z.string().trim().optional(),
    WHATSAPP_VERIFY_TOKEN: z.string().trim().optional(),
    WHATSAPP_GRAPH_VERSION: z.string().trim().default('v26.0'),
    STORVA_WHATSAPP_NUMBER: z.string().trim().optional(),
    BREVO_API_KEY: z.string().trim().optional(),
    RESEND_API_KEY: z.string().trim().optional(),
    MAIL_FROM: z.string().trim().optional(),
    APP_URL: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (!data.MONGODB_URI) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONGODB_URI'],
          message: 'MONGODB_URI is required in production',
        });
      }
      if (!data.CORS_ORIGIN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGIN'],
          message: 'CORS_ORIGIN is required in production',
        });
      }
      if (!data.JWT_SECRET || data.JWT_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_SECRET'],
          message: 'JWT_SECRET must be at least 32 characters in production',
        });
      }
      if (!data.JWT_REFRESH_SECRET || data.JWT_REFRESH_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message: 'JWT_REFRESH_SECRET must be at least 32 characters in production',
        });
      }
      for (const [key, message] of productionConfigIssues(process.env)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${key} ${message}` });
      }
    }
  });

const parsed = rawEnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    '[STORVA API] Invalid environment configuration:',
    parsed.error.flatten().fieldErrors,
  );
  process.exit(1);
}

const data = parsed.data;
const isProduction = data.NODE_ENV === 'production';

/**
 * Validated runtime configuration.
 * Secrets are never hardcoded: production requires explicit env vars, while
 * development/test generate ephemeral CSPRNG secrets if unset.
 */
export const env = {
  NODE_ENV: data.NODE_ENV,
  PORT: data.PORT,
  MONGODB_URI:
    data.MONGODB_URI && data.MONGODB_URI.length > 0
      ? data.MONGODB_URI
      : 'mongodb://127.0.0.1:27017/storva',
  CORS_ORIGIN:
    data.CORS_ORIGIN && data.CORS_ORIGIN.length > 0
      ? data.CORS_ORIGIN
      : 'http://localhost:4200',
  JWT_SECRET:
    data.JWT_SECRET && data.JWT_SECRET.length > 0
      ? data.JWT_SECRET
      : crypto.randomBytes(32).toString('hex'),
  JWT_EXPIRES_IN: data.JWT_EXPIRES_IN,
  JWT_REFRESH_SECRET:
    data.JWT_REFRESH_SECRET && data.JWT_REFRESH_SECRET.length > 0
      ? data.JWT_REFRESH_SECRET
      : crypto.randomBytes(32).toString('hex'),
  JWT_REFRESH_EXPIRES_IN: data.JWT_REFRESH_EXPIRES_IN,
  GOOGLE_CLIENT_ID: data.GOOGLE_CLIENT_ID && data.GOOGLE_CLIENT_ID.length > 0
    ? data.GOOGLE_CLIENT_ID
    : undefined,
  ADMIN_EMAILS: data.ADMIN_EMAILS.split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  COOKIE_SECURE: data.COOKIE_SECURE ? data.COOKIE_SECURE === 'true' : isProduction,
  IS_PRODUCTION: isProduction,
  RAZORPAY_KEY_ID:
    data.RAZORPAY_KEY_ID && data.RAZORPAY_KEY_ID.length > 0 ? data.RAZORPAY_KEY_ID : undefined,
  RAZORPAY_KEY_SECRET:
    data.RAZORPAY_KEY_SECRET && data.RAZORPAY_KEY_SECRET.length > 0
      ? data.RAZORPAY_KEY_SECRET
      : undefined,
  GEMINI_API_KEY: data.GEMINI_API_KEY || undefined,
  GEMINI_MODEL: data.GEMINI_MODEL,
  WHATSAPP_ACCESS_TOKEN: data.WHATSAPP_ACCESS_TOKEN || undefined,
  WHATSAPP_PHONE_NUMBER_ID: data.WHATSAPP_PHONE_NUMBER_ID || undefined,
  WHATSAPP_APP_SECRET: data.WHATSAPP_APP_SECRET || undefined,
  WHATSAPP_VERIFY_TOKEN: data.WHATSAPP_VERIFY_TOKEN || undefined,
  WHATSAPP_GRAPH_VERSION: data.WHATSAPP_GRAPH_VERSION,
  // Public number merchants message, digits only with country code.
  STORVA_WHATSAPP_NUMBER: /^\d{10,15}$/.test((data.STORVA_WHATSAPP_NUMBER ?? '').replace(/[\s()+-]/g, ''))
    ? data.STORVA_WHATSAPP_NUMBER!.replace(/[\s()+-]/g, '')
    : undefined,
  RAZORPAY_WEBHOOK_SECRET:
    data.RAZORPAY_WEBHOOK_SECRET && data.RAZORPAY_WEBHOOK_SECRET.length > 0
      ? data.RAZORPAY_WEBHOOK_SECRET
      : undefined,
  PAYMENT_TEST_MODE: data.PAYMENT_TEST_MODE ? data.PAYMENT_TEST_MODE === 'true' : !isProduction,
  BREVO_API_KEY:
    data.BREVO_API_KEY && data.BREVO_API_KEY.length > 0 ? data.BREVO_API_KEY : undefined,
  RESEND_API_KEY:
    data.RESEND_API_KEY && data.RESEND_API_KEY.length > 0 ? data.RESEND_API_KEY : undefined,
  MAIL_FROM: data.MAIL_FROM && data.MAIL_FROM.length > 0 ? data.MAIL_FROM : undefined,
  APP_URL: data.APP_URL && data.APP_URL.length > 0 ? data.APP_URL : undefined,
} as const;
