import { Request, Response } from 'express';
import { getCheckoutQuote, placeCustomerOrder } from '../services/checkout.service';
import { sendSuccess } from '../utils/apiResponse';
import { AppError } from '../utils/AppError';
import { normalizeState } from '../utils/indianStates';
import { asyncHandler } from '../utils/asyncHandler';
import { verifyAccessToken } from '../utils/auth';

function sessionFromReq(req: Request): string {
  return req.header('x-cart-session') ?? '';
}

function optionalCustomerId(req: Request): string | null {
  const auth = req.header('authorization');
  if (!auth || !auth.startsWith('Bearer ')) return null;
  try {
    const claims = verifyAccessToken(auth.slice(7).trim());
    return claims.sub;
  } catch {
    return null;
  }
}

export const quoteCheckout = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const slug = String(req.params['slug'] ?? '');
  const couponCode =
    typeof req.body?.couponCode === 'string' ? req.body.couponCode : undefined;
  const rawState =
    typeof req.body?.shippingState === 'string' ? req.body.shippingState.trim() : '';
  const shippingState = rawState ? normalizeState(rawState) : undefined;
  if (shippingState === null) {
    throw new AppError('Select a valid Indian state or union territory', 400, 'INVALID_STATE');
  }
  const shippingMethodId =
    typeof req.body?.shippingMethodId === 'string' ? req.body.shippingMethodId : undefined;
  const quote = await getCheckoutQuote(slug, sessionFromReq(req), couponCode, {
    shippingState,
    shippingMethodId,
  });
  sendSuccess(res, quote);
});

export const submitOrder = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const slug = String(req.params['slug'] ?? '');
  const idempotencyKey = req.header('x-idempotency-key')?.trim() || undefined;
  const order = await placeCustomerOrder(
    slug,
    sessionFromReq(req),
    { ...req.body, idempotencyKey },
    optionalCustomerId(req),
  );
  sendSuccess(res, order, 201);
});
