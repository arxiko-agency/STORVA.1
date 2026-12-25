import { QueryFilter, Types } from 'mongoose';
import { CustomerModel, ICustomer, OrderModel } from '../models';
import { AppError } from '../utils/AppError';
import { requireTenantContext } from '../utils/tenantContext';

export async function listStoreCustomers(filters: {
  search?: string;
  tag?: string;
  page?: number;
  limit?: number;
} = {}) {
  const { tenantId } = requireTenantContext();
  const tenantObjectId = new Types.ObjectId(tenantId);
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 25));

  const query: QueryFilter<ICustomer> = { tenantId: tenantObjectId };
  if (filters.tag && filters.tag.trim()) {
    query.tags = filters.tag.trim().toLowerCase();
  }
  if (filters.search && filters.search.trim()) {
    const regex = new RegExp(
      filters.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i',
    );
    query.$or = [{ fullName: regex }, { email: regex }, { phone: regex }];
  }

  const [items, total] = await Promise.all([
    CustomerModel.find(query)
      .sort({ lastOrderAt: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec(),
    CustomerModel.countDocuments(query),
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getStoreCustomerDetails(customerId: string) {
  const { tenantId } = requireTenantContext();
  if (!Types.ObjectId.isValid(customerId)) {
    throw new AppError('Invalid customer identifier', 400, 'INVALID_CUSTOMER_ID');
  }
  const tenantObjectId = new Types.ObjectId(tenantId);

  const customer = await CustomerModel.findOne({
    _id: customerId,
    tenantId: tenantObjectId,
  }).exec();

  if (!customer) {
    throw new AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND');
  }

  const orders = await OrderModel.find({
    tenantId: tenantObjectId,
    'customer.email': customer.email,
  })
    .sort({ createdAt: -1 })
    .limit(100)
    .exec();

  return { customer, orders };
}

export async function updateStoreCustomer(
  customerId: string,
  input: { notes?: string; tags?: string[] },
): Promise<ICustomer> {
  const { tenantId } = requireTenantContext();
  if (!Types.ObjectId.isValid(customerId)) {
    throw new AppError('Invalid customer identifier', 400, 'INVALID_CUSTOMER_ID');
  }

  const customer = await CustomerModel.findOne({
    _id: customerId,
    tenantId: new Types.ObjectId(tenantId),
  }).exec();

  if (!customer) {
    throw new AppError('Customer not found', 404, 'CUSTOMER_NOT_FOUND');
  }

  if (input.notes !== undefined) {
    customer.notes = input.notes.trim();
  }
  if (input.tags !== undefined) {
    customer.tags = Array.from(
      new Set(input.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)),
    ).slice(0, 20);
  }

  await customer.save();
  return customer;
}
