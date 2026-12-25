import { Request, Response } from 'express';
import { ProductStatus } from '../models';
import {
  createProduct,
  getInventorySummary,
  getProductById,
  listProducts,
  safeDeleteProduct,
  StockStatusFilter,
  updateProduct,
  updateProductInventory,
  updateProductStatus,
} from '../services/product.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const getProducts = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const categoryId = typeof req.query['categoryId'] === 'string' ? req.query['categoryId'] : undefined;
  const status = typeof req.query['status'] === 'string'
    ? (req.query['status'] as ProductStatus)
    : undefined;
  const stockStatus = typeof req.query['stockStatus'] === 'string'
    ? (req.query['stockStatus'] as StockStatusFilter)
    : undefined;
  const isActive =
    req.query['isActive'] === 'true'
      ? true
      : req.query['isActive'] === 'false'
        ? false
        : undefined;
  const search = typeof req.query['search'] === 'string' ? req.query['search'] : undefined;
  const page = typeof req.query['page'] === 'string' ? Number(req.query['page']) : 1;
  const limit = typeof req.query['limit'] === 'string' ? Number(req.query['limit']) : 20;

  const result = await listProducts({
    categoryId,
    status,
    stockStatus,
    isActive,
    search,
    page,
    limit,
  });
  sendSuccess(res, result);
});

export const getInventoryAlerts = asyncHandler(
  async (_req: Request, res: Response): Promise<void> => {
    const summary = await getInventorySummary();
    sendSuccess(res, summary);
  },
);

export const getProduct = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const productId = String(req.params['productId'] ?? '');
  const product = await getProductById(productId);
  sendSuccess(res, product);
});

export const addProduct = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const product = await createProduct(req.body);
  sendSuccess(res, product, 201);
});

export const editProduct = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const productId = String(req.params['productId'] ?? '');
  const updated = await updateProduct(productId, req.body);
  sendSuccess(res, updated);
});

export const changeProductStatus = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const productId = String(req.params['productId'] ?? '');
    const updated = await updateProductStatus(productId, req.body);
    sendSuccess(res, updated);
  },
);

export const changeProductInventory = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const productId = String(req.params['productId'] ?? '');
    const updated = await updateProductInventory(productId, req.body);
    sendSuccess(res, updated);
  },
);

export const removeProduct = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const productId = String(req.params['productId'] ?? '');
  const result = await safeDeleteProduct(productId);
  sendSuccess(res, result);
});
