import crypto from 'crypto';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { AppError } from '../utils/AppError';
import type { RequestWithTenant } from '../middleware/tenantContext';

export const UPLOAD_ROOT_DIR = path.resolve(process.cwd(), 'uploads');
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMAGES_PER_UPLOAD = 6;

export const ALLOWED_IMAGE_MIME_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    try {
      // req.tenant was ownership-checked by authenticate; async context may not survive multer.
      const tenant = (req as RequestWithTenant).tenant;
      if (!tenant) throw new AppError('Store tenant context is required', 400, 'TENANT_REQUIRED');
      const tenantId = String(tenant._id);
      const targetDir = path.join(UPLOAD_ROOT_DIR, 'tenants', tenantId);
      fs.mkdirSync(targetDir, { recursive: true });
      cb(null, targetDir);
    } catch (err) {
      cb(err as Error, '');
    }
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_IMAGE_MIME_TYPES[file.mimetype];
    if (!ext) {
      cb(new AppError('Unsupported image format', 400, 'INVALID_IMAGE_FORMAT'), '');
      return;
    }
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

export const productImageUpload = multer({
  storage,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: MAX_IMAGES_PER_UPLOAD,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_IMAGE_MIME_TYPES[file.mimetype]) {
      cb(
        new AppError(
          'Only JPEG, PNG, WEBP, and GIF images are allowed',
          400,
          'INVALID_IMAGE_FORMAT',
        ),
      );
      return;
    }
    cb(null, true);
  },
});

/**
 * Verifies the actual file magic bytes on disk match the declared image MIME type,
 * preventing disguised HTML/script/executable uploads.
 */
export function verifyImageMagicBytes(filePath: string, mimeType: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);

    if (mimeType === 'image/jpeg') {
      return bytesRead >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      return (
        bytesRead >= 4 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47
      );
    }
    if (mimeType === 'image/gif') {
      return (
        bytesRead >= 4 &&
        buf[0] === 0x47 &&
        buf[1] === 0x49 &&
        buf[2] === 0x46 &&
        buf[3] === 0x38
      );
    }
    if (mimeType === 'image/webp') {
      return (
        bytesRead >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd);
    }
  }
}
