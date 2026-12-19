import { Router } from 'express';
import {
  deleteAccount,
  getMe,
  getSessions,
  login,
  logout,
  refresh,
  register,
  revokeAllSessions,
  revokeSession,
  updateProfile,
} from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import {
  deleteAccountSchema,
  loginSchema,
  registerSchema,
  updateProfileSchema,
} from '../validators/auth.validator.js';

const router = Router();

// Email-only account entry (one account per email, no password or OTP)
router.post('/register', authRateLimiter, validateBody(registerSchema), register);
router.post('/login', authRateLimiter, validateBody(loginSchema), login);
router.post('/refresh', authRateLimiter, refresh);
router.post('/logout', logout);

// Protected account routes
router.get('/me', authenticate, getMe);
router.put('/profile', authenticate, validateBody(updateProfileSchema), updateProfile);
router.get('/sessions', authenticate, getSessions);
router.delete('/sessions/:sessionId', authenticate, revokeSession);
router.delete('/sessions', authenticate, revokeAllSessions);
router.delete('/account', authenticate, validateBody(deleteAccountSchema), deleteAccount);

export default router;
