import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, authenticate, authorizeRoles } from '../middleware/auth';
import { strictRateLimiter } from '../middleware/rateLimiter';
import { RequestWithTenant, requireTenantContext } from '../middleware/tenantContext';
import { validateRequest } from '../middleware/validateRequest';
import { listStoreReviews, moderateReview } from '../services/review.service';
import { getAuthorizedStore } from '../services/tenant.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

/** The tenant header only selects a store; this proves the caller owns it. */
async function ownedStoreId(req: Request): Promise<string> {
  const user = (req as AuthenticatedRequest).user!;
  const store = await getAuthorizedStore(String((req as RequestWithTenant).tenant!._id), {
    userId: user.userId,
    role: user.role,
  });
  return String(store._id);
}

const router = Router();
router.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);

router.get(
  '/',
  asyncHandler(async (req: Request, res: Response) => {
    const status = z.enum(['pending', 'approved', 'rejected']).catch('pending').parse(req.query['status']);
    sendSuccess(res, await listStoreReviews(await ownedStoreId(req), status));
  }),
);

router.patch(
  '/:reviewId',
  strictRateLimiter,
  validateRequest({ body: z.object({ status: z.enum(['approved', 'rejected']) }) }),
  asyncHandler(async (req: Request, res: Response) => {
    const { status } = req.body as { status: 'approved' | 'rejected' };
    sendSuccess(res, await moderateReview(await ownedStoreId(req), String(req.params['reviewId']), status));
  }),
);

export const reviewsRouter = router;
