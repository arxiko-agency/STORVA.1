import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../src/config/env';
import { AuthHandoffModel, RefreshTokenModel, TenantModel, UserModel } from '../src/models';
import { createStoreHandoff, exchangeStoreHandoff } from '../src/services/auth.service';
import { hashToken } from '../src/utils/auth';

const verifier = 'v'.repeat(43);
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const user = {
  _id: '507f1f77bcf86cd799439055',
  email: 'shopper@gmail.com',
  fullName: 'Shopper',
  role: 'customer',
  tenantId: '507f1f77bcf86cd799439011',
  status: 'active',
  authProvider: 'google',
  googleId: 'sub-1',
  save: async () => undefined,
};
const claims = {
  sub: 'sub-1',
  aud: 'test-client',
  iss: 'https://accounts.google.com',
  email: user.email,
  email_verified: true,
  nonce: challenge,
};

describe('store subdomain sign-in handoff', () => {
  const originals: Array<[object, string, unknown]> = [];
  const stub = (target: object, key: string, value: unknown) => {
    const t = target as Record<string, unknown>;
    originals.push([target, key, t[key]]);
    t[key] = value;
  };
  let payload: Record<string, unknown> = claims;
  let stored: Record<string, unknown> | null = null;
  const input = { idToken: 'x'.repeat(20), storeSlug: 'my-shop', codeChallenge: challenge, state: 's'.repeat(43) };

  before(() => {
    stub(env, 'GOOGLE_CLIENT_ID', 'test-client');
    stub(OAuth2Client.prototype, 'verifyIdToken', async () => ({ getPayload: () => payload }));
    stub(TenantModel, 'findOne', () => ({ lean: async () => ({ _id: user.tenantId, status: 'active' }) }));
    stub(UserModel, 'findOne', async () => user);
    stub(UserModel, 'findById', async () => user);
    stub(RefreshTokenModel, 'create', async () => ({}));
    stub(RefreshTokenModel, 'updateMany', async () => ({}));
    stub(AuthHandoffModel, 'create', async (doc: Record<string, unknown>) => (stored = doc));
    stub(AuthHandoffModel, 'findOneAndDelete', async (q: Record<string, unknown>) => {
      const match = stored && ['codeHash', 'codeChallenge', 'storeSlug'].every((k) => stored![k] === q[k]);
      const found = match ? stored : null;
      if (match) stored = null;
      return found;
    });
  });

  after(() => {
    for (const [target, key, value] of originals.reverse()) {
      (target as Record<string, unknown>)[key] = value;
    }
  });

  it('rejects wrong audience, issuer, unverified email, nonce and reserved slugs', async () => {
    for (const bad of [
      { aud: 'other-client' },
      { iss: 'https://evil.example' },
      { email_verified: false },
      { nonce: 'other' },
    ]) {
      payload = { ...claims, ...bad };
      await assert.rejects(() => createStoreHandoff(input));
    }
    payload = claims;
    await assert.rejects(() => createStoreHandoff({ ...input, storeSlug: 'admin' }));
    await assert.rejects(() => createStoreHandoff({ ...input, storeSlug: 'evil.com/x' }));
    assert.equal(stored, null);
  });

  it('issues a code that works once, only for the right store and verifier', async () => {
    const { redirectUrl } = await createStoreHandoff(input);
    const url = new URL(redirectUrl);
    assert.equal(url.origin, 'https://my-shop.storva.online');
    assert.equal(url.search, '');
    const code = new URLSearchParams(url.hash.slice(1)).get('code')!;
    assert.equal(stored!['codeHash'], hashToken(code));

    const origin = 'https://my-shop.storva.online';
    await assert.rejects(() => exchangeStoreHandoff({ code, codeVerifier: verifier }, 'https://other.storva.online', {}));
    await assert.rejects(() => exchangeStoreHandoff({ code, codeVerifier: verifier }, undefined, {}));
    await assert.rejects(() => exchangeStoreHandoff({ code, codeVerifier: 'w'.repeat(43) }, origin, {}));
    const session = await exchangeStoreHandoff({ code, codeVerifier: verifier }, origin, {});
    assert.equal(session.user.email, user.email);
    await assert.rejects(() => exchangeStoreHandoff({ code, codeVerifier: verifier }, origin, {}));
  });
});
