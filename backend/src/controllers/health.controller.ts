import { Request, Response } from 'express';
import { getHealthReport } from '../services/health.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

/**
 * Handles GET /api/v1/health
 */
export const getHealth = asyncHandler(async (_req: Request, res: Response): Promise<void> => {
  const report = await getHealthReport();
  // 503 lets uptime monitors see a database outage from the status code alone.
  sendSuccess(res, report, report.status === 'ok' ? 200 : 503);
});
