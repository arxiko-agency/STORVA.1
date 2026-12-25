import { NextFunction, Response } from 'express';
import { TenantModel, UserModel, UserRole } from '../models';
import { AppError } from '../utils/AppError';
import { verifyAccessToken } from '../utils/auth';
import { runWithTenantContext } from '../utils/tenantContext';
import { RequestWithTenant } from './tenantContext';

export interface AuthenticatedUser {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  tenantId: string | null;
}

export interface AuthenticatedRequest extends RequestWithTenant {
  user?: AuthenticatedUser;
}

/**
 * Verifies the Bearer JWT access token, loads the active user,
 * and enforces strict multi-tenant isolation between user and store context.
 */
export async function authenticate(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }

    const claims = verifyAccessToken(token);
    const user = await UserModel.findById(claims.sub);

    if (!user || user.status !== 'active') {
      throw new AppError('Account is disabled or does not exist', 401, 'UNAUTHORIZED');
    }

    const userTenantId = user.tenantId ? String(user.tenantId) : null;

    // Store owners are authorized by Tenant.ownerId only; the user's tenantId never grants
    // management access. Customers are limited to the store they belong to.
    const canUseTenant = (tenant: { _id: unknown; ownerId?: unknown }): boolean => {
      if (user.role === 'super_admin') return true;
      if (user.role === 'store_owner') {
        return Boolean(tenant.ownerId) && String(tenant.ownerId) === String(user._id);
      }
      return userTenantId === String(tenant._id);
    };

    if (req.tenant && !canUseTenant(req.tenant)) {
      throw new AppError('Cross-tenant access is forbidden', 403, 'CROSS_TENANT_ACCESS_DENIED');
    }

    req.user = {
      userId: String(user._id),
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      tenantId: userTenantId,
    };

    if (!req.tenant && userTenantId) {
      const tenant = await TenantModel.findById(userTenantId);
      if (tenant && tenant.status !== 'suspended' && canUseTenant(tenant)) {
        req.tenant = tenant;
        runWithTenantContext(
          {
            tenantId: String(tenant._id),
            tenantSlug: tenant.slug,
            actorUserId: req.user.userId,
          },
          () => next(),
        );
        return;
      }
    }

    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Role-Based Access Control (RBAC) guard.
 */
export function authorizeRoles(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          'You do not have permission to perform this action',
          403,
          'FORBIDDEN',
        ),
      );
      return;
    }

    next();
  };
}
