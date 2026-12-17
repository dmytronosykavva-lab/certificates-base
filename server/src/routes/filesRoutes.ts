import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { getDb, nowIso, toPlainObject, withTransaction } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errorHandler.js';
import { logAudit } from '../services/auditService.js';
import { buildCertificatesWorkbookBuffer } from '../services/excelExporter.js';
import { isValidExcelBuffer, parseExcelBuffer } from '../services/excelParser.js';
import { buildDupKey, buildSearchText, cleanText, getParam } from '../services/searchText.js';
import type {
  CertificateRow,
  DocumentType,
  ImportBatchRow,
  PublishStatus,
} from '../types.js';

export const filesRoutes = Router();

filesRoutes.use(requireAuth);

const ALLOWED_EXTENSIONS = ['.xlsx', '.xls'];
const ALLOWED_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/octet-stream',
]);

function normalizeUploadedFilename(originalname: string): string {
  // Handle common Multer latin1 -> utf8 encoding quirk for Cyrillic filenames
  if (/Ð|Ñ/.test(originalname)) {
    try {
      const decoded = Buffer.from(originalname, 'latin1').toString('utf8');
      if (!decoded.includes('\uFFFD')) {
        return decoded;
      }
    } catch {
      // ignore decoding fallback
    }
  }
  return originalname;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const cleanName = normalizeUploadedFilename(file.originalname).toLowerCase();
    const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => cleanName.endsWith(ext));
    if (!hasAllowedExt) {
      cb(new HttpError(400, 'Дозволено завантажувати лише файли формату .xlsx або .xls.'));
      return;
    }
    if (file.mimetype && !ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new HttpError(400, `Неприпустимий MIME-тип файлу: ${file.mimetype}`));
      return;
    }
    cb(null, true);
  },
});

const VALID_STATUSES = new Set<PublishStatus>(['published', 'draft', 'archived']);
const VALID_DOC_TYPES = new Set<DocumentType>([
  'certificate',
  'internship',
  'acknowledgement',
  'other',
]);

