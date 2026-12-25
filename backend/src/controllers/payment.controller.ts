import { Request, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { PaymentStatus } from '../models';
import {
  createPaymentSession,
  processRazorpayWebhook,
  recordPaymentAttemptFailure,
  refundOrder,
  updateOrderPaymentStatus,
  verifyRazorpayOrderPayment,
} from '../services/payment.service';
import { sendSuccess } from '../utils/apiResponse';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { verifyAccessToken } from '../utils/auth';

function sessionFromReq(req: Request): string {
  return req.header('x-cart-session') ?? '';
}

function optionalCustomerId(req: Request): string | null {
  const auth = req.header('authorization');
  if (!auth || !auth.startsWith('Bearer ')) return null;
  try {
    return verifyAccessToken(auth.slice(7).trim()).sub;
  } catch {
    return null;
  }
}

export const createGatewayOrder = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params['slug'] ?? '');
    const orderId = String(req.params['orderId'] ?? '');
    const session = await createPaymentSession(
      slug,
      orderId,
      sessionFromReq(req),
      optionalCustomerId(req),
    );
    sendSuccess(res, session, 201);
  },
);

export const verifyGatewayPayment = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params['slug'] ?? '');
    const orderId = String(req.params['orderId'] ?? '');
    const order = await verifyRazorpayOrderPayment(
      slug,
      orderId,
      sessionFromReq(req),
      req.body,
      optionalCustomerId(req),
    );
    sendSuccess(res, order);
  },
);

export const failGatewayPayment = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params['slug'] ?? '');
    const orderId = String(req.params['orderId'] ?? '');
    const order = await recordPaymentAttemptFailure(
      slug,
      orderId,
      sessionFromReq(req),
      req.body ?? {},
      optionalCustomerId(req),
    );
    sendSuccess(res, order);
  },
);

export const patchOrderPaymentStatus = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const orderId = String(req.params['orderId'] ?? '');
    const { paymentStatus, note } = req.body as {
      paymentStatus: PaymentStatus;
      note?: string;
    };
    const updated = await updateOrderPaymentStatus(
      orderId,
      paymentStatus,
      { userId: req.user!.userId, role: req.user!.role },
      note,
    );
    sendSuccess(res, updated);
  },
);

export const postOrderRefund = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const orderId = String(req.params['orderId'] ?? '');
    const { amount, reason } = (req.body ?? {}) as { amount?: number; reason?: string };
    const updated = await refundOrder(
      orderId,
      { amount, reason },
      { userId: req.user!.userId, role: req.user!.role },
    );
    sendSuccess(res, updated);
  },
);

export const razorpayWebhook = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    if (!Buffer.isBuffer(req.body)) {
      throw new AppError('Raw request body is required for webhook verification', 400, 'INVALID_BODY');
    }
    const signature = req.header('x-razorpay-signature');
    const eventId = req.header('x-razorpay-event-id');
    const result = await processRazorpayWebhook(req.body, signature, eventId);
    sendSuccess(res, result);
  },
);
