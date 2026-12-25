import { Request, Response } from 'express';
import {
  getOrCreateStoreTheme,
  publishStoreTheme,
  updateStoreTheme,
} from '../services/theme.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { THEME_PRESETS } from '../utils/themePresets';

export function getPresets(_req: Request, res: Response): void {
  sendSuccess(res, THEME_PRESETS);
}

export const getCurrentTheme = asyncHandler(async (_req: Request, res: Response): Promise<void> => {
  const theme = await getOrCreateStoreTheme();
  sendSuccess(res, theme);
});

export const saveCurrentTheme = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const updated = await updateStoreTheme(req.body);
  sendSuccess(res, updated);
});

export const publishCurrentTheme = asyncHandler(
  async (_req: Request, res: Response): Promise<void> => {
    const published = await publishStoreTheme();
    sendSuccess(res, published);
  },
);
