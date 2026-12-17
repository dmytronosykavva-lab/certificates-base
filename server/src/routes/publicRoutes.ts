import { Router } from 'express';
import { getDb, toPlainObject } from '../db/database.js';
import { escapeLike, getParam, toPublicDto } from '../services/searchText.js';
import type { CertificateRow } from '../types.js';

export const publicRoutes = Router();

publicRoutes.get('/health', (_req, res) => {
  try {
    const db = getDb();
    const row = db
      .prepare(
        "SELECT COUNT(*) AS publishedCertificates FROM certificates WHERE status = 'published' AND deleted_at IS NULL"
      )
      .get() as unknown as { publishedCertificates: number };

    const batchesRow = db
      .prepare("SELECT COUNT(*) AS publishedBatches FROM import_batches WHERE status = 'published'")
      .get() as unknown as { publishedBatches: number };

    res.json({
      status: 'ok',
      database: 'connected',
      driver: 'node:sqlite',
      publishedCertificates: toPlainObject(row).publishedCertificates,
      publishedBatches: toPlainObject(batchesRow).publishedBatches,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(503).json({
      status: 'error',
      database: 'unavailable',
      message: error instanceof Error ? error.message : 'Database check failed',
    });
  }
});

publicRoutes.get('/certificates', (req, res) => {
  const db = getDb();
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const year = typeof req.query.year === 'string' ? req.query.year.trim() : '';
  const department =
    typeof req.query.department === 'string' ? req.query.department.trim() : '';
  const period = typeof req.query.period === 'string' ? req.query.period.trim() : '';

  const pageNum = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limitNum = Math.min(
    200,
    Math.max(1, Number.parseInt(String(req.query.limit ?? '30'), 10) || 30)
  );
  const offset = (pageNum - 1) * limitNum;

  const whereClauses: string[] = ["status = 'published'", 'deleted_at IS NULL'];
  const params: Array<string | number> = [];

  if (q) {
    const escaped = `%${escapeLike(q.toLocaleLowerCase('uk-UA'))}%`;
    whereClauses.push("search_text LIKE ? ESCAPE '\\'");
    params.push(escaped);
  }
  if (year) {
    whereClauses.push('year = ?');
    params.push(year);
  }
  if (department) {
    whereClauses.push('(u_lower(department) = u_lower(?) OR u_lower(faculty_group) = u_lower(?))');
    params.push(department, department);
  }
  if (period) {
    whereClauses.push('(period = ? OR issue_date = ?)');
    params.push(period, period);
  }

  const whereSql = whereClauses.join(' AND ');

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM certificates WHERE ${whereSql}`)
    .get(...params) as unknown as { total: number };
  const total = toPlainObject(totalRow).total;

  const rows = db
    .prepare(
      `SELECT * FROM certificates
       WHERE ${whereSql}
       ORDER BY CASE WHEN source_type = 'structured' THEN 0 ELSE 1 END, year DESC, full_name ASC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limitNum, offset) as unknown as CertificateRow[];

  const yearsRows = db
    .prepare(
      "SELECT DISTINCT year FROM certificates WHERE status = 'published' AND deleted_at IS NULL AND year != '' ORDER BY year DESC"
    )
    .all() as unknown as Array<{ year: string }>;

  const deptRows = db
    .prepare(
      "SELECT DISTINCT department FROM certificates WHERE status = 'published' AND deleted_at IS NULL AND department != '' ORDER BY department ASC"
    )
    .all() as unknown as Array<{ department: string }>;

  const periodRows = db
    .prepare(
      "SELECT DISTINCT period FROM certificates WHERE status = 'published' AND deleted_at IS NULL AND period != '' ORDER BY period ASC"
    )
    .all() as unknown as Array<{ period: string }>;

  res.json({
    items: rows.map((r) => toPublicDto(toPlainObject(r))),
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
    },
    meta: {
      years: yearsRows.map((r) => toPlainObject(r).year),
      departments: deptRows.map((r) => toPlainObject(r).department),
      periods: periodRows.map((r) => toPlainObject(r).period),
    },
  });
});

publicRoutes.get('/certificates/:id', (req, res) => {
  const id = getParam(req.params.id).trim();
  if (!id) {
    res.status(400).json({ error: 'Bad Request', message: 'Не вказано ID документа.' });
    return;
  }

  const db = getDb();
  const row = db
    .prepare(
      "SELECT * FROM certificates WHERE id = ? AND status = 'published' AND deleted_at IS NULL LIMIT 1"
    )
    .get(id) as unknown as CertificateRow | undefined;

  if (!row) {
    res.status(404).json({
      error: 'Not Found',
      message: 'Документ не знайдено або його знято з публікації.',
    });
    return;
  }

  res.json({ item: toPublicDto(toPlainObject(row)) });
});
