import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken, type AccessTokenPayload } from '../services/auth.service.js';
import type { UserRole } from '../models/User.js';
import { HttpError } from './error.middleware.js';

declare global {
  namespace Express {
    interface Request {
      authUser?: AccessTokenPayload;
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next(new HttpError(401, 'Bạn cần đăng nhập để truy cập chức năng này.', 'UNAUTHORIZED'));
    return;
  }

  const token = header.slice(7).trim();
  try {
    req.authUser = verifyAccessToken(token);
    next();
  } catch {
    next(new HttpError(401, 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ.', 'TOKEN_INVALID'));
  }
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    try {
      req.authUser = verifyAccessToken(token);
    } catch {
      // ignore invalid optional token
    }
  }
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      next(new HttpError(401, 'Chưa xác thực tài khoản.', 'UNAUTHORIZED'));
      return;
    }

    if (!allowedRoles.includes(req.authUser.role)) {
      next(
        new HttpError(
          403,
          `Tài khoản hiện tại (${req.authUser.role}) không có quyền truy cập khu vực này.`,
          'FORBIDDEN_ROLE'
        )
      );
      return;
    }

    next();
  };
}
