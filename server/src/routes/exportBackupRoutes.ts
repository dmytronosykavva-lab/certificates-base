import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backup } from 'node:sqlite';
import { Router } from 'express';
import { getDb, toPlainObject } from '../db/database.js';
import { requireAuth, requireSuperAdmin } from '../middleware/auth.js';
import { logAudit } from '../services/auditService.js';
import { buildCertificatesWorkbookBuffer } from '../services/excelExporter.js';
import type { CertificateRow } from '../types.js';
import { buildAdminRecordsFilter } from './recordsRoutes.js';

export const exportBackupRoutes = Router();

exportBackupRoutes.use(requireAuth);

exportBackupRoutes.get('/export', (req, res) => {
  const db = getDb();
  const { whereSql, params } = buildAdminRecordsFilter(
    req.query as Record<string, unknown>
  );

  const rows = db
    .prepare(
      `SELECT * FROM certificates
       WHERE ${whereSql}
       ORDER BY year DESC, full_name ASC`
    )
    .all(...params) as unknown as CertificateRow[];

  const buffer = buildCertificatesWorkbookBuffer(rows.map((r) => toPlainObject(r)));
  const stamp = new Date().toISOString().slice(0, 10);

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="karazin-registry-export-${stamp}.xlsx"`
  );
  res.send(buffer);
});

exportBackupRoutes.get('/backup', requireSuperAdmin, async (req, res, next) => {
  const format = req.query.format === 'json' ? 'json' : 'sqlite';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  try {
    const db = getDb();

    if (format === 'json') {
      const admins = db
        .prepare(
          'SELECT id, username, full_name, role, is_active, last_login_at, created_at FROM admins ORDER BY id ASC'
        )
        .all() as unknown as Array<Record<string, unknown>>;
      const batches = db
        .prepare('SELECT * FROM import_batches ORDER BY id ASC')
        .all() as unknown as Array<Record<string, unknown>>;
      const certificates = db
        .prepare('SELECT * FROM certificates ORDER BY created_at ASC')
        .all() as unknown as Array<Record<string, unknown>>;
      const auditLogs = db
        .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 5000')
        .all() as unknown as Array<Record<string, unknown>>;

      const payload = {
        exportedAt: new Date().toISOString(),
        driver: 'node:sqlite',
        admins: admins.map((r) => toPlainObject(r)),
        importBatches: batches.map((r) => toPlainObject(r)),
        certificates: certificates.map((r) => toPlainObject(r)),
        auditLogs: auditLogs.map((r) => toPlainObject(r)),
      };

      logAudit({
        action: 'backup_download',
        entityType: 'database',
        details: { format: 'json', certificatesCount: certificates.length },
        req,
      });

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="karazin-registry-backup-${stamp}.json"`
      );
      res.send(JSON.stringify(payload, null, 2));
      return;
    }

    const tempBackupPath = path.join(
      os.tmpdir(),
      `karazin-registry-backup-${stamp}-${process.pid}.sqlite`
    );

    await backup(db, tempBackupPath);
    const buffer = await fs.promises.readFile(tempBackupPath);
    await fs.promises.unlink(tempBackupPath).catch(() => undefined);

    logAudit({
      action: 'backup_download',
      entityType: 'database',
      details: { format: 'sqlite', bytes: buffer.length },
      req,
    });

    res.setHeader('Content-Type', 'application/vnd.sqlite3');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="karazin-registry-backup-${stamp}.sqlite"`
    );
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});
