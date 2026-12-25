import fs from 'fs';
import { Request, Response, Router } from 'express';
import { productImageUpload, verifyImageMagicBytes } from '../config/upload';
import { authenticate, authorizeRoles } from '../middleware/auth';
import { strictRateLimiter } from '../middleware/rateLimiter';
import { RequestWithTenant, requireTenantContext } from '../middleware/tenantContext';
import { sendSuccess } from '../utils/apiResponse';
import { AppError } from '../utils/AppError';

const router = Router();

router.use(authenticate, authorizeRoles('store_owner', 'super_admin'), requireTenantContext);

router.post(
  '/product-images',
  strictRateLimiter,
  productImageUpload.array('images', 6),
  (req: Request, res: Response) => {
    const files = req.files as Express.Multer.File[] | undefined;
    if (!files || files.length === 0) {
      throw new AppError('At least one image file is required', 400, 'NO_FILES_UPLOADED');
    }

    for (const file of files) {
      if (!verifyImageMagicBytes(file.path, file.mimetype)) {
        for (const f of files) {
          fs.rmSync(f.path, { force: true });
        }
        throw new AppError(
          'Uploaded file content does not match declared image format',
          400,
          'INVALID_IMAGE_CONTENT',
        );
      }
    }

    const tenantId = String((req as RequestWithTenant).tenant!._id);
    const uploaded = files.map((file) => ({
      url: `/uploads/tenants/${tenantId}/${file.filename}`,
      originalName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
    }));

    sendSuccess(res, uploaded, 201);
  },
);

export const uploadsRouter = router;
