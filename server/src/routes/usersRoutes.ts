import { Router } from 'express';
import { getDb, nowIso, toPlainObject } from '../db/database.js';
import { requireAuth, requireSuperAdmin } from '../middleware/auth.js';
import { hashPassword } from '../security/password.js';
import { logAudit } from '../services/auditService.js';
import { cleanText, getParam } from '../services/searchText.js';
import type { AdminRole, AdminRow, AdminUserDto } from '../types.js';

export const usersRoutes = Router();

usersRoutes.use(requireAuth);
usersRoutes.use(requireSuperAdmin);

function toAdminUserDto(row: Omit<AdminRow, 'password_hash'>): AdminUserDto {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    isActive: row.is_active === 1,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
  };
}

usersRoutes.get('/', (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT id, username, full_name, role, is_active, last_login_at, created_at FROM admins ORDER BY id ASC'
    )
    .all() as unknown as Array<Omit<AdminRow, 'password_hash'>>;

  res.json({
    items: rows.map((r) => toAdminUserDto(toPlainObject(r))),
  });
});

usersRoutes.post('/', (req, res) => {
  const body = (req.body ?? {}) as {
    username?: unknown;
    fullName?: unknown;
    role?: unknown;
    password?: unknown;
  };

  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const fullName = cleanText(body.fullName);
  const password = typeof body.password === 'string' ? body.password : '';
  const role: AdminRole =
    body.role === 'superadmin' || body.role === 'moderator' ? body.role : 'moderator';

  if (!username || !/^[a-z0-9._-]{3,40}$/.test(username)) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Логін має містити 3–40 латинських літер, цифр або символів . _ -',
    });
    return;
  }

  if (!fullName) {
    res.status(400).json({ error: 'Bad Request', message: 'Вкажіть ПІБ адміністратора.' });
    return;
  }

  if (password.length < 10) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Пароль повинен містити щонайменше 10 символів.',
    });
    return;
  }

  const db = getDb();
  const exists = db
    .prepare('SELECT id FROM admins WHERE username = ? LIMIT 1')
    .get(username) as unknown as { id: number } | undefined;

  if (exists) {
    res.status(409).json({
      error: 'Conflict',
      message: `Адміністратор з логіном "${username}" вже існує.`,
    });
    return;
  }

  const hash = hashPassword(password);
  const now = nowIso();
  const result = db
    .prepare(
      `INSERT INTO admins (username, full_name, role, password_hash, is_active, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`
    )
    .run(username, fullName, role, hash, now);

  const newId = Number(result.lastInsertRowid);
  const created = toPlainObject(
    db
      .prepare(
        'SELECT id, username, full_name, role, is_active, last_login_at, created_at FROM admins WHERE id = ? LIMIT 1'
      )
      .get(newId) as unknown as Omit<AdminRow, 'password_hash'>
  );

  logAudit({
    action: 'admin_manage',
    entityType: 'admin',
    entityId: newId,
    details: { operation: 'create', username, fullName, role },
    req,
  });

  res.status(201).json({ user: toAdminUserDto(created) });
});

usersRoutes.patch('/:id', (req, res) => {
  const userId = Number.parseInt(getParam(req.params.id), 10);
  if (!Number.isInteger(userId) || userId <= 0) {
    res.status(400).json({ error: 'Bad Request', message: 'Некоректний ID користувача.' });
    return;
  }

  const db = getDb();
  const existingRaw = db
    .prepare(
      'SELECT id, username, full_name, role, is_active, last_login_at, created_at FROM admins WHERE id = ? LIMIT 1'
    )
    .get(userId) as unknown as Omit<AdminRow, 'password_hash'> | undefined;

  if (!existingRaw) {
    res.status(404).json({ error: 'Not Found', message: 'Адміністратора не знайдено.' });
    return;
  }
  const existing = toPlainObject(existingRaw);

  const body = (req.body ?? {}) as {
    fullName?: unknown;
    role?: unknown;
    isActive?: unknown;
    password?: unknown;
  };

  const nextFullName =
    body.fullName !== undefined ? cleanText(body.fullName) : existing.full_name;
  if (!nextFullName) {
    res.status(400).json({ error: 'Bad Request', message: 'ПІБ не може бути порожнім.' });
    return;
  }

  const nextRole: AdminRole =
    body.role === 'superadmin' || body.role === 'moderator' ? body.role : existing.role;
  const nextIsActive =
    typeof body.isActive === 'boolean' ? (body.isActive ? 1 : 0) : existing.is_active;

  if (userId === req.admin!.id && (nextIsActive === 0 || nextRole !== 'superadmin')) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Не можна деактивувати власний обліковий запис або знизити свою роль.',
    });
    return;
  }

  let newPasswordHash: string | null = null;
  if (typeof body.password === 'string' && body.password.length > 0) {
    if (body.password.length < 10) {
      res.status(400).json({
        error: 'Bad Request',
        message: 'Пароль повинен містити щонайменше 10 символів.',
      });
      return;
    }
    newPasswordHash = hashPassword(body.password);
  }

  if (newPasswordHash) {
    db.prepare(
      'UPDATE admins SET full_name = ?, role = ?, is_active = ?, password_hash = ? WHERE id = ?'
    ).run(nextFullName, nextRole, nextIsActive, newPasswordHash, userId);
  } else {
    db.prepare('UPDATE admins SET full_name = ?, role = ?, is_active = ? WHERE id = ?').run(
      nextFullName,
      nextRole,
      nextIsActive,
      userId
    );
  }

  const updated = toPlainObject(
    db
      .prepare(
        'SELECT id, username, full_name, role, is_active, last_login_at, created_at FROM admins WHERE id = ? LIMIT 1'
      )
      .get(userId) as unknown as Omit<AdminRow, 'password_hash'>
  );

  logAudit({
    action: 'admin_manage',
    entityType: 'admin',
    entityId: userId,
    details: {
      operation: 'update',
      username: existing.username,
      passwordReset: Boolean(newPasswordHash),
      before: { fullName: existing.full_name, role: existing.role, isActive: existing.is_active === 1 },
      after: { fullName: nextFullName, role: nextRole, isActive: nextIsActive === 1 },
    },
    req,
  });

  res.json({ user: toAdminUserDto(updated) });
});
