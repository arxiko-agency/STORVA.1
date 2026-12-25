import { Request, Response } from 'express';
import { getStoreAnalytics, ReportGranularity } from '../services/analytics.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const getAnalyticsDashboard = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const days = req.query['days'] ? Number(req.query['days']) : 30;
    const granularity = req.query['granularity']
      ? (String(req.query['granularity']) as ReportGranularity)
      : 'daily';
    const from = req.query['from'] ? String(req.query['from']) : undefined;
    const to = req.query['to'] ? String(req.query['to']) : undefined;
    const report = await getStoreAnalytics(days, { granularity, from, to });
    sendSuccess(res, report);
  },
);
