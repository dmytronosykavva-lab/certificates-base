import { Router } from 'express';
import { getDb, toPlainObject } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import type { AuditLogRow } from '../types.js';

export const auditRoutes = Router();

auditRoutes.use(requireAuth);

auditRoutes.get('/', (req, res) => {
  const db = getDb();
  const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
  const username = typeof req.query.username === 'string' ? req.query.username.trim() : '';
  const adminId =
    typeof req.query.adminId === 'string' ? Number.parseInt(req.query.adminId, 10) : NaN;
  const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
  const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';

  const pageNum = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limitNum = Math.min(
    200,
    Math.max(1, Number.parseInt(String(req.query.limit ?? '50'), 10) || 50)
  );
  const offset = (pageNum - 1) * limitNum;

  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (action) {
    clauses.push('action = ?');
    params.push(action);
  }
  if (username) {
    clauses.push('u_lower(admin_username) = u_lower(?)');
    params.push(username);
  }
  if (Number.isInteger(adminId) && adminId > 0) {
    clauses.push('admin_id = ?');
    params.push(adminId);
  }
  if (from) {
    clauses.push('created_at >= ?');
    params.push(from);
  }
  if (to) {
    clauses.push('created_at <= ?');
    params.push(to);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM audit_logs ${whereSql}`)
    .get(...params) as unknown as { total: number };
  const total = toPlainObject(totalRow).total;

  const rows = db
    .prepare(
      `SELECT * FROM audit_logs
       ${whereSql}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limitNum, offset) as unknown as AuditLogRow[];

  res.json({
    items: rows.map((r) => {
      const plain = toPlainObject(r);
      let parsedDetails: unknown = null;
      if (plain.details_json) {
        try {
          parsedDetails = JSON.parse(plain.details_json);
        } catch {
          parsedDetails = plain.details_json;
        }
      }
      return {
        id: plain.id,
        adminId: plain.admin_id,
        adminUsername: plain.admin_username,
        action: plain.action,
        entityType: plain.entity_type,
        entityId: plain.entity_id,
        details: parsedDetails,
        ipAddress: plain.ip_address,
        userAgent: plain.user_agent,
        createdAt: plain.created_at,
      };
    }),
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
    },
  });
});
