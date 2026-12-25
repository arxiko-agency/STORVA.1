import { Document, QueryFilter, Model, Types, UpdateQuery } from 'mongoose';
import { TenantScopedDocument } from '../models/BaseSchemaOptions';
import { requireTenantContext } from '../utils/tenantContext';

/**
 * Base repository enforcing store-level isolation on all CRUD operations.
 * Any client-supplied `tenantId` is ignored and overridden by the verified AsyncLocalStorage context.
 */
export class TenantScopedRepository<T extends Document & TenantScopedDocument> {
  constructor(protected readonly model: Model<T>) {}

  protected getScopedTenantObjectId(): Types.ObjectId {
    const { tenantId } = requireTenantContext();
    return new Types.ObjectId(tenantId);
  }

  async findAll(filter: QueryFilter<T> = {}): Promise<T[]> {
    const tenantObjectId = this.getScopedTenantObjectId();
    return this.model.find({ ...filter, tenantId: tenantObjectId }).exec();
  }

  async findById(id: string): Promise<T | null> {
    if (!Types.ObjectId.isValid(id)) {
      return null;
    }
    const tenantObjectId = this.getScopedTenantObjectId();
    return this.model.findOne({ _id: id, tenantId: tenantObjectId }).exec();
  }

  async create(payload: Omit<Partial<T>, 'tenantId'>): Promise<T> {
    const tenantObjectId = this.getScopedTenantObjectId();
    const sanitized = { ...payload } as Record<string, unknown>;
    delete sanitized['tenantId'];

    return this.model.create({
      ...sanitized,
      tenantId: tenantObjectId,
    } as Partial<T>);
  }

  async updateById(id: string, update: UpdateQuery<T>): Promise<T | null> {
    if (!Types.ObjectId.isValid(id)) {
      return null;
    }
    const tenantObjectId = this.getScopedTenantObjectId();
    return this.model
      .findOneAndUpdate({ _id: id, tenantId: tenantObjectId }, update, {
        new: true,
        runValidators: true,
      })
      .exec();
  }

  async deleteById(id: string): Promise<T | null> {
    if (!Types.ObjectId.isValid(id)) {
      return null;
    }
    const tenantObjectId = this.getScopedTenantObjectId();
    return this.model.findOneAndDelete({ _id: id, tenantId: tenantObjectId }).exec();
  }
}
