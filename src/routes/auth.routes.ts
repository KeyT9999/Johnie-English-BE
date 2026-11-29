import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { HttpError } from '../middlewares/error.middleware.js';
import {
  getUserById,
  loginWithGoogle,
  revokeRefreshToken,
  rotateRefreshToken,
} from '../services/auth.service.js';

const router = Router();
const REFRESH_COOKIE_NAME = 'je_refresh_token';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Quá nhiều yêu cầu đăng nhập. Vui lòng thử lại sau ít phút.',
    },
  },
});

const googleLoginSchema = z.object({
  credential: z.string().min(20, 'Thiếu Google ID token'),
});

function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? 'none' : 'lax',
    expires: expiresAt,
    path: '/api/auth',
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.isProd,
    sameSite: env.isProd ? 'none' : 'lax',
    path: '/api/auth',
  });
}

// POST /api/auth/google — Verify Google ID token, auto-detect TEACHER/STUDENT role, issue JWT + HttpOnly refresh cookie
router.post('/google', authLimiter, async (req, res, next) => {
  try {
    const body = googleLoginSchema.parse(req.body);
    const result = await loginWithGoogle({
      credential: body.credential,
      userAgent: req.get('user-agent'),
      ipAddress: req.ip,
    });

    setRefreshCookie(res, result.rawRefreshToken, result.refreshExpiresAt);

    res.status(200).json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: result.user,
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/refresh — Rotate HttpOnly refresh token and issue fresh Access Token
router.post('/refresh', async (req, res, next) => {
  try {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (!rawToken) {
      throw new HttpError(401, 'Chưa có phiên đăng nhập.', 'NO_REFRESH_COOKIE');
    }

    const result = await rotateRefreshToken({
      rawRefreshToken: rawToken,
      userAgent: req.get('user-agent'),
      ipAddress: req.ip,
    });

    setRefreshCookie(res, result.rawRefreshToken, result.refreshExpiresAt);

    res.status(200).json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: result.user,
      },
    });
  } catch (err) {
    clearRefreshCookie(res);
    next(err);
  }
});

// POST /api/auth/logout — Revoke refresh token in MongoDB and clear cookie
router.post('/logout', async (req, res, next) => {
  try {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    await revokeRefreshToken(rawToken);
    clearRefreshCookie(res);

    res.status(200).json({
      success: true,
      message: 'Đã đăng xuất thành công.',
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me — Current authenticated user profile from MongoDB
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await getUserById(req.authUser!.sub);
    res.status(200).json({
      success: true,
      data: { user },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/teacher-check — Protected Teacher-only endpoint verifying server-side RBAC
router.get('/teacher-check', requireAuth, requireRole('TEACHER'), (req, res) => {
  res.status(200).json({
    success: true,
    data: {
      authorized: true,
      role: req.authUser!.role,
      email: req.authUser!.email,
    },
  });
});

export default router;
