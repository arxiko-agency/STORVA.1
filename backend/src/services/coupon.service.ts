import { Types } from 'mongoose';
import { CouponDiscountType, CouponModel, ICoupon } from '../models';
import { AppError } from '../utils/AppError';
import { requireTenantContext } from '../utils/tenantContext';

export interface CreateCouponInput {
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number | null;
  usageLimit?: number | null;
  isActive?: boolean;
  expiresAt?: string | Date | null;
  description?: string;
}

export type UpdateCouponInput = Partial<CreateCouponInput>;

export function normalizeCouponCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
}

export function computeStoreCouponDiscount(params: {
  subtotal: number;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountAmount?: number | null;
}): number {
  const subtotal = Math.max(0, Math.round(params.subtotal * 100) / 100);
  if (subtotal <= 0) return 0;

  let discount: number;
  if (params.discountType === 'percent') {
    const pct = Math.max(0, Math.min(100, Number(params.discountValue) || 0));
    discount = Math.round(((subtotal * pct) / 100) * 100) / 100;
    if (
      typeof params.maxDiscountAmount === 'number' &&
      params.maxDiscountAmount > 0 &&
      discount > params.maxDiscountAmount
    ) {
      discount = Math.round(params.maxDiscountAmount * 100) / 100;
    }
  } else {
    discount = Math.round(Math.max(0, Number(params.discountValue) || 0) * 100) / 100;
  }

  return Math.min(subtotal, discount);
}

function validateCouponValues(input: {
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number | null;
  usageLimit?: number | null;
}): void {
  if (input.discountType === 'percent' && (input.discountValue <= 0 || input.discountValue > 100)) {
    throw new AppError(
      'Percentage discount must be between 1 and 100',
      400,
      'INVALID_COUPON_VALUE',
    );
  }
  if (input.discountType === 'fixed' && input.discountValue <= 0) {
    throw new AppError(
      'Fixed discount amount must be greater than zero',
      400,
      'INVALID_COUPON_VALUE',
    );
  }
  if (typeof input.minOrderAmount === 'number' && input.minOrderAmount < 0) {
    throw new AppError('Minimum order amount cannot be negative', 400, 'INVALID_MIN_ORDER');
  }
  if (
    typeof input.maxDiscountAmount === 'number' &&
    input.maxDiscountAmount <= 0
  ) {
    throw new AppError(
      'Max discount cap must be greater than zero',
      400,
      'INVALID_MAX_DISCOUNT',
    );
  }
  if (typeof input.usageLimit === 'number' && input.usageLimit < 1) {
    throw new AppError('Usage limit must be at least 1', 400, 'INVALID_USAGE_LIMIT');
  }
}

export async function listStoreCoupons(): Promise<ICoupon[]> {
  const { tenantId } = requireTenantContext();
  return CouponModel.find({ tenantId: new Types.ObjectId(tenantId) })
    .sort({ createdAt: -1 })
    .exec();
}

export async function createStoreCoupon(
  input: CreateCouponInput,
  actorId: string,
): Promise<ICoupon> {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);
  const code = normalizeCouponCode(input.code);

  if (code.length < 2) {
    throw new AppError(
      'Coupon code must contain at least 2 alphanumeric characters',
      400,
      'INVALID_COUPON_CODE',
    );
  }

  validateCouponValues(input);

  const existing = await CouponModel.findOne({ tenantId: tenantObjectId, code }).lean();
  if (existing) {
    throw new AppError(
      `Coupon code "${code}" already exists in this store`,
      409,
      'DUPLICATE_COUPON_CODE',
    );
  }

  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  if (expiresAt && Number.isNaN(expiresAt.getTime())) {
    throw new AppError('Invalid expiry date', 400, 'INVALID_EXPIRY_DATE');
  }

  return CouponModel.create({
    tenantId: tenantObjectId,
    code,
    discountType: input.discountType,
    discountValue: input.discountValue,
    minOrderAmount: input.minOrderAmount ?? 0,
    maxDiscountAmount: input.maxDiscountAmount ?? null,
    usageLimit: input.usageLimit ?? null,
    usedCount: 0,
    isActive: input.isActive !== false,
    expiresAt,
    description: input.description?.trim() ?? '',
    createdBy: Types.ObjectId.isValid(actorId) ? new Types.ObjectId(actorId) : null,
  });
}