filesRoutes.post('/preview', upload.single('file'), (req, res) => {
  if (!req.file) {
    throw new HttpError(400, 'Файл не передано. Оберіть .xlsx або .xls таблицю.');
  }

  const originalFilename = normalizeUploadedFilename(req.file.originalname);
  if (!isValidExcelBuffer(req.file.buffer, originalFilename)) {
    throw new HttpError(
      400,
      'Вміст файлу не відповідає дійсному формату Excel (.xlsx / .xls).'
    );
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const fallbackDepartment =
    typeof body.department === 'string' ? cleanText(body.department) : '';
  const fallbackYear = typeof body.year === 'string' ? cleanText(body.year) : '';
  const fallbackProgram =
    typeof body.programTitle === 'string' ? cleanText(body.programTitle) : '';

  const result = parseExcelBuffer(req.file.buffer, {
    originalFilename,
    fallbackDepartment,
    fallbackYear,
    fallbackProgram,
    checkDbDuplicates: true,
  });

  res.json({
    originalFilename,
    fileSizeBytes: req.file.size,
    sheetsProcessed: result.sheetsProcessed,
    detectedDepartment: result.detectedDepartment,
    detectedYear: result.detectedYear,
    totalRows: result.rows.length,
    duplicatesCount: result.duplicatesCount,
    warnings: result.warnings,
    rows: result.rows,
  });
});

interface CommitRowInput {
  documentType?: unknown;
  registrationNumber?: unknown;
  rawRegistrationNumber?: unknown;
  fullName?: unknown;
  programTitle?: unknown;
  department?: unknown;
  facultyGroup?: unknown;
  targetAudience?: unknown;
  hours?: unknown;
  ects?: unknown;
  volumeDisplay?: unknown;
  deliveryForm?: unknown;
  issueDate?: unknown;
  period?: unknown;
  year?: unknown;
  signedBy?: unknown;
  notes?: unknown;
}

filesRoutes.post('/commit', (req, res) => {
  const body = (req.body ?? {}) as {
    originalFilename?: unknown;
    department?: unknown;
    year?: unknown;
    status?: unknown;
    notes?: unknown;
    rows?: unknown;
  };

  const originalFilename =
    typeof body.originalFilename === 'string' ? cleanText(body.originalFilename) : '';
  if (!originalFilename) {
    res.status(400).json({ error: 'Bad Request', message: 'Не вказано назву файлу.' });
    return;
  }

  if (!Array.isArray(body.rows) || body.rows.length === 0) {
    res.status(400).json({
      error: 'Bad Request',
      message: 'Передайте непорожній масив рядків для імпорту.',
    });
    return;
  }

  const batchStatus: PublishStatus =
    typeof body.status === 'string' && VALID_STATUSES.has(body.status as PublishStatus)
      ? (body.status as PublishStatus)
      : 'published';
  const batchDept = typeof body.department === 'string' ? cleanText(body.department) : '';
  const batchYear = typeof body.year === 'string' ? cleanText(body.year) : '';
  const batchNotes = typeof body.notes === 'string' ? cleanText(body.notes) : '';

  const db = getDb();
  const insertedIds: string[] = [];

  const batchId = withTransaction(() => {
    const now = nowIso();
    const batchRes = db
      .prepare(
        `INSERT INTO import_batches (
          original_filename, stored_filename, department, year,
          records_count, status, uploaded_by, notes, created_at, updated_at
        ) VALUES (?, '', ?, ?, 0, ?, ?, ?, ?, ?)`
      )
      .run(
        originalFilename,
        batchDept,
        batchYear,
        batchStatus,
        req.admin!.id,
        batchNotes,
        now,
        now
      );

    const newBatchId = Number(batchRes.lastInsertRowid);
    const insertStmt = db.prepare(`
      INSERT INTO certificates (
        id, batch_id, source_type, document_type,
        registration_number, raw_registration_number, full_name,
        program_title, department, faculty_group, target_audience,
        hours, ects, volume_display, delivery_form,
        issue_date, period, year, signed_by, notes,
        status, search_text, dup_key, created_at, updated_at, deleted_at
      ) VALUES (
        ?, ?, 'excel', ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, NULL
      )
    `);

    for (const rawItem of body.rows as CommitRowInput[]) {
      const fullName = cleanText(rawItem.fullName);
      if (!fullName) continue;

      const docType: DocumentType =
        typeof rawItem.documentType === 'string' &&
        VALID_DOC_TYPES.has(rawItem.documentType as DocumentType)
          ? (rawItem.documentType as DocumentType)
          : 'certificate';
      const registrationNumber = cleanText(rawItem.registrationNumber);
      const rawRegistrationNumber =
        cleanText(rawItem.rawRegistrationNumber) || registrationNumber;
      const programTitle = cleanText(rawItem.programTitle);
      const department = cleanText(rawItem.department) || batchDept;
      const facultyGroup = cleanText(rawItem.facultyGroup) || department;
      const targetAudience = cleanText(rawItem.targetAudience);
      const hours =
        typeof rawItem.hours === 'number' && Number.isFinite(rawItem.hours)
          ? rawItem.hours
          : null;
      const ects =
        typeof rawItem.ects === 'number' && Number.isFinite(rawItem.ects)
          ? rawItem.ects
          : null;
      const volumeDisplay = cleanText(rawItem.volumeDisplay);
      const deliveryForm = cleanText(rawItem.deliveryForm);
      const issueDate = cleanText(rawItem.issueDate);
      const period = cleanText(rawItem.period);
      const year = cleanText(rawItem.year) || batchYear || 'Не вказано';
      const signedBy = cleanText(rawItem.signedBy);
      const notes = cleanText(rawItem.notes);

      const id = crypto.randomUUID();
      const searchText = buildSearchText({
        fullName,
        registrationNumber,
        rawRegistrationNumber,
        programTitle,
        department,
        facultyGroup,
        targetAudience,
        volumeDisplay,
        deliveryForm,
        issueDate,
        period,
        year,
        signedBy,
        notes,
        documentType: docType,
      });

      const dupKey = buildDupKey(registrationNumber, fullName);

      insertStmt.run(
        id,
        newBatchId,
        docType,
        registrationNumber,
        rawRegistrationNumber,
        fullName,
        programTitle,
        department,
        facultyGroup,
        targetAudience,
        hours,
        ects,
        volumeDisplay,
        deliveryForm,
        issueDate,
        period,
        year,
        signedBy,
        notes,
        batchStatus,
        searchText,
        dupKey,
        now,
        now
      );
      insertedIds.push(id);
    }

    if (insertedIds.length === 0) {
      throw new HttpError(400, 'Жодного валідного запису з ПІБ не знайдено для збереження.');
    }

    db.prepare('UPDATE import_batches SET records_count = ?, updated_at = ? WHERE id = ?').run(
      insertedIds.length,
      now,
      newBatchId
    );

    return newBatchId;
  });

  logAudit({
    action: 'file_import',
    entityType: 'import_batch',
    entityId: batchId,
    details: {
      originalFilename,
      recordsImported: insertedIds.length,
      status: batchStatus,
      department: batchDept,
      year: batchYear,
    },
    req,
  });

  const createdBatch = db
    .prepare('SELECT * FROM import_batches WHERE id = ? LIMIT 1')
    .get(batchId) as unknown as ImportBatchRow;

  res.status(201).json({
    batch: toPlainObject(createdBatch),
    recordsImported: insertedIds.length,
  });
});

filesRoutes.get('/', (req, res) => {
  const db = getDb();
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const year = typeof req.query.year === 'string' ? req.query.year.trim() : '';
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  const where: string[] = [];
  const params: string[] = [];

  if (status && VALID_STATUSES.has(status as PublishStatus)) {
    where.push('b.status = ?');
    params.push(status);
  }
  if (year) {
    where.push('b.year = ?');
    params.push(year);
  }
  if (q) {
    const like = `%${q.toLocaleLowerCase('uk-UA')}%`;
    where.push('(u_lower(b.original_filename) LIKE ? OR u_lower(b.department) LIKE ?)');
    params.push(like, like);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT
         b.*,
         a.username AS uploaded_by_username,
         (SELECT COUNT(*) FROM certificates c WHERE c.batch_id = b.id AND c.deleted_at IS NULL) AS active_records_count
       FROM import_batches b
       LEFT JOIN admins a ON a.id = b.uploaded_by
       ${whereSql}
       ORDER BY b.created_at DESC`
    )
    .all(...params) as unknown as Array<Record<string, unknown>>;

  res.json({
    items: rows.map((r) => toPlainObject(r)),
  });
});

filesRoutes.patch('/:id', (req, res) => {
  const batchId = Number.parseInt(getParam(req.params.id), 10);
  if (!Number.isInteger(batchId) || batchId <= 0) {
    res.status(400).json({ error: 'Bad Request', message: 'Некоректний ID пакета імпорту.' });
    return;
  }

  const db = getDb();
  const existingRaw = db
    .prepare('SELECT * FROM import_batches WHERE id = ? LIMIT 1')
    .get(batchId) as unknown as ImportBatchRow | undefined;

  if (!existingRaw) {
    res.status(404).json({ error: 'Not Found', message: 'Пакет імпорту не знайдено.' });
    return;
  }
  const existing = toPlainObject(existingRaw);

  const body = (req.body ?? {}) as {
    originalFilename?: unknown;
    department?: unknown;
    year?: unknown;
    status?: unknown;
    notes?: unknown;
    propagateStatus?: unknown;
  };

  const nextFilename =
    typeof body.originalFilename === 'string' && cleanText(body.originalFilename)
      ? cleanText(body.originalFilename)
      : existing.original_filename;
  const nextDepartment =
    typeof body.department === 'string' ? cleanText(body.department) : existing.department;
  const nextYear = typeof body.year === 'string' ? cleanText(body.year) : existing.year;
  const nextNotes = typeof body.notes === 'string' ? cleanText(body.notes) : existing.notes;
  const nextStatus: PublishStatus =
    typeof body.status === 'string' && VALID_STATUSES.has(body.status as PublishStatus)
      ? (body.status as PublishStatus)
      : existing.status;

  if (typeof body.status === 'string' && !VALID_STATUSES.has(body.status as PublishStatus)) {
    res.status(400).json({ error: 'Bad Request', message: 'Некоректний статус пакета.' });
    return;
  }

  const shouldPropagate = body.propagateStatus !== false && nextStatus !== existing.status;
  const now = nowIso();

  withTransaction(() => {
    db.prepare(
      `UPDATE import_batches
       SET original_filename = ?, department = ?, year = ?, status = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextFilename, nextDepartment, nextYear, nextStatus, nextNotes, now, batchId);

    if (shouldPropagate) {
      db.prepare(
        `UPDATE certificates
         SET status = ?, updated_at = ?
         WHERE batch_id = ? AND deleted_at IS NULL`
      ).run(nextStatus, now, batchId);
    }
  });

  const updated = toPlainObject(
    db.prepare('SELECT * FROM import_batches WHERE id = ? LIMIT 1').get(batchId) as unknown as ImportBatchRow
  );

  logAudit({
    action: 'file_update',
    entityType: 'import_batch',
    entityId: batchId,
    details: { before: existing, after: updated, propagatedStatus: shouldPropagate },
    req,
  });

  res.json({ batch: updated });
});

