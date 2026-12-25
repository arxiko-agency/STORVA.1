import { Request, Response } from 'express';
import {
  getStoreCustomerDetails,
  listStoreCustomers,
  updateStoreCustomer,
} from '../services/customer.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

export const getCustomers = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const result = await listStoreCustomers({
    search: req.query['search'] ? String(req.query['search']) : undefined,
    tag: req.query['tag'] ? String(req.query['tag']) : undefined,
    page: req.query['page'] ? Number(req.query['page']) : undefined,
    limit: req.query['limit'] ? Number(req.query['limit']) : undefined,
  });
  sendSuccess(res, result);
});

export const getCustomer = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const customerId = String(req.params['customerId'] ?? '');
  const result = await getStoreCustomerDetails(customerId);
  sendSuccess(res, result);
});

export const patchCustomer = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const customerId = String(req.params['customerId'] ?? '');
  const updated = await updateStoreCustomer(customerId, req.body);
  sendSuccess(res, updated);
});
