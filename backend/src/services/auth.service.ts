import crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { Types } from 'mongoose';
import { env } from '../config/env';
import {
  AuthHandoffModel,
  IUser,
  RefreshTokenModel,
  TenantModel,
  UserModel,
  UserRole,
} from '../models';
import { AppError } from '../utils/AppError';
import {
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/auth';
import { extractSlugFromHost, STORVA_ROOT_DOMAIN } from '../utils/storeDomain';

const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const HANDOFF_TTL_MS = 60_000;

export interface SessionMeta {
  userAgent?: string;
  ipAddress?: string;
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: UserRole;
    tenantId: string | null;
    authProvider: string;
  };
}

function serializeUser(user: IUser): AuthResult['user'] {
  return {
    id: String(user._id),
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    tenantId: user.tenantId ? String(user.tenantId) : null,
    authProvider: user.authProvider,
  };
}

async function issueSession(user: IUser, meta: SessionMeta): Promise<AuthResult> {
  const tenantId = user.tenantId ? String(user.tenantId) : null;
  const accessToken = signAccessToken({
    sub: String(user._id),
    email: user.email,
    role: user.role,
    tenantId,
  });

  const refresh = signRefreshToken(String(user._id));
  await RefreshTokenModel.create({
    userId: user._id,
    tenantId: user.tenantId ?? null,
    tokenHash: hashToken(refresh.token),
    expiresAt: refresh.expiresAt,
    userAgent: meta.userAgent ?? null,
    ipAddress: meta.ipAddress ?? null,
  });

  return {
    accessToken,
    refreshToken: refresh.token,
    refreshExpiresAt: refresh.expiresAt,
    user: serializeUser(user),
  };
}

/**
 * Verifies a Google ID token server-side, then finds or provisions the user.
 * Signature and expiry are checked by the library; audience, issuer and email again here.
 */
