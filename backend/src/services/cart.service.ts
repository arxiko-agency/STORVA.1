import { Types } from 'mongoose';
import { CartModel, ICart, IProduct, ITenant, ProductModel, TenantModel } from '../models';
import { AppError } from '../utils/AppError';

export interface HydratedCartItem {
  productId: string;
  sku: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  unitPrice: number;
  regularPrice: number;
  quantity: number;
  lineTotal: number;
  stockQuantity: number;
  trackInventory: boolean;
  isAvailable: boolean;
  stockWarning: string | null;
}

export interface HydratedCart {
  storeSlug: string;
  currency: string;
  items: HydratedCartItem[];
  itemCount: number;
  subtotal: number;
  hasStockIssues: boolean;
}

export function validateSessionKey(rawKey?: string): string {
  const key = rawKey?.trim() ?? '';
  if (key.length < 8 || key.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(key)) {
    throw new AppError(
      'Valid x-cart-session header is required (8-128 alphanumeric/hyphen/underscore chars)',
      400,
      'INVALID_CART_SESSION',
    );
  }
  return key;
}

export async function resolveActiveStoreForShop(slug: string): Promise<ITenant> {
  const normalized = slug.trim().toLowerCase();
  const store = await TenantModel.findOne({ slug: normalized, status: 'active' }).exec();
  if (!store) {
    throw new AppError('Storefront not found or unavailable', 404, 'STOREFRONT_NOT_FOUND');
  }
  return store;
}

