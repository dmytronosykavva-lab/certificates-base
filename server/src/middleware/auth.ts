import type { NextFunction, Request, Response } from 'express';
import { getDb, toPlainObject } from '../db/database.js';
import {
  clearSessionCookie,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '../security/session.js';
import type { AdminRow } from '../types.js';

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const payload = verifySessionToken(token);

  if (!payload) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Необхідна авторизація адміністратора.',
    });
    return;
  }

  const db = getDb();
  const rawAdmin = db
    .prepare(
      'SELECT id, username, full_name, role, is_active FROM admins WHERE id = ? LIMIT 1'
    )
    .get(payload.sub) as unknown as Pick<
    AdminRow,
    'id' | 'username' | 'full_name' | 'role' | 'is_active'
  > | undefined;

  if (!rawAdmin || rawAdmin.is_active !== 1) {
    clearSessionCookie(res);
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Сесія недійсна або обліковий запис деактивовано.',
    });
    return;
  }

  const admin = toPlainObject(rawAdmin);
  req.admin = {
    id: admin.id,
    username: admin.username,
    fullName: admin.full_name,
    role: admin.role,
  };

  next();
}

export function requireSuperAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!req.admin) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Необхідна авторизація адміністратора.',
    });
    return;
  }

  if (req.admin.role !== 'superadmin') {
    res.status(403).json({
      error: 'Forbidden',
      message: 'Ця операція доступна лише для суперадміністратора.',
    });
    return;
  }

  next();
}
