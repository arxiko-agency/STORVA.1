import { Request, Response, Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import { AuthenticatedRequest, authenticate, authorizeRoles } from '../middleware/auth';
import { RequestWithTenant, requireTenantContext } from '../middleware/tenantContext';
import { getAuthorizedStore } from '../services/tenant.service';
import { AI_COSTS, AiTask, generate, getAiStatus } from '../services/ai.service';
import { AppError } from '../utils/AppError';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const bodySchema = z.object({
  task: z.enum(Object.keys(AI_COSTS) as [AiTask, ...AiTask[]]),
  name: z.string().trim().max(160).optional(),
  description: z.string().trim().max(5000).optional(),
});

function imageType(b: Buffer): string | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'image/png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** The tenant header only selects a store; this proves the caller owns it. */
async function ownedStoreId(req: Request): Promise<string> {
  const store = await getAuthorizedStore(String((req as RequestWithTenant & AuthenticatedRequest).tenant!._id), { userId: (req as AuthenticatedRequest).user!.userId, role: (req as AuthenticatedRequest).user!.role });
  return String(store._id);
}
const limiter = rateLimit({ windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false });

export const aiRouter = Router();
aiRouter.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);

aiRouter.get(
  '/status',
  asyncHandler(async (req: Request, res: Response) => {
    sendSuccess(res, await getAiStatus(await ownedStoreId(req)));
  }),
);

aiRouter.post(
  '/generate',
  limiter,
  upload.single('image'),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = await ownedStoreId(req);
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) throw new AppError('Invalid AI request', 400, 'VALIDATION_ERROR');
    const mimeType = req.file ? imageType(req.file.buffer) : null;
    if (req.file && !mimeType) throw new AppError('Only JPEG, PNG or WEBP photos', 400, 'INVALID_IMAGE_FORMAT');
    const { task, ...input } = parsed.data;
    const image = mimeType ? { mimeType, data: req.file!.buffer } : undefined;
    sendSuccess(res, await generate(tenantId, task, input, image));
  }),
);