function effectivePrice(product: IProduct): number {
  if (product.salePrice !== null && product.salePrice !== undefined) {
    return product.salePrice;
  }
  return product.price;
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export async function hydrateCart(
  store: ITenant,
  cart: ICart | null,
): Promise<HydratedCart> {
  const currency = store.settings?.currency ?? 'INR';
  if (!cart || cart.items.length === 0) {
    return {
      storeSlug: store.slug,
      currency,
      items: [],
      itemCount: 0,
      subtotal: 0,
      hasStockIssues: false,
    };
  }

  const tenantObjectId = new Types.ObjectId(String(store._id));
  const productIds = cart.items.map((i) => i.productId);
  const products = await ProductModel.find({
    _id: { $in: productIds },
    tenantId: tenantObjectId,
    deletedAt: null,
  }).exec();

  const productMap = new Map(products.map((p) => [String(p._id), p]));
  const items: HydratedCartItem[] = [];
  let subtotal = 0;
  let itemCount = 0;
  let hasStockIssues = false;

  for (const entry of cart.items) {
    const prod = productMap.get(String(entry.productId));
    if (!prod || !prod.isActive || prod.status !== 'active') {
      hasStockIssues = true;
      continue;
    }

    const unitPrice = effectivePrice(prod);
    const lineTotal = roundCurrency(unitPrice * entry.quantity);
    let stockWarning: string | null = null;

    if (!prod.isAvailable || (prod.trackInventory && prod.stockQuantity <= 0)) {
      stockWarning = 'Out of stock';
      hasStockIssues = true;
    } else if (prod.trackInventory && entry.quantity > prod.stockQuantity) {
      stockWarning = `Only ${prod.stockQuantity} left in stock`;
      hasStockIssues = true;
    }

    subtotal = roundCurrency(subtotal + lineTotal);
    itemCount += entry.quantity;

    items.push({
      productId: String(prod._id),
      sku: prod.sku,
      name: prod.name,
      slug: prod.slug,
      imageUrl: prod.images[0]?.url ?? null,
      unitPrice,
      regularPrice: prod.price,
      quantity: entry.quantity,
      lineTotal,
      stockQuantity: prod.stockQuantity,
      trackInventory: prod.trackInventory,
      isAvailable: prod.isAvailable,
      stockWarning,
    });
  }

  return {
    storeSlug: store.slug,
    currency,
    items,
    itemCount,
    subtotal,
    hasStockIssues,
  };
}

export async function getCart(slug: string, sessionKey: string): Promise<HydratedCart> {
  const store = await resolveActiveStoreForShop(slug);
  const validKey = validateSessionKey(sessionKey);
  const cart = await CartModel.findOne({
    tenantId: new Types.ObjectId(String(store._id)),
    sessionKey: validKey,
  }).exec();
  return hydrateCart(store, cart);
}

export async function addItemToCart(
  slug: string,
  sessionKey: string,
  productId: string,
  quantity: number,
): Promise<HydratedCart> {
  const store = await resolveActiveStoreForShop(slug);
  const validKey = validateSessionKey(sessionKey);

  if (!Types.ObjectId.isValid(productId)) {
    throw new AppError('Invalid product identifier', 400, 'INVALID_PRODUCT_ID');
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
    throw new AppError('Quantity must be between 1 and 99', 400, 'INVALID_QUANTITY');
  }

  const tenantObjectId = new Types.ObjectId(String(store._id));
  const product = await ProductModel.findOne({
    _id: productId,
    tenantId: tenantObjectId,
    deletedAt: null,
    isActive: true,
    status: 'active',
  }).exec();

  if (!product) {
    throw new AppError('Product not found in this store', 404, 'PRODUCT_NOT_FOUND');
  }
  if (!product.isAvailable || (product.trackInventory && product.stockQuantity <= 0)) {
    throw new AppError('This product is currently out of stock', 409, 'OUT_OF_STOCK');
  }

  let cart = await CartModel.findOne({ tenantId: tenantObjectId, sessionKey: validKey }).exec();
  if (!cart) {
    cart = new CartModel({
      tenantId: tenantObjectId,
      sessionKey: validKey,
      items: [],
    });
  }

  const existingItem = cart.items.find((i) => String(i.productId) === productId);
  const nextQuantity = (existingItem?.quantity ?? 0) + quantity;

  if (product.trackInventory && nextQuantity > product.stockQuantity) {
    throw new AppError(
      `Only ${product.stockQuantity} unit(s) available in stock`,
      409,
      'INSUFFICIENT_STOCK',
    );
  }

  if (existingItem) {
    existingItem.quantity = nextQuantity;
  } else {
    cart.items.push({ productId: new Types.ObjectId(productId), quantity: nextQuantity });
  }

  cart.expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await cart.save();
  return hydrateCart(store, cart);
}

export async function updateCartItemQuantity(
  slug: string,
  sessionKey: string,
  productId: string,
  quantity: number,
): Promise<HydratedCart> {
  const store = await resolveActiveStoreForShop(slug);
  const validKey = validateSessionKey(sessionKey);

  if (!Types.ObjectId.isValid(productId)) {
    throw new AppError('Invalid product identifier', 400, 'INVALID_PRODUCT_ID');
  }
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99) {
    throw new AppError('Quantity must be between 0 and 99', 400, 'INVALID_QUANTITY');
  }

  const tenantObjectId = new Types.ObjectId(String(store._id));
  const cart = await CartModel.findOne({ tenantId: tenantObjectId, sessionKey: validKey }).exec();
  if (!cart) {
    throw new AppError('Cart not found', 404, 'CART_NOT_FOUND');
  }

  if (quantity === 0) {
    cart.items = cart.items.filter((i) => String(i.productId) !== productId);
    await cart.save();
    return hydrateCart(store, cart);
  }

  const product = await ProductModel.findOne({
    _id: productId,
    tenantId: tenantObjectId,
    deletedAt: null,
    isActive: true,
    status: 'active',
  }).exec();

  if (!product) {
    throw new AppError('Product not found in this store', 404, 'PRODUCT_NOT_FOUND');
  }
  if (!product.isAvailable || (product.trackInventory && product.stockQuantity <= 0)) {
    throw new AppError('This product is currently out of stock', 409, 'OUT_OF_STOCK');
  }
  if (product.trackInventory && quantity > product.stockQuantity) {
    throw new AppError(
      `Only ${product.stockQuantity} unit(s) available in stock`,
      409,
      'INSUFFICIENT_STOCK',
    );
  }

  const target = cart.items.find((i) => String(i.productId) === productId);
  if (!target) {
    cart.items.push({ productId: new Types.ObjectId(productId), quantity });
  } else {
    target.quantity = quantity;
  }

  await cart.save();
  return hydrateCart(store, cart);
}

export async function removeCartItem(
  slug: string,
  sessionKey: string,
  productId: string,
): Promise<HydratedCart> {
  return updateCartItemQuantity(slug, sessionKey, productId, 0);
}

export async function clearCart(slug: string, sessionKey: string): Promise<HydratedCart> {
  const store = await resolveActiveStoreForShop(slug);
  const validKey = validateSessionKey(sessionKey);
  const tenantObjectId = new Types.ObjectId(String(store._id));

  await CartModel.deleteOne({ tenantId: tenantObjectId, sessionKey: validKey }).exec();
  return hydrateCart(store, null);
}
