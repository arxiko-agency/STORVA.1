import { Request, Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { BillingInterval } from '../models';
import {
  cancelOwnerSubscription,
  changeSubscriptionPlan,
  createSubscriptionCheckout,
  getPublicPlans,
  getSubscriptionOverview,
  startPlanTrial,
  verifySubscriptionPayment,
} from '../services/subscription.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const getPlansList = asyncHandler(async (_req: Request, res: Response): Promise<void> => {
  sendSuccess(res, getPublicPlans());
});

export const getCurrentSubscription = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const tenantId = req.header('x-tenant-id')?.trim() || null;
    const overview = await getSubscriptionOverview(req.user!.userId, tenantId);
    sendSuccess(res, overview);
  },
);

export const postStartTrial = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const { planId } = req.body as { planId: 'growth' | 'pro' };
    const sub = await startPlanTrial(req.user!.userId, planId);
    sendSuccess(res, sub);
  },
);

export const postSubscriptionCheckout = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const { planId, interval } = req.body as {
      planId: 'growth' | 'pro' | 'enterprise';
      interval: BillingInterval;
    };
    const checkout = await createSubscriptionCheckout(req.user!.userId, planId, interval);
    sendSuccess(res, checkout, 201);
  },
);

export const postVerifySubscription = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const sub = await verifySubscriptionPayment(req.user!.userId, req.body);
    sendSuccess(res, sub);
  },
);

export const postChangePlan = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const { planId, interval } = req.body as {
      planId: 'growth' | 'pro' | 'enterprise';
      interval: BillingInterval;
    };
    const result = await changeSubscriptionPlan(req.user!.userId, planId, interval);
    sendSuccess(res, result);
  },
);

export const postCancelSubscription = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const sub = await cancelOwnerSubscription(req.user!.userId);
    sendSuccess(res, sub);
  },
);
