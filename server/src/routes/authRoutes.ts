import { Router } from 'express';
import { getDb, nowIso, toPlainObject } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { hashPassword, verifyPassword } from '../security/password.js';
import {
  checkLoginAllowed,
  clearLoginFailures,
  recordLoginFailure,
} from '../security/rateLimit.js';
import {
  clearSessionCookie,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signSessionToken,
  verifySessionToken,
} from '../security/session.js';
import { extractClientIp, logAudit } from '../services/auditService.js';
import type { AdminRow } from '../types.js';

export const authRoutes = Router();

authRoutes.post('/login', (req, res) => {
  const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const ip = extractClientIp(req);

  if (!username || !password) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Введіть логін та пароль.',
    });
    return;
  }

  const rateCheck = checkLoginAllowed(ip, username);
  if (!rateCheck.allowed) {
    logAudit({
      adminUsername: username,
      action: 'login_failed',
      entityType: 'auth',
      details: { reason: 'rate_limit_exceeded', retryAfterSec: rateCheck.retryAfterSec },
      req,
    });
    res.status(429).json({
      error: 'Too Many Requests',
      message: `Забагато невдалих спроб входу. Повторіть через ${Math.ceil(rateCheck.retryAfterSec / 60)} хв.`,
      retryAfterSec: rateCheck.retryAfterSec,
    });
    return;
  }

  const db = getDb();
  const rawAdmin = db
    .prepare('SELECT * FROM admins WHERE username = ? LIMIT 1')
    .get(username) as unknown as AdminRow | undefined;

  if (!rawAdmin) {
    recordLoginFailure(ip, username);
    logAudit({
      adminUsername: username,
      action: 'login_failed',
      entityType: 'auth',
      details: { reason: 'invalid_credentials' },
      req,
    });
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Невірний логін або пароль.',
    });
    return;
  }

  const admin = toPlainObject(rawAdmin);
  if (admin.is_active !== 1) {
    recordLoginFailure(ip, username);
    logAudit({
      adminId: admin.id,
      adminUsername: admin.username,
      action: 'login_failed',
      entityType: 'auth',
      details: { reason: 'account_disabled' },
      req,
    });
    res.status(403).json({
      error: 'Forbidden',
      message: 'Обліковий запис адміністратора деактивовано.',
    });
    return;
  }

  const valid = verifyPassword(password, admin.password_hash);
  if (!valid) {
    recordLoginFailure(ip, username);
    logAudit({
      adminId: admin.id,
      adminUsername: admin.username,
      action: 'login_failed',
      entityType: 'auth',
      details: { reason: 'invalid_password' },
      req,
    });
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Невірний логін або пароль.',
    });
    return;
  }

  clearLoginFailures(ip, username);
  const now = nowIso();
  db.prepare('UPDATE admins SET last_login_at = ? WHERE id = ?').run(now, admin.id);

  const token = signSessionToken({
    id: admin.id,
    username: admin.username,
    role: admin.role,
  });
  setSessionCookie(res, token);

  logAudit({
    adminId: admin.id,
    adminUsername: admin.username,
    action: 'login_success',
    entityType: 'auth',
    entityId: admin.id,
    req,
  });

  res.json({
    admin: {
      id: admin.id,
      username: admin.username,
      fullName: admin.full_name,
      role: admin.role,
    },
  });
});

authRoutes.post('/logout', (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const payload = verifySessionToken(token);
  if (payload) {
    logAudit({
      adminId: payload.sub,
      adminUsername: payload.username,
      action: 'logout',
      entityType: 'auth',
      entityId: payload.sub,
      req,
    });
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRoutes.get('/me', requireAuth, (req, res) => {
  res.json({ admin: req.admin });
});

authRoutes.post('/change-password', requireAuth, (req, res) => {
  const body = (req.body ?? {}) as { currentPassword?: unknown; newPassword?: unknown };
  const currentPassword =
    typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!currentPassword || !newPassword) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Вкажіть поточний і новий паролі.',
    });
    return;
  }

  if (newPassword.length < 10) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Новий пароль повинен містити щонайменше 10 символів.',
    });
    return;
  }

  const db = getDb();
  const rawAdmin = db
    .prepare('SELECT id, username, password_hash FROM admins WHERE id = ? LIMIT 1')
    .get(req.admin!.id) as unknown as Pick<AdminRow, 'id' | 'username' | 'password_hash'> | undefined;

  if (!rawAdmin || !verifyPassword(currentPassword, toPlainObject(rawAdmin).password_hash)) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Поточний пароль вказано невірно.',
    });
    return;
  }

  const newHash = hashPassword(newPassword);
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(newHash, req.admin!.id);

  // Refresh signed session cookie after password change
  const refreshedToken = signSessionToken({
    id: req.admin!.id,
    username: req.admin!.username,
    role: req.admin!.role,
  });
  setSessionCookie(res, refreshedToken);

  logAudit({
    action: 'password_change',
    entityType: 'admin',
    entityId: req.admin!.id,
    req,
  });

  res.json({ ok: true, message: 'Пароль успішно змінено.' });
});
