import { Request, Response } from 'express';
import {
  adminSetStoreStatus,
  adminUpdateOwnerSubscription,
  getPlatformAdminOverview,
} from '../services/admin.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const getAdminOverview = asyncHandler(
  async (_req: Request, res: Response): Promise<void> => {
    const overview = await getPlatformAdminOverview();
    sendSuccess(res, overview);
  },
);

export const patchAdminStoreStatus = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const storeId = String(req.params['storeId'] ?? '');
    const updated = await adminSetStoreStatus(storeId, req.body.status);
    sendSuccess(res, updated);
  },
);

export const patchAdminSubscription = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const ownerId = String(req.params['ownerId'] ?? '');
    const updated = await adminUpdateOwnerSubscription(ownerId, req.body);
    sendSuccess(res, updated);
  },
);
