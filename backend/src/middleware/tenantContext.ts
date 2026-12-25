import { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import { ITenant, TenantModel } from '../models/Tenant.model';
import { AppError } from '../utils/AppError';
import { extractSlugFromHost } from '../utils/storeDomain';
import { runWithTenantContext } from '../utils/tenantContext';

export interface RequestWithTenant extends Request {
  tenant?: ITenant;
}

/**
 * Resolves the store tenant from the `<store>.storva.online` Host header, or from `x-tenant-id` /
 * `x-tenant-slug` on other hosts. On a store host, headers must agree with the hostname.
 * Verifies the store is active, and binds an isolated AsyncLocalStorage context.
 */
export async function resolveTenantContext(
  req: RequestWithTenant,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawTenantId = req.header('x-tenant-id')?.trim();
    const headerSlug = req.header('x-tenant-slug')?.trim().toLowerCase() || undefined;
    const hostSlug = extractSlugFromHost(req.header('host')) ?? undefined;

    if (hostSlug && headerSlug && headerSlug !== hostSlug) {
      throw new AppError('Tenant header does not match this domain', 403, 'TENANT_MISMATCH');
    }
    const rawTenantSlug = hostSlug ?? headerSlug;

    if (!rawTenantId && !rawTenantSlug) {
      next();
      return;
    }

    if (rawTenantId && !Types.ObjectId.isValid(rawTenantId)) {
      throw new AppError('Invalid x-tenant-id header', 400, 'INVALID_TENANT_ID');
    }

    const query = rawTenantId ? { _id: rawTenantId } : { slug: rawTenantSlug };
    const tenant = await TenantModel.findOne(query);

    if (!tenant) {
      throw new AppError('Store tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    if (rawTenantId && rawTenantSlug && tenant.slug !== rawTenantSlug) {
      throw new AppError(
        'Tenant identifier headers do not match',
        403,
        'TENANT_MISMATCH',
      );
    }

    if (tenant.status === 'suspended') {
      throw new AppError('Store tenant is suspended', 403, 'TENANT_SUSPENDED');
    }

    req.tenant = tenant;
    runWithTenantContext(
      {
        tenantId: String(tenant._id),
        tenantSlug: tenant.slug,
      },
      () => next(),
    );
  } catch (error) {
    next(error);
  }
}

/**
 * Enforces that a verified store tenant is bound to the incoming request.
 */
export function requireTenantContext(
  req: RequestWithTenant,
  _res: Response,
  next: NextFunction,
): void {
  if (!req.tenant) {
    next(
      new AppError(
        'Store tenant context is required (provide x-tenant-id or x-tenant-slug)',
        400,
        'TENANT_REQUIRED',
      ),
    );
    return;
  }
  next();
}
