import { Query, Schema, SchemaOptions, Types } from 'mongoose';
import { AppError } from '../utils/AppError';
import { getTenantContext } from '../utils/tenantContext';

/**
 * Creates shared Mongoose schema options for STORVA domain models:
 * - Enables createdAt / updatedAt timestamps
 * - Transforms _id to id and strips __v in JSON responses
 */
export function createBaseSchemaOptions<T>(): SchemaOptions<T> {
  return {
    timestamps: true,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (_doc, ret: Record<string, unknown>) => {
        ret['id'] = String(ret['_id']);
        delete ret['_id'];
        return ret;
      },
    },
  };
}

export interface TenantScopedDocument {
  tenantId: Types.ObjectId;
}

const TENANT_QUERY_HOOKS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'countDocuments',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'distinct',
  'replaceOne',
  'findOneAndReplace',
] as const;

/**
 * Mongoose plugin that enforces strict multi-tenant data isolation:
 * 1. Adds a required, indexed `tenantId` field referencing `Tenant`.
 * 2. Automatically scopes all queries to the active AsyncLocalStorage tenantId.
 * 3. Blocks any query or document save attempting cross-tenant access.
 */
export function tenantScopedPlugin(
  schema: Schema,
  options?: { skipTenantIndex?: boolean },
): void {
  schema.add({
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      ...(options?.skipTenantIndex ? {} : { index: true }),
    },
  });

  for (const hook of TENANT_QUERY_HOOKS) {
    schema.pre(hook, function (this: Query<unknown, unknown>) {
      const ctx = getTenantContext();
      if (!ctx) {
        return;
      }

      const filter = this.getFilter() as Record<string, unknown>;
      const filterTenantId = filter['tenantId'];

      if (filterTenantId !== undefined && String(filterTenantId) !== ctx.tenantId) {
        throw new AppError(
          'Cross-tenant data access is forbidden',
          403,
          'CROSS_TENANT_ACCESS_DENIED',
        );
      }

      if (filterTenantId === undefined) {
        this.where({ tenantId: new Types.ObjectId(ctx.tenantId) });
      }

      if (
        hook === 'findOneAndUpdate' ||
        hook === 'updateOne' ||
        hook === 'updateMany' ||
        hook === 'replaceOne' ||
        hook === 'findOneAndReplace'
      ) {
        const update = this.getUpdate() as Record<string, unknown> | null;
        if (update) {
          const directTenant = update['tenantId'];
          const setObj = update['$set'] as Record<string, unknown> | undefined;
          const setTenant = setObj?.['tenantId'];
          if (
            (directTenant !== undefined && String(directTenant) !== ctx.tenantId) ||
            (setTenant !== undefined && String(setTenant) !== ctx.tenantId)
          ) {
            throw new AppError(
              'Cannot reassign document to another store',
              403,
              'CROSS_TENANT_ACCESS_DENIED',
            );
          }
        }
      }
    });
  }

  // Aggregations bypass query hooks, so scope them separately.
  schema.pre('aggregate', function () {
    const ctx = getTenantContext();
    if (ctx) {
      this.pipeline().unshift({ $match: { tenantId: new Types.ObjectId(ctx.tenantId) } });
    }
  });

  schema.pre('validate', function () {
    const ctx = getTenantContext();
    if (!ctx) {
      return;
    }

    const docTenantId = this.get('tenantId') as Types.ObjectId | undefined;
    if (!docTenantId) {
      this.set('tenantId', new Types.ObjectId(ctx.tenantId));
      return;
    }

    if (String(docTenantId) !== ctx.tenantId) {
      throw new AppError(
        'Cannot write document belonging to another store',
        403,
        'CROSS_TENANT_ACCESS_DENIED',
      );
    }
  });
}
