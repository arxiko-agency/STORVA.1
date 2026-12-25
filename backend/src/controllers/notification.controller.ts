import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import {
  clearReadNotifications,
  getNotificationPreferences,
  listNotificationDeliveries,
  listNotifications,
  markNotificationsRead,
  updateNotificationPreferences,
} from '../services/notification.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const getNotifications = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const unreadOnly = req.query['unreadOnly'] === 'true';
    const data = await listNotifications(req.user!.userId, { unreadOnly });
    sendSuccess(res, data);
  },
);

export const postMarkNotificationsRead = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : undefined;
    const result = await markNotificationsRead(req.user!.userId, ids);
    sendSuccess(res, result);
  },
);

export const deleteReadNotifications = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const result = await clearReadNotifications(req.user!.userId);
    sendSuccess(res, result);
  },
);

export const getPrefs = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const result = await getNotificationPreferences(req.user!.userId);
    sendSuccess(res, result);
  },
);

export const putPrefs = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const updated = await updateNotificationPreferences(req.user!.userId, req.body);
    sendSuccess(res, updated);
  },
);

export const getDeliveries = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const deliveries = await listNotificationDeliveries(req.user!.userId);
    sendSuccess(res, deliveries);
  },
);
