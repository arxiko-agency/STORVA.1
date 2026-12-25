import { QueryFilter, Types } from 'mongoose';
import { IOrder, OrderModel, ProductModel, ReviewModel, ReviewStatus } from '../models';
import { AppError } from '../utils/AppError';
import { resolveActiveStoreForShop, validateSessionKey } from './cart.service';

/** Orders that belong to this shopper: signed-in customer, or the same browser session. */
function shopperFilter(sessionKey?: string, customerId?: string | null): QueryFilter<IOrder>[] {
  const or: QueryFilter<IOrder>[] = [];
  if (customerId && Types.ObjectId.isValid(customerId)) {
    or.push({ customerId: new Types.ObjectId(customerId) });
  }
  if (sessionKey && sessionKey.trim().length >= 8) {
    or.push({ sessionKey: validateSessionKey(sessionKey) });
  }
  if (or.length === 0) {
    throw new AppError('Customer session is required', 400, 'CUSTOMER_SESSION_REQUIRED');
  }
  return or;
}

/** Plain text only: no markup and no links. The UI also escapes it on display. */
export function cleanReviewText(raw: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are exactly what this strips
  const text = raw.replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E]/g, ' ').trim();
  if (text.length < 3 || text.length > 1000) {
    throw new AppError('Review must be 3 to 1000 characters', 400, 'INVALID_REVIEW');
  }
  if (/[<>]/.test(text) || /(https?:\/\/|www\.)/i.test(text) || /(.)\1{14,}/.test(text)) {
    throw new AppError('Links, HTML and repeated characters are not allowed', 400, 'INVALID_REVIEW');
  }
  return text;
}

let indexes: Promise<unknown> | null = null;
/** Production has autoIndex off, and "one review per order" depends on the unique index. */
function ensureIndexes(): Promise<unknown> {
  indexes ??= ReviewModel.createIndexes().catch((err: unknown) => {
    indexes = null;
    throw err;
  });
  return indexes;
}

export async function submitReview(
  slug: string,
  orderId: string,
  sessionKey: string | undefined,
  customerId: string | null,
  input: { productId: string; rating: number; text: string },
) {
  const store = await resolveActiveStoreForShop(slug);
  const tenantId = new Types.ObjectId(String(store._id));
  if (!Types.ObjectId.isValid(orderId) || !Types.ObjectId.isValid(input.productId)) {
    throw new AppError('Invalid identifier', 400, 'VALIDATION_ERROR');
  }
  const text = cleanReviewText(input.text);

  const order = await OrderModel.findOne({
    _id: orderId,
    tenantId,
    $or: shopperFilter(sessionKey, customerId),
  }).exec();
  if (!order) throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  if (order.orderStatus !== 'delivered') {
    throw new AppError('You can review after the order is delivered', 403, 'NOT_DELIVERED');
  }
  if (!order.items.some((i) => String(i.productId) === input.productId)) {
    throw new AppError('This product is not in that order', 403, 'NOT_PURCHASED');
  }

  await ensureIndexes();
  const authorName =
    order.customer.fullName.trim().split(/\s+/)[0]!.replace(/[<>]/g, '').slice(0, 60) || 'Customer';
  try {
    const review = await ReviewModel.create({
      tenantId,
      orderId: order._id,
      productId: new Types.ObjectId(input.productId),
      rating: input.rating,
      text,
      authorName,
      status: 'pending',
    });
    return { id: String(review._id), status: review.status };
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new AppError('You already reviewed this product for this order', 409, 'REVIEW_EXISTS');
    }
    throw err;
  }
}

export async function listShopperReviews(
  slug: string,
  sessionKey: string | undefined,
  customerId: string | null,
) {
  const store = await resolveActiveStoreForShop(slug);
  const tenantId = new Types.ObjectId(String(store._id));
  const orders = await OrderModel.find({ tenantId, $or: shopperFilter(sessionKey, customerId) })
    .select('_id')
    .sort({ createdAt: -1 })
    .limit(50)
    .exec();
  const reviews = await ReviewModel.find({
    tenantId,
    orderId: { $in: orders.map((o) => o._id) },
  }).exec();
  return reviews.map((r) => ({
    orderId: String(r.orderId),
    productId: String(r.productId),
    status: r.status,
  }));
}

/** Average and count of approved reviews, keyed by product id. */
export async function ratingSummaries(
  tenantId: Types.ObjectId,
  productIds: Types.ObjectId[],
): Promise<Record<string, { average: number; count: number }>> {
  if (productIds.length === 0) return {};
  const rows = await ReviewModel.aggregate<{ _id: Types.ObjectId; average: number; count: number }>([
    { $match: { tenantId, productId: { $in: productIds }, status: 'approved' } },
    { $group: { _id: '$productId', average: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  return Object.fromEntries(
    rows.map((r) => [String(r._id), { average: Math.round(r.average * 10) / 10, count: r.count }]),
  );
}

export async function approvedProductReviews(tenantId: Types.ObjectId, productId: Types.ObjectId) {
  const [summaries, reviews] = await Promise.all([
    ratingSummaries(tenantId, [productId]),
    ReviewModel.find({ tenantId, productId, status: 'approved' })
      .sort({ createdAt: -1 })
      .limit(20)
      .exec(),
  ]);
  const summary = summaries[String(productId)] ?? { average: 0, count: 0 };
  return {
    ...summary,
    items: reviews.map((r) => ({
      id: String(r._id),
      rating: r.rating,
      text: r.text,
      authorName: r.authorName,
      createdAt: r.createdAt,
    })),
  };
}

export async function listStoreReviews(storeId: string, status: ReviewStatus) {
  const tenantId = new Types.ObjectId(storeId);
  const reviews = await ReviewModel.find({ tenantId, status })
    .sort({ createdAt: -1 })
    .limit(100)
    .exec();
  const products = await ProductModel.find({
    tenantId,
    _id: { $in: reviews.map((r) => r.productId) },
  })
    .select('name')
    .exec();
  const names = new Map(products.map((p) => [String(p._id), p.name]));
  return reviews.map((r) => ({
    id: String(r._id),
    productName: names.get(String(r.productId)) ?? 'Deleted product',
    rating: r.rating,
    text: r.text,
    authorName: r.authorName,
    status: r.status,
    createdAt: r.createdAt,
  }));
}

export async function moderateReview(
  storeId: string,
  reviewId: string,
  status: 'approved' | 'rejected',
) {
  if (!Types.ObjectId.isValid(reviewId)) {
    throw new AppError('Invalid review identifier', 400, 'VALIDATION_ERROR');
  }
  const review = await ReviewModel.findOneAndUpdate(
    { _id: reviewId, tenantId: new Types.ObjectId(storeId) },
    { $set: { status } },
    { returnDocument: 'after' },
  ).exec();
  if (!review) throw new AppError('Review not found', 404, 'REVIEW_NOT_FOUND');
  return { id: String(review._id), status: review.status };
}
