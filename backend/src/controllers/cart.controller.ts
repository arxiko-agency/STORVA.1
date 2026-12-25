import { Request, Response } from 'express';
import {
  addItemToCart,
  clearCart,
  getCart,
  removeCartItem,
  updateCartItemQuantity,
} from '../services/cart.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

function sessionFromReq(req: Request): string {
  return req.header('x-cart-session') ?? '';
}

export const fetchCart = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const slug = String(req.params['slug'] ?? '');
  const cart = await getCart(slug, sessionFromReq(req));
  sendSuccess(res, cart);
});

export const addCartItem = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const slug = String(req.params['slug'] ?? '');
  const { productId, quantity } = req.body as { productId: string; quantity: number };
  const cart = await addItemToCart(slug, sessionFromReq(req), productId, quantity);
  sendSuccess(res, cart, 201);
});

export const patchCartItem = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const slug = String(req.params['slug'] ?? '');
  const productId = String(req.params['productId'] ?? '');
  const { quantity } = req.body as { quantity: number };
  const cart = await updateCartItemQuantity(slug, sessionFromReq(req), productId, quantity);
  sendSuccess(res, cart);
});

export const deleteCartItem = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const slug = String(req.params['slug'] ?? '');
  const productId = String(req.params['productId'] ?? '');
  const cart = await removeCartItem(slug, sessionFromReq(req), productId);
  sendSuccess(res, cart);
});

export const emptyCart = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const slug = String(req.params['slug'] ?? '');
  const cart = await clearCart(slug, sessionFromReq(req));
  sendSuccess(res, cart);
});
