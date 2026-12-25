import { Request, Response } from 'express';
import {
  extractSlugFromHost,
  getPublicProductDetail,
  getPublicStorefront,
  PublicStorefrontQuery,
} from '../services/storefront.service';
import { sendSuccess } from '../utils/apiResponse';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';

function readStorefrontQuery(req: Request): PublicStorefrontQuery {
  const { categoryId, search, page, limit } = req.query;
  return {
    categoryId: typeof categoryId === 'string' ? categoryId : undefined,
    search: typeof search === 'string' ? search : undefined,
    page: page === undefined ? 1 : Number(page),
    limit: limit === undefined ? 12 : Number(limit),
  };
}

export const getStorefrontBySlug = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params['slug'] ?? '');
    const data = await getPublicStorefront(slug, readStorefrontQuery(req));
    sendSuccess(res, data);
  },
);

export const getStorefrontByHost = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const slug = extractSlugFromHost(req.header('host'));
    if (!slug) {
      throw new AppError('Storefront domain not resolved', 404, 'STOREFRONT_NOT_FOUND');
    }
    const data = await getPublicStorefront(slug, readStorefrontQuery(req));
    sendSuccess(res, data);
  },
);

export const getStorefrontProduct = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params['slug'] ?? '');
    const productSlug = String(req.params['productSlug'] ?? '');
    const data = await getPublicProductDetail(slug, productSlug);
    sendSuccess(res, data);
  },
);
