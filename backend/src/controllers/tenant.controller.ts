import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { TenantStatus } from '../models';
import {
  checkStoreAvailability,
  createStore,
  getAuthorizedStore,
  listAllStores,
  listOwnerStores,
  serializeStore,
  updateStore,
  updateStoreStatus,
} from '../services/tenant.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const checkAvailability = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const name = typeof req.query['name'] === 'string' ? req.query['name'] : undefined;
    const slug = typeof req.query['slug'] === 'string' ? req.query['slug'] : undefined;
    const result = await checkStoreAvailability({ name, slug });
    sendSuccess(res, result);
  },
);

export const registerTenant = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const store = await createStore({
      ...req.body,
      plan: req.user!.role === 'super_admin' ? req.body.plan : 'free',
      ownerId: req.user!.userId,
      ownerEmail: req.user!.email,
    });
    sendSuccess(res, store, 201);
  },
);

export const getMyStores = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const stores = await listOwnerStores(req.user!.userId);
    sendSuccess(res, stores);
  },
);

export const getAllStores = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const status = typeof req.query['status'] === 'string'
      ? (req.query['status'] as TenantStatus)
      : undefined;
    const stores = await listAllStores(status);
    sendSuccess(res, stores);
  },
);

export const getStoreById = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const storeId = String(req.params['storeId'] ?? '');
    const store = await getAuthorizedStore(storeId, {
      userId: req.user!.userId,
      role: req.user!.role,
    });
    sendSuccess(res, serializeStore(store));
  },
);

export const editStore = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const storeId = String(req.params['storeId'] ?? '');
    const updated = await updateStore(
      storeId,
      { userId: req.user!.userId, role: req.user!.role },
      req.body,
    );
    sendSuccess(res, updated);
  },
);

export const changeStoreStatus = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const storeId = String(req.params['storeId'] ?? '');
    const { status } = req.body as { status: TenantStatus };
    const updated = await updateStoreStatus(
      storeId,
      { userId: req.user!.userId, role: req.user!.role },
      status,
    );
    sendSuccess(res, updated);
  },
);

export function getCurrentTenant(req: AuthenticatedRequest, res: Response): void {
  sendSuccess(res, req.tenant ? serializeStore(req.tenant) : null);
}
