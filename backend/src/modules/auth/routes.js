import { Router } from 'express';
import { validateBody } from '../../middleware/validate.js';
import { requireSession } from '../../middleware/session.js';
import { createRateLimiter } from '../../middleware/rateLimit.js';
import { devLoginSchema, googleLoginSchema } from './schemas.js';
import {
  getDevUsers,
  devLogin,
  signInWithGoogle,
  logout,
  getMe,
} from './controller.js';

export function buildAuthRouter({ devLoginEnabled, sessionMiddleware = requireSession } = {}) {
  const router = Router();
  const authLimiter = createRateLimiter({ windowMs: 60_000, max: 30, namespace: 'auth-google' });

  router.post('/google', authLimiter, validateBody(googleLoginSchema), signInWithGoogle);
  router.post('/logout', sessionMiddleware, logout);
  router.get('/me', sessionMiddleware, getMe);

  // 05_PROJECT_STRUCTURE.md section 4.3: dev routes are NOT registered when disabled
  if (devLoginEnabled) {
    router.get('/dev-users', getDevUsers);
    router.post('/dev-login', validateBody(devLoginSchema), devLogin);
  }

  return router;
}
