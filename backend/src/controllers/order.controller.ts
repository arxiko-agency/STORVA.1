import { Request, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { OrderStatus, PaymentStatus } from '../models';
import { getCustomerOrderInvoice, getStoreOrderInvoice } from '../services/invoice.service';
import {
  cancelCustomerStorefrontOrder,
  getStoreOrderById,
  listCustomerStorefrontOrders,
  listStoreOrders,
  updateStoreOrderStatus,
} from '../services/order.service';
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

export const getOrders = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const status = typeof req.query['status'] === 'string'
      ? (req.query['status'] as OrderStatus)
      : undefined;
    const paymentStatus = typeof req.query['paymentStatus'] === 'string'
      ? (req.query['paymentStatus'] as PaymentStatus)
      : undefined;
    const search = typeof req.query['search'] === 'string' ? req.query['search'] : undefined;
    const page = typeof req.query['page'] === 'string' ? Number(req.query['page']) : 1;
    const limit = typeof req.query['limit'] === 'string' ? Number(req.query['limit']) : 20;

    const result = await listStoreOrders({ status, paymentStatus, search, page, limit });
    sendSuccess(res, result);
  },
);

export const getOrder = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const orderId = String(req.params['orderId'] ?? '');
    const order = await getStoreOrderById(orderId);
    sendSuccess(res, order);
  },
);

export const patchOrderStatus = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const orderId = String(req.params['orderId'] ?? '');
    const { status, note, courier, trackingNumber, trackingUrl } = req.body as {
      status: OrderStatus;
      note?: string;
      courier?: string;
      trackingNumber?: string;
      trackingUrl?: string;
    };

    const updated = await updateStoreOrderStatus(
      orderId,
      status,
      { userId: req.user!.userId, role: req.user!.role },
      { note, courier, trackingNumber, trackingUrl },
    );
    sendSuccess(res, updated);
  },
);

export const getCustomerOrders = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params['slug'] ?? '');
    const sessionKey = req.header('x-cart-session');
    const orders = await listCustomerStorefrontOrders(slug, sessionKey, optionalCustomerId(req));
    sendSuccess(res, orders);
  },
);

export const cancelCustomerOrder = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params['slug'] ?? '');
    const orderId = String(req.params['orderId'] ?? '');
    const sessionKey = req.header('x-cart-session');
    const { reason } = (req.body ?? {}) as { reason?: string };

    const cancelled = await cancelCustomerStorefrontOrder(
      slug,
      orderId,
      sessionKey,
      optionalCustomerId(req),
      reason,
    );
    sendSuccess(res, cancelled);
  },
);

export const getStoreInvoice = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const orderId = String(req.params['orderId'] ?? '');
    const invoice = await getStoreOrderInvoice(orderId);
    sendSuccess(res, invoice);
  },
);

export const getCustomerInvoice = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params['slug'] ?? '');
    const orderId = String(req.params['orderId'] ?? '');
    const sessionKey = req.header('x-cart-session') ?? '';
    const invoice = await getCustomerOrderInvoice(
      slug,
      orderId,
      sessionKey,
      optionalCustomerId(req),
    );
    sendSuccess(res, invoice);
  },
);
