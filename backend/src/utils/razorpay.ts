import crypto from 'crypto';
import { env } from '../config/env';
import { AppError } from './AppError';

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';
const SIMULATED_TEST_SECRET = crypto.randomBytes(32).toString('hex');

export type RazorpayMode = 'test' | 'live';

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  mode: RazorpayMode;
  isSimulatedTest: boolean;
}

export interface RazorpayOrderResponse {
  id: string;
  amount: number;
  currency: string;
  receipt?: string;
  status: string;
}

export interface RazorpayPaymentResponse {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: string;
}

export interface RazorpayRefundResponse {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
  status: 'pending' | 'processed' | 'failed';
}

export function razorpayModeFor(keyId: string): RazorpayMode | null {
  if (keyId.startsWith('rzp_test_')) return 'test';
  if (keyId.startsWith('rzp_live_')) return 'live';
  return null;
}

/**
 * Resolves Razorpay credentials from environment variables.
 * In development/test when keys are absent and PAYMENT_TEST_MODE=true,
 * returns a safe deterministic test configuration; fails closed in production.
 */
export function isOnlinePaymentConfigured(): boolean {
  try {
    getRazorpayConfig();
    return true;
  } catch {
    return false;
  }
}

export function getRazorpayConfig(): RazorpayConfig {
  const keyId = env.RAZORPAY_KEY_ID;
  const keySecret = env.RAZORPAY_KEY_SECRET;

  if (keyId && keySecret) {
    const mode = razorpayModeFor(keyId);
    if (!mode) {
      throw new AppError(
        'RAZORPAY_KEY_ID must start with rzp_test_ or rzp_live_',
        500,
        'INVALID_PAYMENT_CONFIG',
      );
    }
    return { keyId, keySecret, mode, isSimulatedTest: false };
  }

  if (!env.IS_PRODUCTION && env.PAYMENT_TEST_MODE) {
    return {
      keyId: 'rzp_test_storva_sandbox',
      keySecret: SIMULATED_TEST_SECRET,
      mode: 'test',
      isSimulatedTest: true,
    };
  }

  throw new AppError(
    'Online payments are not configured on this server',
    503,
    'PAYMENTS_NOT_CONFIGURED',
  );
}

export function hmacSha256Hex(secret: string, message: string | Buffer): string {
  return crypto.createHmac('sha256', secret).update(message).digest('hex');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export function verifyRazorpayOrderSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  signature: string,
  secret: string,
): boolean {
  if (!razorpayOrderId || !razorpayPaymentId || !signature || !secret) return false;
  const expected = hmacSha256Hex(secret, `${razorpayOrderId}|${razorpayPaymentId}`);
  return timingSafeEqualStr(expected, signature);
}

export async function createRazorpayGatewayOrder(opts: {
  amountPaise: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
}): Promise<{ order: RazorpayOrderResponse; config: RazorpayConfig }> {
  const config = getRazorpayConfig();

  if (config.isSimulatedTest) {
    return {
      config,
      order: {
        id: `order_test_${crypto.randomBytes(8).toString('hex')}`,
        amount: opts.amountPaise,
        currency: opts.currency,
        receipt: opts.receipt,
        status: 'created',
      },
    };
  }

  const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');
  const res = await fetch(`${RAZORPAY_API_BASE}/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: opts.amountPaise,
      currency: opts.currency,
      receipt: opts.receipt,
      payment_capture: 1,
      notes: opts.notes ?? {},
    }),
    signal: AbortSignal.timeout(10000),
  });

  const json = (await res.json().catch(() => ({}))) as {
    error?: { description?: string };
  } & RazorpayOrderResponse;

  if (!res.ok) {
    throw new AppError(
      json.error?.description ?? `Razorpay order creation failed (${res.status})`,
      502,
      'PAYMENT_GATEWAY_ERROR',
    );
  }

  return { config, order: json };
}

export async function fetchRazorpayGatewayPayment(
  paymentId: string,
): Promise<RazorpayPaymentResponse> {
  const config = getRazorpayConfig();
  const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');

  const res = await fetch(
    `${RAZORPAY_API_BASE}/payments/${encodeURIComponent(paymentId)}`,
    {
      method: 'GET',
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(10000),
    },
  );

  const json = (await res.json().catch(() => ({}))) as {
    error?: { description?: string };
  } & RazorpayPaymentResponse;

  if (!res.ok) {
    throw new AppError(
      json.error?.description ?? `Razorpay payment verification failed (${res.status})`,
      502,
      'PAYMENT_GATEWAY_ERROR',
    );
  }

  return json;
}

export async function createRazorpayGatewayRefund(opts: {
  paymentId: string;
  amountPaise: number;
  notes?: Record<string, string>;
}): Promise<{ refund: RazorpayRefundResponse; config: RazorpayConfig }> {
  const config = getRazorpayConfig();

  if (config.isSimulatedTest) {
    return {
      config,
      refund: {
        id: `rfnd_test_${crypto.randomBytes(8).toString('hex')}`,
        payment_id: opts.paymentId,
        amount: opts.amountPaise,
        currency: 'INR',
        status: 'processed',
      },
    };
  }

  const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');
  const res = await fetch(
    `${RAZORPAY_API_BASE}/payments/${encodeURIComponent(opts.paymentId)}/refund`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: opts.amountPaise,
        speed: 'normal',
        notes: opts.notes ?? {},
      }),
      signal: AbortSignal.timeout(10000),
    },
  );

  const json = (await res.json().catch(() => ({}))) as {
    error?: { description?: string };
  } & RazorpayRefundResponse;

  if (!res.ok) {
    throw new AppError(
      json.error?.description ?? `Razorpay refund creation failed (${res.status})`,
      502,
      'PAYMENT_GATEWAY_ERROR',
    );
  }

  return { config, refund: json };
}

export async function fetchRazorpayGatewayRefund(
  refundId: string,
): Promise<RazorpayRefundResponse> {
  const config = getRazorpayConfig();

  if (config.isSimulatedTest) {
    return {
      id: refundId,
      payment_id: 'pay_test',
      amount: 0,
      currency: 'INR',
      status: 'processed',
    };
  }

  const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');
  const res = await fetch(
    `${RAZORPAY_API_BASE}/refunds/${encodeURIComponent(refundId)}`,
    {
      method: 'GET',
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(10000),
    },
  );

  const json = (await res.json().catch(() => ({}))) as {
    error?: { description?: string };
  } & RazorpayRefundResponse;

  if (!res.ok) {
    throw new AppError(
      json.error?.description ?? `Razorpay refund fetch failed (${res.status})`,
      502,
      'PAYMENT_GATEWAY_ERROR',
    );
  }

  return json;
}