export async function updateStoreCoupon(
  couponId: string,
  input: UpdateCouponInput,
): Promise<ICoupon> {
  const { tenantId } = requireTenantContext();
  if (!Types.ObjectId.isValid(couponId)) {
    throw new AppError('Invalid coupon identifier', 400, 'INVALID_COUPON_ID');
  }

  const coupon = await CouponModel.findOne({
    _id: couponId,
    tenantId: new Types.ObjectId(tenantId),
  }).exec();

  if (!coupon) {
    throw new AppError('Coupon not found', 404, 'COUPON_NOT_FOUND');
  }

  if (input.code !== undefined) {
    const nextCode = normalizeCouponCode(input.code);
    if (nextCode.length < 2) {
      throw new AppError('Invalid coupon code', 400, 'INVALID_COUPON_CODE');
    }
    if (nextCode !== coupon.code) {
      const dup = await CouponModel.findOne({
        tenantId: new Types.ObjectId(tenantId),
        code: nextCode,
        _id: { $ne: coupon._id },
      }).lean();
      if (dup) {
        throw new AppError(`Coupon "${nextCode}" already exists`, 409, 'DUPLICATE_COUPON_CODE');
      }
      coupon.code = nextCode;
    }
  }

  const nextType = input.discountType ?? coupon.discountType;
  const nextValue = input.discountValue ?? coupon.discountValue;
  const nextMin = input.minOrderAmount ?? coupon.minOrderAmount;
  const nextMax =
    input.maxDiscountAmount !== undefined ? input.maxDiscountAmount : coupon.maxDiscountAmount;
  const nextLimit = input.usageLimit !== undefined ? input.usageLimit : coupon.usageLimit;

  validateCouponValues({
    discountType: nextType,
    discountValue: nextValue,
    minOrderAmount: nextMin,
    maxDiscountAmount: nextMax,
    usageLimit: nextLimit,
  });

  coupon.discountType = nextType;
  coupon.discountValue = nextValue;
  coupon.minOrderAmount = nextMin;
  coupon.maxDiscountAmount = nextMax ?? null;
  coupon.usageLimit = nextLimit ?? null;
  if (input.isActive !== undefined) coupon.isActive = input.isActive;
  if (input.description !== undefined) coupon.description = input.description.trim();
  if (input.expiresAt !== undefined) {
    if (!input.expiresAt) {
      coupon.expiresAt = null;
    } else {
      const dt = new Date(input.expiresAt);
      if (Number.isNaN(dt.getTime())) {
        throw new AppError('Invalid expiry date', 400, 'INVALID_EXPIRY_DATE');
      }
      coupon.expiresAt = dt;
    }
  }

  await coupon.save();
  return coupon;
}

export async function toggleStoreCouponStatus(
  couponId: string,
  isActive: boolean,
): Promise<ICoupon> {
  return updateStoreCoupon(couponId, { isActive });
}

export async function deleteStoreCoupon(couponId: string): Promise<{ deleted: true }> {
  const { tenantId } = requireTenantContext();
  if (!Types.ObjectId.isValid(couponId)) {
    throw new AppError('Invalid coupon identifier', 400, 'INVALID_COUPON_ID');
  }

  const res = await CouponModel.deleteOne({
    _id: couponId,
    tenantId: new Types.ObjectId(tenantId),
  }).exec();

  if (res.deletedCount === 0) {
    throw new AppError('Coupon not found', 404, 'COUPON_NOT_FOUND');
  }
  return { deleted: true };
}

/**
 * Validates a store-isolated coupon for a customer checkout subtotal.
 */
export async function validateStoreCouponForOrder(
  tenantId: string,
  rawCode: string,
  subtotal: number,
  nowMs = Date.now(),
): Promise<{
  coupon: ICoupon;
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  discountAmount: number;
}> {
  const code = normalizeCouponCode(rawCode);
  if (!code) {
    throw new AppError('Enter a valid coupon code', 400, 'INVALID_COUPON_CODE');
  }

  const coupon = await CouponModel.findOne({
    tenantId: new Types.ObjectId(tenantId),
    code,
  }).exec();

  if (!coupon) {
    throw new AppError('Invalid coupon code for this store', 404, 'COUPON_NOT_FOUND');
  }
  if (!coupon.isActive) {
    throw new AppError('This coupon has been deactivated', 400, 'COUPON_INACTIVE');
  }
  if (coupon.expiresAt && coupon.expiresAt.getTime() <= nowMs) {
    throw new AppError('This coupon has expired', 400, 'COUPON_EXPIRED');
  }
  if (
    typeof coupon.usageLimit === 'number' &&
    coupon.usedCount >= coupon.usageLimit
  ) {
    throw new AppError(
      'This coupon has reached its maximum usage limit',
      400,
      'COUPON_USAGE_LIMIT_REACHED',
    );
  }
  if (subtotal < coupon.minOrderAmount) {
    throw new AppError(
      `Minimum order value of ₹${coupon.minOrderAmount} is required for this coupon`,
      400,
      'COUPON_MIN_ORDER_NOT_MET',
    );
  }

  const discountAmount = computeStoreCouponDiscount({
    subtotal,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    maxDiscountAmount: coupon.maxDiscountAmount,
  });

  return {
    coupon,
    code: coupon.code,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    discountAmount,
  };
}

/**
 * Atomically increments coupon usage count while enforcing usageLimit.
 */
export async function releaseStoreCoupon(tenantId: string, couponId: string): Promise<void> {
  await CouponModel.updateOne(
    { _id: couponId, tenantId: new Types.ObjectId(tenantId), usedCount: { $gt: 0 } },
    { $inc: { usedCount: -1 } },
  ).exec();
}

export async function consumeStoreCoupon(
  tenantId: string,
  couponId: string,
): Promise<void> {
  const updated = await CouponModel.findOneAndUpdate(
    {
      _id: couponId,
      tenantId: new Types.ObjectId(tenantId),
      isActive: true,
      $or: [
        { usageLimit: null },
        { usageLimit: { $exists: false } },
        { $expr: { $lt: ['$usedCount', '$usageLimit'] } },
      ],
    },
    { $inc: { usedCount: 1 } },
    { new: true },
  ).exec();

  if (!updated) {
    throw new AppError(
      'Coupon is no longer available or reached its usage limit',
      409,
      'COUPON_UNAVAILABLE',
    );
  }
}
