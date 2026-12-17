import type { Request } from 'express';
import { getDb, nowIso } from '../db/database.js';
import type { AuditAction } from '../types.js';

export interface AuditLogInput {
  adminId?: number | null;
  adminUsername?: string;
  action: AuditAction;
  entityType: string;
  entityId?: string | number | null;
  details?: unknown;
  req?: Request;
}

export function extractClientIp(req?: Request): string {
  if (!req) return 'cli';
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function logAudit(input: AuditLogInput): void {
  try {
    const db = getDb();
    const adminId = input.adminId ?? input.req?.admin?.id ?? null;
    const adminUsername =
      input.adminUsername ?? input.req?.admin?.username ?? 'anonymous';
    const entityId =
      input.entityId !== undefined && input.entityId !== null
        ? String(input.entityId)
        : null;
    const detailsJson =
      input.details !== undefined ? JSON.stringify(input.details) : null;
    const ipAddress = extractClientIp(input.req);
    const userAgent = input.req
      ? String(input.req.headers['user-agent'] ?? '').slice(0, 500)
      : 'cli';

    db.prepare(
      `INSERT INTO audit_logs (
        admin_id, admin_username, action, entity_type, entity_id,
        details_json, ip_address, user_agent, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      adminId,
      adminUsername,
      input.action,
      input.entityType,
      entityId,
      detailsJson,
      ipAddress,
      userAgent,
      nowIso()
    );
  } catch (err) {
    console.error('[audit] Failed to record audit log:', err);
  }
}
