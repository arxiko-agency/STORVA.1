import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApp } from '../src/app';
import { AppError } from '../src/utils/AppError';
import {
  getTenantContext,
  requireTenantContext,
  runWithTenantContext,
} from '../src/utils/tenantContext';

async function requestJson(
  server: http.Server,
  path: string,
  method = 'GET',
): Promise<{ status: number; body: Record<string, unknown>; headers: http.IncomingHttpHeaders }> {
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}${path}`;
  const res = await fetch(url, { method });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body, headers: Object.fromEntries(res.headers.entries()) };
}

describe('STORVA Backend Foundation', () => {
  it('AppError preserves statusCode, code, and operational flag', () => {
    const err = new AppError('Validation failed', 400, 'VALIDATION_ERROR', [{ path: 'slug' }]);
    assert.equal(err.statusCode, 400);
    assert.equal(err.code, 'VALIDATION_ERROR');
    assert.equal(err.isOperational, true);
    assert.deepEqual(err.details, [{ path: 'slug' }]);
  });

  it('tenantContext isolates AsyncLocalStorage per store execution', () => {
    assert.equal(getTenantContext(), undefined);
    assert.throws(() => requireTenantContext(), { message: 'Store tenant context is required' });

    const result = runWithTenantContext({ tenantId: 't-1', tenantSlug: 'store-one' }, () => {
      const ctx = requireTenantContext();
      assert.equal(ctx.tenantId, 't-1');
      assert.equal(ctx.tenantSlug, 'store-one');
      return 'isolated-ok';
    });

    assert.equal(result, 'isolated-ok');
    assert.equal(getTenantContext(), undefined);
  });

  it('Express app serves /api/v1, /api/v1/health, enforces tenant context, and returns 404 envelope', async () => {
    const app = createApp();
    const server = app.listen(0);

    try {
      const rootRes = await requestJson(server, '/api/v1');
      assert.equal(rootRes.status, 200);
      assert.equal(rootRes.body['success'], true);

      const healthRes = await requestJson(server, '/api/v1/health');
      assert.equal(healthRes.status, 503); // no database is connected in this unit test
      assert.equal(healthRes.body['success'], true);
      assert.equal(healthRes.headers['cache-control'], 'no-store, no-cache, must-revalidate, proxy-revalidate');

      const invalidHealthQuery = await requestJson(server, '/api/v1/health?verbose=invalid');
      assert.equal(invalidHealthQuery.status, 400);
      assert.equal(invalidHealthQuery.body['success'], false);

      const tenantRequired = await requestJson(server, '/api/v1/tenants/current');
      assert.equal(tenantRequired.status, 401);
      assert.equal(tenantRequired.body['success'], false);

      const notFound = await requestJson(server, '/api/v1/does-not-exist');
      assert.equal(notFound.status, 404);
      assert.equal(notFound.body['success'], false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
