import { Request, Response } from 'express';
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from '../services/category.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const getCategories = asyncHandler(async (_req: Request, res: Response): Promise<void> => {
  const categories = await listCategories();
  sendSuccess(res, categories);
});

export const addCategory = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const category = await createCategory(req.body);
  sendSuccess(res, category, 201);
});

export const editCategory = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const categoryId = String(req.params['categoryId'] ?? '');
  const updated = await updateCategory(categoryId, req.body);
  sendSuccess(res, updated);
});

export const removeCategory = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const categoryId = String(req.params['categoryId'] ?? '');
  const result = await deleteCategory(categoryId);
  sendSuccess(res, result);
});
