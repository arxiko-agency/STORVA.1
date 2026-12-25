import { Router } from 'express';
import { z } from 'zod';
import {
  exchangeHandoff,
  getMe,
  googleHandoff,
  googleLogin,
  logout,
  refresh,
  updateMe,
} from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth';
import { authRateLimiter, handoffRateLimiter } from '../middleware/rateLimiter';
import { validateRequest } from '../middleware/validateRequest';

const googleBodySchema = z.object({
  idToken: z.string().min(10),
  storeSlug: z.string().trim().toLowerCase().optional(),
});

const base64Url43 = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const handoffBodySchema = z.object({
  idToken: z.string().min(10),
  storeSlug: z.string().trim().toLowerCase().min(3).max(63),
  codeChallenge: base64Url43,
  state: base64Url43,
});

const exchangeBodySchema = z.object({
  code: base64Url43,
  codeVerifier: base64Url43,
});

const updateMeBodySchema = z.object({
  fullName: z.string().trim().min(2).max(120),
});

const router = Router();

router.post('/google', authRateLimiter, validateRequest({ body: googleBodySchema }), googleLogin);
router.post('/handoff', handoffRateLimiter, validateRequest({ body: handoffBodySchema }), googleHandoff);
router.post('/exchange', handoffRateLimiter, validateRequest({ body: exchangeBodySchema }), exchangeHandoff);
router.post('/refresh', authRateLimiter, refresh);
router.post('/logout', logout);
router.get('/me', authenticate, getMe);
router.patch('/me', authenticate, validateRequest({ body: updateMeBodySchema }), updateMe);

export const authRouter = router;