async function resolveGoogleUser(
  idToken: string,
  storeSlug: string | undefined,
  expectedNonce?: string,
): Promise<IUser> {
  if (!env.GOOGLE_CLIENT_ID) {
    throw new AppError(
      'Google Sign-In is not configured on this server',
      503,
      'GOOGLE_AUTH_NOT_CONFIGURED',
    );
  }

  const client = new OAuth2Client(env.GOOGLE_CLIENT_ID);
  const ticket = await client
    .verifyIdToken({
      idToken,
      audience: env.GOOGLE_CLIENT_ID,
    })
    .catch(() => {
      throw new AppError('Invalid Google ID token', 401, 'INVALID_GOOGLE_TOKEN');
    });

  const payload = ticket.getPayload();
  if (!payload || payload.aud !== env.GOOGLE_CLIENT_ID || !GOOGLE_ISSUERS.includes(payload.iss)) {
    throw new AppError('Invalid Google ID token', 401, 'INVALID_GOOGLE_TOKEN');
  }
  if (expectedNonce && payload.nonce !== expectedNonce) {
    throw new AppError('Google sign-in does not match this request', 401, 'INVALID_GOOGLE_TOKEN');
  }
  if (!payload.email || payload.email_verified !== true) {
    throw new AppError('Google account email is not verified', 401, 'GOOGLE_EMAIL_UNVERIFIED');
  }

  const email = payload.email.toLowerCase();
  const fullName = payload.name?.trim() || email.split('@')[0] || 'STORVA User';

  // Google is authoritative only for Gmail and Workspace (hd) addresses.
  const authoritative = email.endsWith('@gmail.com') || Boolean(payload.hd);

  let tenantId: Types.ObjectId | null = null;
  if (storeSlug) {
    const store = await TenantModel.findOne({ slug: storeSlug.trim().toLowerCase() }).lean();
    if (!store || store.status === 'suspended') {
      throw new AppError('Store not found or suspended', 404, 'TENANT_NOT_FOUND');
    }
    tenantId = store._id as Types.ObjectId;
  }

  let user = await UserModel.findOne(
    storeSlug ? { email, tenantId } : { email, role: { $in: ['store_owner', 'super_admin'] } },
  );

  if (!user) {
    // A store sign-in only ever creates a customer of that store.
    const role: UserRole = storeSlug
      ? 'customer'
      : authoritative && env.ADMIN_EMAILS.includes(email)
        ? 'super_admin'
        : 'store_owner';

    user = await UserModel.create({
      email,
      fullName,
      role,
      tenantId,
      authProvider: 'google',
      googleId: payload.sub,
      lastLoginAt: new Date(),
    });
  } else {
    if (user.status !== 'active') {
      throw new AppError('Account is disabled', 403, 'ACCOUNT_DISABLED');
    }
    if (user.googleId && user.googleId !== payload.sub) {
      throw new AppError(
        'Google account identity mismatch',
        401,
        'GOOGLE_ACCOUNT_MISMATCH',
      );
    }
    if (!user.googleId) {
      if (!authoritative) {
        throw new AppError(
          'This Google account cannot be linked automatically. Contact support.',
          403,
          'GOOGLE_LINK_REQUIRES_REVIEW',
        );
      }
      user.googleId = payload.sub;
      user.authProvider = 'google';
      // End any sessions opened with the old password.
      await RefreshTokenModel.updateMany(
        { userId: user._id, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
    }
    user.lastLoginAt = new Date();
    await user.save();
  }

  return user;
}

export async function loginWithGoogle(
  idToken: string,
  storeSlug: string | undefined,
  meta: SessionMeta,
): Promise<AuthResult> {
  return issueSession(await resolveGoogleUser(idToken, storeSlug), meta);
}

/**
 * Step 1 (on storva.online): verify Google and issue a one-time code for a store.
 * No session is created here. The redirect URL is built from the validated slug only.
 */
export async function createStoreHandoff(input: {
  idToken: string;
  storeSlug: string;
  codeChallenge: string;
  state: string;
}): Promise<{ redirectUrl: string }> {
  const { idToken, codeChallenge, state } = input;
  const storeSlug = input.storeSlug.trim().toLowerCase();
  const storeHost = `${storeSlug}.${STORVA_ROOT_DOMAIN}`;
  if (extractSlugFromHost(storeHost) !== storeSlug) {
    throw new AppError('Store not found or suspended', 404, 'TENANT_NOT_FOUND');
  }

  const user = await resolveGoogleUser(idToken, storeSlug, codeChallenge);
  const code = crypto.randomBytes(32).toString('base64url');
  await AuthHandoffModel.create({
    codeHash: hashToken(code),
    codeChallenge,
    storeSlug,
    userId: user._id,
    expiresAt: new Date(Date.now() + HANDOFF_TTL_MS),
  });

  // Fragment, not query string: it is never sent to servers or written to access logs.
  const fragment = new URLSearchParams({ code, state }).toString();
  return { redirectUrl: `https://${storeHost}/login#${fragment}` };
}

/**
 * Step 2 (on the store subdomain): swap the code for a session on that host.
 * Needs the PKCE verifier held by the browser that started the sign-in.
 */
export async function exchangeStoreHandoff(
  input: { code: string; codeVerifier: string },
  origin: string | undefined,
  meta: SessionMeta,
): Promise<AuthResult> {
  const invalid = () =>
    new AppError('Sign-in link expired. Please try again.', 401, 'INVALID_HANDOFF');

  const originSlug = origin?.startsWith('https://')
    ? extractSlugFromHost(origin.slice('https://'.length))
    : null;
  if (!originSlug || origin !== `https://${originSlug}.${STORVA_ROOT_DOMAIN}`) throw invalid();

  // Atomic find-and-delete: a code works once, even with parallel requests.
  const handoff = await AuthHandoffModel.findOneAndDelete({
    codeHash: hashToken(input.code),
    codeChallenge: crypto.createHash('sha256').update(input.codeVerifier).digest('base64url'),
    storeSlug: originSlug,
    expiresAt: { $gt: new Date() },
  });
  if (!handoff) throw invalid();

  const user = await UserModel.findById(handoff.userId);
  if (!user || user.status !== 'active') {
    throw new AppError('Account is disabled', 403, 'ACCOUNT_DISABLED');
  }
  return issueSession(user, meta);
}

/**
 * Rotates a refresh token cookie, revoking the family if token reuse is detected.
 */
export async function refreshAuthSession(rawToken: string, meta: SessionMeta): Promise<AuthResult> {
  if (!rawToken) {
    throw new AppError('Refresh token missing', 401, 'UNAUTHORIZED');
  }

  const claims = verifyRefreshToken(rawToken);
  const tokenHash = hashToken(rawToken);
  const existing = await RefreshTokenModel.findOne({ tokenHash });

  if (!existing || String(existing.userId) !== String(claims.sub)) {
    throw new AppError('Refresh session not found', 401, 'UNAUTHORIZED');
  }

  if (existing.revokedAt) {
    await RefreshTokenModel.updateMany(
      { userId: existing.userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    throw new AppError('Refresh token reuse detected. Please log in again.', 401, 'TOKEN_REUSED');
  }

  if (existing.expiresAt.getTime() <= Date.now()) {
    throw new AppError('Refresh token expired', 401, 'TOKEN_EXPIRED');
  }

  const user = await UserModel.findById(claims.sub);
  if (!user || user.status !== 'active') {
    throw new AppError('Account is disabled or does not exist', 401, 'UNAUTHORIZED');
  }

  // Atomic claim: of two parallel requests with the same token, only one can rotate it.
  const claimed = await RefreshTokenModel.findOneAndUpdate(
    { _id: existing._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  if (!claimed) {
    throw new AppError('Refresh session already used', 401, 'UNAUTHORIZED');
  }

  const nextSession = await issueSession(user, meta);
  await RefreshTokenModel.updateOne(
    { _id: existing._id },
    { $set: { replacedByTokenHash: hashToken(nextSession.refreshToken) } },
  );

  return nextSession;
}

/**
 * Revokes a refresh token on logout.
 */
export async function revokeRefreshToken(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  await RefreshTokenModel.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
}

/**
 * Updates the authenticated user's name.
 */
export async function updateAccountProfile(
  userId: string,
  updates: { fullName: string },
): Promise<AuthResult['user']> {
  const user = await UserModel.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404, 'NOT_FOUND');
  }
  user.fullName = updates.fullName.trim();
  await user.save();
  return serializeUser(user);
}
