import { Request, Response } from 'express';
import { env } from '../config/env';
import { AuthenticatedRequest } from '../middleware/auth';
import {
  createStoreHandoff,
  exchangeStoreHandoff,
  loginWithGoogle,
  refreshAuthSession,
  revokeRefreshToken,
  updateAccountProfile,
} from '../services/auth.service';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

const REFRESH_COOKIE_NAME = 'storva_refresh_token';

function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/api/v1/auth',
    expires: expiresAt,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/api/v1/auth',
  });
}

function extractMeta(req: Request) {
  return {
    userAgent: req.header('user-agent'),
    ipAddress: req.ip,
  };
}

export const googleLogin = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { idToken, storeSlug } = req.body as { idToken: string; storeSlug?: string };
  const result = await loginWithGoogle(idToken, storeSlug, extractMeta(req));
  setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
  sendSuccess(res, { accessToken: result.accessToken, user: result.user });
});

export const googleHandoff = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  sendSuccess(res, await createStoreHandoff(req.body));
});

export const exchangeHandoff = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const result = await exchangeStoreHandoff(req.body, req.header('origin'), extractMeta(req));
  setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
  sendSuccess(res, { accessToken: result.accessToken, user: result.user });
});

export const refresh = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const rawToken = (req.cookies as Record<string, string | undefined> | undefined)?.[
    REFRESH_COOKIE_NAME
  ];
  const result = await refreshAuthSession(rawToken ?? '', extractMeta(req));
  setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
  sendSuccess(res, { accessToken: result.accessToken, user: result.user });
});

export const logout = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const rawToken = (req.cookies as Record<string, string | undefined> | undefined)?.[
    REFRESH_COOKIE_NAME
  ];
  await revokeRefreshToken(rawToken);
  clearRefreshCookie(res);
  sendSuccess(res, { loggedOut: true });
});

export function getMe(req: AuthenticatedRequest, res: Response): void {
  sendSuccess(res, req.user);
}

export const updateMe = asyncHandler(
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const updated = await updateAccountProfile(req.user!.userId, req.body);
    sendSuccess(res, updated);
  },
);
