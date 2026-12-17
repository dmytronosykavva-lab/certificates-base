import { Router } from 'express';
import { getDb, toPlainObject } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';

export const statsRoutes = Router();

statsRoutes.use(requireAuth);

statsRoutes.get('/', (_req, res) => {
  const db = getDb();

  const statusCounts = db
    .prepare(
      `SELECT
         COUNT(*) FILTER (WHERE deleted_at IS NULL) AS totalActive,
         COUNT(*) FILTER (WHERE status = 'published' AND deleted_at IS NULL) AS published,
         COUNT(*) FILTER (WHERE status = 'draft' AND deleted_at IS NULL) AS draft,
         COUNT(*) FILTER (WHERE status = 'archived' AND deleted_at IS NULL) AS archived,
         COUNT(*) FILTER (WHERE deleted_at IS NOT NULL) AS trash
       FROM certificates`
    )
    .get() as unknown as {
    totalActive: number;
    published: number;
    draft: number;
    archived: number;
    trash: number;
  };

  const batchCounts = db
    .prepare(
      `SELECT
         COUNT(*) AS totalBatches,
         COUNT(*) FILTER (WHERE status = 'published') AS publishedBatches,
         COUNT(*) FILTER (WHERE status = 'draft') AS draftBatches,
         COUNT(*) FILTER (WHERE status = 'archived') AS archivedBatches
       FROM import_batches`
    )
    .get() as unknown as {
    totalBatches: number;
    publishedBatches: number;
    draftBatches: number;
    archivedBatches: number;
  };

  const duplicateRow = db
    .prepare(
      `SELECT COALESCE(SUM(cnt - 1), 0) AS potentialDuplicates
       FROM (
         SELECT COUNT(*) AS cnt
         FROM certificates
         WHERE deleted_at IS NULL
           AND registration_number != ''
           AND u_lower(registration_number) NOT IN ('подяка', 'б/н', '-', '—')
         GROUP BY u_lower(registration_number), u_lower(full_name)
         HAVING COUNT(*) > 1
       )`
    )
    .get() as unknown as { potentialDuplicates: number };

  const byYear = db
    .prepare(
      `SELECT year, COUNT(*) AS count
       FROM certificates
       WHERE deleted_at IS NULL
       GROUP BY year
       ORDER BY year DESC`
    )
    .all() as unknown as Array<{ year: string; count: number }>;

  const byDepartment = db
    .prepare(
      `SELECT
         CASE WHEN department = '' THEN 'Не вказано' ELSE department END AS department,
         COUNT(*) AS count
       FROM certificates
       WHERE deleted_at IS NULL
       GROUP BY CASE WHEN department = '' THEN 'Не вказано' ELSE department END
       ORDER BY count DESC
       LIMIT 15`
    )
    .all() as unknown as Array<{ department: string; count: number }>;

  const recentImports = db
    .prepare(
      `SELECT b.*, a.username AS uploaded_by_username
       FROM import_batches b
       LEFT JOIN admins a ON a.id = b.uploaded_by
       ORDER BY b.created_at DESC
       LIMIT 10`
    )
    .all() as unknown as Array<Record<string, unknown>>;

  res.json({
    counts: {
      ...toPlainObject(statusCounts),
      ...toPlainObject(batchCounts),
      potentialDuplicates: toPlainObject(duplicateRow).potentialDuplicates,
    },
    byYear: byYear.map((r) => toPlainObject(r)),
    byDepartment: byDepartment.map((r) => toPlainObject(r)),
    recentImports: recentImports.map((r) => toPlainObject(r)),
  });
});
