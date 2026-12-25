import { Request, Response } from 'express';
import { setCartReminderConsent, unsubscribeCartReminders } from '../services/cartReminder.service';
import { listShopperReviews, submitReview } from '../services/review.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { verifyAccessToken } from '../utils/auth';

function optionalCustomerId(req: Request): string | null {
  const auth = req.header('authorization');
  if (!auth || !auth.startsWith('Bearer ')) return null;
  try {
    return verifyAccessToken(auth.slice(7).trim()).sub;
  } catch {
    return null;
  }
}

export const putReminderConsent = asyncHandler(async (req: Request, res: Response) => {
  const result = await setCartReminderConsent(
    String(req.params['slug']),
    req.header('x-cart-session') ?? '',
    req.body,
  );
  sendSuccess(res, result);
});

export const unsubscribeReminder = asyncHandler(async (req: Request, res: Response) => {
  const ok = await unsubscribeCartReminders(String(req.params['token']));
  res
    .status(ok ? 200 : 404)
    .type('html')
    .send(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Cart reminders</title><p>${
        ok
          ? 'You are unsubscribed. This store will not send you cart reminders again.'
          : 'This unsubscribe link is not valid.'
      }</p>`,
    );
});

export const postReview = asyncHandler(async (req: Request, res: Response) => {
  const result = await submitReview(
    String(req.params['slug']),
    String(req.params['orderId']),
    req.header('x-cart-session'),
    optionalCustomerId(req),
    req.body,
  );
  sendSuccess(res, result, 201);
});

export const getMyReviews = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(
    res,
    await listShopperReviews(
      String(req.params['slug']),
      req.header('x-cart-session'),
      optionalCustomerId(req),
    ),
  );
});
