import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { OAuth2Client } from 'google-auth-library';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { authenticate, authorizeRoles, type AuthenticatedRequest } from '../src/middleware/auth';
import { RefreshTokenModel, TenantModel, UserModel } from '../src/models';
import { loginWithGoogle } from '../src/services/auth.service';
import { hashPassword, signAccessToken, verifyAccessToken, verifyPassword } from '../src/utils/auth';

async function requestJson(
  server: http.Server,
  path: string,
  method = 'GET',
  headers: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const res = await fetch(`http://127.0.0.1:${address.port}${path}`, { method, headers });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

describe('STORVA Authentication & RBAC', () => {
  it('hashes and verifies passwords with bcrypt', async () => {
    const hash = await hashPassword('StorvaPass123');
    assert.notEqual(hash, 'StorvaPass123');
    assert.equal(await verifyPassword('StorvaPass123', hash), true);
    assert.equal(await verifyPassword('WrongPass123', hash), false);
  });

  it('signs and verifies JWT access tokens with role and tenant claims', () => {
    const token = signAccessToken({
      sub: 'user-123',
      email: 'owner@storva.test',
      role: 'store_owner',
      tenantId: 'tenant-123',
    });
    const claims = verifyAccessToken(token);
    assert.equal(claims.sub, 'user-123');
    assert.equal(claims.role, 'store_owner');
    assert.equal(claims.tenantId, 'tenant-123');
    assert.throws(() => verifyAccessToken('invalid.jwt.token'));
  });

  it('authorizeRoles enforces RBAC for super_admin, store_owner, and customer', () => {
    const guard = authorizeRoles('store_owner', 'super_admin');

    let allowedCalled = false;
    guard(
      { user: { userId: '1', email: 'a@b.com', fullName: 'A', role: 'store_owner', tenantId: 't1' } } as AuthenticatedRequest,
      {} as never,
      (err?: unknown) => {
        if (!err) allowedCalled = true;
      },
    );
    assert.equal(allowedCalled, true);

    let forbiddenErr: unknown;
    guard(
      { user: { userId: '2', email: 'c@b.com', fullName: 'C', role: 'customer', tenantId: 't1' } } as AuthenticatedRequest,
      {} as never,
      (err?: unknown) => {
        forbiddenErr = err;
      },
    );
    assert.ok(forbiddenErr instanceof Error);
  });

  it('authenticate enforces strict cross-tenant isolation between store_owner and another store', async () => {
    const originalFindById = UserModel.findById;
    const originalTenantFindById = TenantModel.findById;

    try {
      (UserModel as unknown as { findById: (id: string) => Promise<unknown> }).findById = async () => ({
        _id: 'user-store-a',
        email: 'owner-a@storva.test',
        fullName: 'Owner A',
        role: 'store_owner',
        status: 'active',
        tenantId: 'tenant-a',
      });
      (TenantModel as unknown as { findById: (id: string) => Promise<unknown> }).findById = async () => null;

      const token = signAccessToken({
        sub: 'user-store-a',
        email: 'owner-a@storva.test',
        role: 'store_owner',
        tenantId: 'tenant-a',
      });

      const req = {
        header: (name: string) => (name.toLowerCase() === 'authorization' ? `Bearer ${token}` : undefined),
        tenant: { _id: 'tenant-b', slug: 'store-b', status: 'active' },
      } as unknown as AuthenticatedRequest;

      let capturedErr: unknown;
      await authenticate(req, {} as never, (err?: unknown) => {
        capturedErr = err;
      });

      assert.ok(capturedErr instanceof Error);
      assert.equal((capturedErr as { statusCode?: number }).statusCode, 403);
      assert.equal((capturedErr as { code?: string }).code, 'CROSS_TENANT_ACCESS_DENIED');
    } finally {
      UserModel.findById = originalFindById;
      TenantModel.findById = originalTenantFindById;
    }
  });

  it('protects private API routes (/auth/me, /tenants, /tenants/current) with 401 when unauthenticated', async () => {
    const app = createApp();
    const server = app.listen(0);

    try {
      const meRes = await requestJson(server, '/api/v1/auth/me');
      assert.equal(meRes.status, 401);
      assert.equal(meRes.body['success'], false);

      const tenantCurrent = await requestJson(server, '/api/v1/tenants/current');
      assert.equal(tenantCurrent.status, 401);

      const createTenant = await requestJson(server, '/api/v1/tenants', 'POST');
      assert.equal(createTenant.status, 401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('verifies Google OAuth login (rejects unconfigured/unverified and issues JWT on verified token)', async () => {
    const origClientId = env.GOOGLE_CLIENT_ID;
    const origVerifyIdToken = OAuth2Client.prototype.verifyIdToken;
    const origUserFindOne = UserModel.findOne;
    const origUserCreate = UserModel.create;
    const origRefreshCreate = RefreshTokenModel.create;

    try {
      (env as Record<string, unknown>)['GOOGLE_CLIENT_ID'] = undefined;
      await assert.rejects(
        () => loginWithGoogle('dummy.google.token', undefined, {}),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 503 && err.code === 'GOOGLE_AUTH_NOT_CONFIGURED',
      );

      (env as Record<string, unknown>)['GOOGLE_CLIENT_ID'] = 'google-client-test-id';

      // Rejects unverified email
      (OAuth2Client.prototype as unknown as { verifyIdToken: () => Promise<unknown> }).verifyIdToken =
        async () => ({
          getPayload: () => ({
            sub: 'g-sub-1',
            aud: 'google-client-test-id',
            email: 'owner@storva.test',
            email_verified: false,
            iss: 'https://accounts.google.com',
          }),
        });

      await assert.rejects(
        () => loginWithGoogle('unverified.google.token', undefined, {}),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 401 && err.code === 'GOOGLE_EMAIL_UNVERIFIED',
      );

      // Accepts verified Google payload and creates store_owner session
      (OAuth2Client.prototype as unknown as { verifyIdToken: () => Promise<unknown> }).verifyIdToken =
        async () => ({
          getPayload: () => ({
            sub: 'g-sub-2',
            aud: 'google-client-test-id',
            email: 'google-owner@storva.test',
            email_verified: true,
            name: 'Google Owner',
            iss: 'https://accounts.google.com',
          }),
        });

      (UserModel as unknown as Record<string, unknown>)['findOne'] = async () => null;
      (UserModel as unknown as Record<string, unknown>)['create'] = async (doc: Record<string, unknown>) => ({
        _id: '507f1f77bcf86cd799439055',
        email: doc['email'],
        fullName: doc['fullName'],
        role: doc['role'],
        tenantId: doc['tenantId'] ?? null,
        status: 'active',
        authProvider: 'google',
      });
      (RefreshTokenModel as unknown as Record<string, unknown>)['create'] = async () => ({});

      const result = await loginWithGoogle('valid.google.token', undefined, {
        ipAddress: '127.0.0.1',
      });

      assert.equal(result.user.email, 'google-owner@storva.test');
      assert.equal(result.user.role, 'store_owner');
      assert.equal(result.user.authProvider, 'google');
      const claims = verifyAccessToken(result.accessToken);
      assert.equal(claims.email, 'google-owner@storva.test');
      assert.ok(result.refreshToken.length > 20);
    } finally {
      (env as Record<string, unknown>)['GOOGLE_CLIENT_ID'] = origClientId;
      OAuth2Client.prototype.verifyIdToken = origVerifyIdToken;
      UserModel.findOne = origUserFindOne;
      UserModel.create = origUserCreate;
      RefreshTokenModel.create = origRefreshCreate;
    }
  });
});
