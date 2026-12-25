import { Request, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { resolveActiveStoreForShop } from '../services/cart.service';
import {
  createStoreCoupon,
  deleteStoreCoupon,
  listStoreCoupons,
  toggleStoreCouponStatus,
  updateStoreCoupon,
  validateStoreCouponForOrder,
} from '../services/coupon.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const getCoupons = asyncHandler(async (_req: Request, res: Response): Promise<void> => {
  const coupons = await listStoreCoupons();
  sendSuccess(res, coupons);
});

export const postCoupon = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const coupon = await createStoreCoupon(req.body, req.user!.userId);
    sendSuccess(res, coupon, 201);
  },
);

export const patchCoupon = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const couponId = String(req.params['couponId'] ?? '');
  const updated = await updateStoreCoupon(couponId, req.body);
  sendSuccess(res, updated);
});

export const patchCouponStatus = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const couponId = String(req.params['couponId'] ?? '');
    const isActive = Boolean((req.body as { isActive: boolean }).isActive);
    const updated = await toggleStoreCouponStatus(couponId, isActive);
    sendSuccess(res, updated);
  },
);

export const removeCoupon = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const couponId = String(req.params['couponId'] ?? '');
  const result = await deleteStoreCoupon(couponId);
  sendSuccess(res, result);
});

export const validateStorefrontCoupon = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params['slug'] ?? '');
    const { code, subtotal } = req.body as { code: string; subtotal: number };
    const store = await resolveActiveStoreForShop(slug);
    const validated = await validateStoreCouponForOrder(String(store._id), code, subtotal);
    sendSuccess(res, {
      code: validated.code,
      discountType: validated.discountType,
      discountValue: validated.discountValue,
      discountAmount: validated.discountAmount,
    });
  },
);