filesRoutes.get('/:id/export', (req, res) => {
  const batchId = Number.parseInt(getParam(req.params.id), 10);
  if (!Number.isInteger(batchId) || batchId <= 0) {
    res.status(400).json({ error: 'Bad Request', message: 'Некоректний ID пакета імпорту.' });
    return;
  }

  const db = getDb();
  const batch = db
    .prepare('SELECT * FROM import_batches WHERE id = ? LIMIT 1')
    .get(batchId) as unknown as ImportBatchRow | undefined;

  if (!batch) {
    res.status(404).json({ error: 'Not Found', message: 'Пакет імпорту не знайдено.' });
    return;
  }

  const records = db
    .prepare('SELECT * FROM certificates WHERE batch_id = ? AND deleted_at IS NULL ORDER BY full_name ASC')
    .all(batchId) as unknown as CertificateRow[];

  const buffer = buildCertificatesWorkbookBuffer(records.map((r) => toPlainObject(r)));
  const safeBaseName = toPlainObject(batch).original_filename.replace(/\.[^/.]+$/, '');
  const encodedFileName = encodeURIComponent(`${safeBaseName}-export.xlsx`);

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="export-${batchId}.xlsx"; filename*=UTF-8''${encodedFileName}`
  );
  res.send(buffer);
});

filesRoutes.delete('/:id', (req, res) => {
  const batchId = Number.parseInt(getParam(req.params.id), 10);
  if (!Number.isInteger(batchId) || batchId <= 0) {
    res.status(400).json({ error: 'Bad Request', message: 'Некоректний ID пакета імпорту.' });
    return;
  }

  const permanent = req.query.permanent === 'true';
  if (permanent && req.admin?.role !== 'superadmin') {
    res.status(403).json({
      error: 'Forbidden',
      message: 'Повне видалення пакета доступне лише суперадміністратору.',
    });
    return;
  }

  const db = getDb();
  const existingRaw = db
    .prepare('SELECT * FROM import_batches WHERE id = ? LIMIT 1')
    .get(batchId) as unknown as ImportBatchRow | undefined;

  if (!existingRaw) {
    res.status(404).json({ error: 'Not Found', message: 'Пакет імпорту не знайдено.' });
    return;
  }
  const existing = toPlainObject(existingRaw);
  const now = nowIso();

  const affectedRecords = withTransaction(() => {
    if (permanent) {
      const certRes = db.prepare('DELETE FROM certificates WHERE batch_id = ?').run(batchId);
      db.prepare('DELETE FROM import_batches WHERE id = ?').run(batchId);
      return Number(certRes.changes);
    } else {
      const certRes = db
        .prepare(
          'UPDATE certificates SET deleted_at = ?, updated_at = ? WHERE batch_id = ? AND deleted_at IS NULL'
        )
        .run(now, now, batchId);
      db.prepare("UPDATE import_batches SET status = 'archived', updated_at = ? WHERE id = ?").run(
        now,
        batchId
      );
      return Number(certRes.changes);
    }
  });

  logAudit({
    action: 'file_delete',
    entityType: 'import_batch',
    entityId: batchId,
    details: {
      mode: permanent ? 'permanent' : 'soft_rollback',
      originalFilename: existing.original_filename,
      affectedRecords,
    },
    req,
  });

  res.json({
    ok: true,
    mode: permanent ? 'permanent' : 'soft',
    affectedRecords,
  });
});
