import { AsyncLocalStorage } from 'async_hooks';
import { AppError } from './AppError';

export interface TenantContext {
  tenantId: string;
  tenantSlug: string;
  actorUserId?: string;
}

const tenantStorage = new AsyncLocalStorage<TenantContext>();

/**
 * Executes a callback within an isolated tenant context.
 */
export function runWithTenantContext<T>(context: TenantContext, fn: () => T): T {
  return tenantStorage.run(context, fn);
}

/**
 * Returns the active tenant context if one is bound to the current async execution.
 */
export function getTenantContext(): TenantContext | undefined {
  return tenantStorage.getStore();
}

/**
 * Returns the active tenant context or throws 400 TENANT_REQUIRED if missing.
 */
export function requireTenantContext(): TenantContext {
  const ctx = tenantStorage.getStore();
  if (!ctx) {
    throw new AppError('Store tenant context is required', 400, 'TENANT_REQUIRED');
  }
  return ctx;
}
