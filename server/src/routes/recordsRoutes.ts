import crypto from 'node:crypto';
import { Router } from 'express';
import { getDb, nowIso, toPlainObject, withTransaction } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { logAudit } from '../services/auditService.js';
import {
  buildDupKey,
  buildSearchText,
  cleanText,
  escapeLike,
  getParam,
  toAdminDto,
} from '../services/searchText.js';
import type { CertificateRow, DocumentType, PublishStatus } from '../types.js';

export const recordsRoutes = Router();

recordsRoutes.use(requireAuth);

const VALID_STATUSES = new Set<PublishStatus>(['published', 'draft', 'archived']);
const VALID_DOC_TYPES = new Set<DocumentType>([
  'certificate',
  'internship',
  'acknowledgement',
  'other',
]);

export function buildAdminRecordsFilter(query: Record<string, unknown>): {
  whereSql: string;
  params: Array<string | number>;
} {
  const q = typeof query.q === 'string' ? query.q.trim() : '';
  const status = typeof query.status === 'string' ? query.status.trim() : '';
  const batchId =
    typeof query.batchId === 'string' ? Number.parseInt(query.batchId, 10) : NaN;
  const year = typeof query.year === 'string' ? query.year.trim() : '';
  const department =
    typeof query.department === 'string' ? query.department.trim() : '';
  const duplicatesOnly = query.duplicatesOnly === 'true';
  const trash = query.trash === 'true';

  const clauses: string[] = [trash ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL'];
  const params: Array<string | number> = [];

  if (q) {
    clauses.push("search_text LIKE ? ESCAPE '\\'");
    params.push(`%${escapeLike(q.toLocaleLowerCase('uk-UA'))}%`);
  }
  if (status && VALID_STATUSES.has(status as PublishStatus)) {
    clauses.push('status = ?');
    params.push(status);
  }
  if (Number.isInteger(batchId) && batchId > 0) {
    clauses.push('batch_id = ?');
    params.push(batchId);
  }
  if (year) {
    clauses.push('year = ?');
    params.push(year);
  }
  if (department) {
    clauses.push('(u_lower(department) = u_lower(?) OR u_lower(faculty_group) = u_lower(?))');
    params.push(department, department);
  }
  if (duplicatesOnly && !trash) {
    clauses.push(`
      dup_key != '' AND dup_key IN (
        SELECT dup_key FROM certificates
        WHERE deleted_at IS NULL AND dup_key != ''
        GROUP BY dup_key
        HAVING COUNT(*) > 1
      )
    `);
  }

  return {
    whereSql: clauses.join(' AND '),
    params,
  };
}

recordsRoutes.get('/', (req, res) => {
  const db = getDb();
  const pageNum = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limitNum = Math.min(
    200,
    Math.max(1, Number.parseInt(String(req.query.limit ?? '30'), 10) || 30)
  );
  const offset = (pageNum - 1) * limitNum;

  const { whereSql, params } = buildAdminRecordsFilter(
    req.query as Record<string, unknown>
  );

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM certificates WHERE ${whereSql}`)
    .get(...params) as unknown as { total: number };
  const total = toPlainObject(totalRow).total;

  const rows = db
    .prepare(
      `SELECT *
       FROM certificates
       WHERE ${whereSql}
       ORDER BY updated_at DESC, full_name ASC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limitNum, offset) as unknown as CertificateRow[];

  const plainRows = rows.map((r) => toPlainObject(r));

  // Indexed O(k) duplicate check ONLY for the <= limitNum rows on this page
  const pageDupKeys = Array.from(
    new Set(
      plainRows
        .filter((r) => r.deleted_at === null && r.dup_key && r.dup_key.length > 0)
        .map((r) => r.dup_key as string)
    )
  );

  const duplicateKeySet = new Set<string>();
  if (pageDupKeys.length > 0) {
    const placeholders = pageDupKeys.map(() => '?').join(', ');
    const dupRows = db
      .prepare(
        `SELECT dup_key FROM certificates
         WHERE deleted_at IS NULL AND dup_key IN (${placeholders})
         GROUP BY dup_key
         HAVING COUNT(*) > 1`
      )
      .all(...pageDupKeys) as unknown as Array<{ dup_key: string }>;
    for (const d of dupRows) {
      duplicateKeySet.add(toPlainObject(d).dup_key);
    }
  }

  res.json({
    items: plainRows.map((plain) =>
      toAdminDto(plain, Boolean(plain.dup_key && duplicateKeySet.has(plain.dup_key)))
    ),
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
    },
  });
});

interface RecordBodyInput {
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
  status?: unknown;
}

recordsRoutes.post('/', (req, res) => {
  const body = (req.body ?? {}) as RecordBodyInput;
  const fullName = cleanText(body.fullName);
  if (!fullName) {
    res.status(400).json({ error: 'Bad Request', message: 'Поле ПІБ слухача є обов’язковим.' });
    return;
  }

  const documentType: DocumentType =
    typeof body.documentType === 'string' &&
    VALID_DOC_TYPES.has(body.documentType as DocumentType)
      ? (body.documentType as DocumentType)
      : 'certificate';

  const status: PublishStatus =
    typeof body.status === 'string' && VALID_STATUSES.has(body.status as PublishStatus)
      ? (body.status as PublishStatus)
      : 'published';

  const registrationNumber = cleanText(body.registrationNumber);
  const rawRegistrationNumber =
    cleanText(body.rawRegistrationNumber) || registrationNumber;
  const programTitle = cleanText(body.programTitle);
  const department = cleanText(body.department);
  const facultyGroup = cleanText(body.facultyGroup) || department;
  const targetAudience = cleanText(body.targetAudience);
  const hours =
    typeof body.hours === 'number' && Number.isFinite(body.hours) ? body.hours : null;
  const ects =
    typeof body.ects === 'number' && Number.isFinite(body.ects) ? body.ects : null;
  const volumeDisplay = cleanText(body.volumeDisplay);
  const deliveryForm = cleanText(body.deliveryForm);
  const issueDate = cleanText(body.issueDate);
  const period = cleanText(body.period);
  const year = cleanText(body.year) || 'Не вказано';
  const signedBy = cleanText(body.signedBy);
  const notes = cleanText(body.notes);

  const id = crypto.randomUUID();
  const now = nowIso();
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
    documentType,
  });

  const dupKey = buildDupKey(registrationNumber, fullName);
  const db = getDb();
  db.prepare(
    `INSERT INTO certificates (
      id, batch_id, source_type, document_type,
      registration_number, raw_registration_number, full_name,
      program_title, department, faculty_group, target_audience,
      hours, ects, volume_display, delivery_form,
      issue_date, period, year, signed_by, notes,
      status, search_text, dup_key, created_at, updated_at, deleted_at
    ) VALUES (
      ?, NULL, 'manual', ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, NULL
    )`
  ).run(
    id,
    documentType,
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
    status,
    searchText,
    dupKey,
    now,
    now
  );

  const created = toPlainObject(
    db.prepare('SELECT * FROM certificates WHERE id = ? LIMIT 1').get(id) as unknown as CertificateRow
  );

  logAudit({
    action: 'record_create',
    entityType: 'certificate',
    entityId: id,
    details: { fullName, registrationNumber, department, year, status },
    req,
  });

  res.status(201).json({ item: toAdminDto(created) });
});

recordsRoutes.patch('/:id', (req, res) => {
  const id = getParam(req.params.id).trim();
  const db = getDb();
  const existingRaw = db
    .prepare('SELECT * FROM certificates WHERE id = ? LIMIT 1')
    .get(id) as unknown as CertificateRow | undefined;

  if (!existingRaw) {
    res.status(404).json({ error: 'Not Found', message: 'Запис не знайдено.' });
    return;
  }
  const existing = toPlainObject(existingRaw);
  const body = (req.body ?? {}) as RecordBodyInput;

  const fullName =
    body.fullName !== undefined ? cleanText(body.fullName) : existing.full_name;
  if (!fullName) {
    res.status(400).json({ error: 'Bad Request', message: 'ПІБ не може бути порожнім.' });
    return;
  }

  const documentType: DocumentType =
    typeof body.documentType === 'string' &&
    VALID_DOC_TYPES.has(body.documentType as DocumentType)
      ? (body.documentType as DocumentType)
      : existing.document_type;

  const status: PublishStatus =
    typeof body.status === 'string' && VALID_STATUSES.has(body.status as PublishStatus)
      ? (body.status as PublishStatus)
      : existing.status;

  if (typeof body.status === 'string' && !VALID_STATUSES.has(body.status as PublishStatus)) {
    res.status(400).json({ error: 'Bad Request', message: 'Некоректний статус документа.' });
    return;
  }

  const registrationNumber =
    body.registrationNumber !== undefined
      ? cleanText(body.registrationNumber)
      : existing.registration_number;
  const rawRegistrationNumber =
    body.rawRegistrationNumber !== undefined
      ? cleanText(body.rawRegistrationNumber)
      : existing.raw_registration_number;
  const programTitle =
    body.programTitle !== undefined ? cleanText(body.programTitle) : existing.program_title;
  const department =
    body.department !== undefined ? cleanText(body.department) : existing.department;
  const facultyGroup =
    body.facultyGroup !== undefined ? cleanText(body.facultyGroup) : existing.faculty_group;
  const targetAudience =
    body.targetAudience !== undefined
      ? cleanText(body.targetAudience)
      : existing.target_audience;
  const hours =
    body.hours !== undefined
      ? typeof body.hours === 'number' && Number.isFinite(body.hours)
        ? body.hours
        : null
      : existing.hours;
  const ects =
    body.ects !== undefined
      ? typeof body.ects === 'number' && Number.isFinite(body.ects)
        ? body.ects
        : null
      : existing.ects;
  const volumeDisplay =
    body.volumeDisplay !== undefined ? cleanText(body.volumeDisplay) : existing.volume_display;
  const deliveryForm =
    body.deliveryForm !== undefined ? cleanText(body.deliveryForm) : existing.delivery_form;
  const issueDate =
    body.issueDate !== undefined ? cleanText(body.issueDate) : existing.issue_date;
  const period = body.period !== undefined ? cleanText(body.period) : existing.period;
  const year = body.year !== undefined ? cleanText(body.year) : existing.year;
  const signedBy =
    body.signedBy !== undefined ? cleanText(body.signedBy) : existing.signed_by;
  const notes = body.notes !== undefined ? cleanText(body.notes) : existing.notes;

  const now = nowIso();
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
    documentType,
  });

  const dupKey = buildDupKey(registrationNumber, fullName);

  db.prepare(
    `UPDATE certificates
     SET document_type = ?, registration_number = ?, raw_registration_number = ?,
         full_name = ?, program_title = ?, department = ?, faculty_group = ?,
         target_audience = ?, hours = ?, ects = ?, volume_display = ?,
         delivery_form = ?, issue_date = ?, period = ?, year = ?,
         signed_by = ?, notes = ?, status = ?, search_text = ?, dup_key = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    documentType,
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
    status,
    searchText,
    dupKey,
    now,
    id
  );

  const updated = toPlainObject(
    db.prepare('SELECT * FROM certificates WHERE id = ? LIMIT 1').get(id) as unknown as CertificateRow
  );

  logAudit({
    action: 'record_update',
    entityType: 'certificate',
    entityId: id,
    details: { before: toAdminDto(existing), after: toAdminDto(updated) },
    req,
  });

  res.json({ item: toAdminDto(updated) });
});

recordsRoutes.delete('/:id', (req, res) => {
  const id = getParam(req.params.id).trim();
  const permanent = req.query.permanent === 'true';

  if (permanent && req.admin?.role !== 'superadmin') {
    res.status(403).json({
      error: 'Forbidden',
      message: 'Остаточне видалення з кошика доступне лише суперадміністратору.',
    });
    return;
  }

  const db = getDb();
  const existingRaw = db
    .prepare('SELECT * FROM certificates WHERE id = ? LIMIT 1')
    .get(id) as unknown as CertificateRow | undefined;

  if (!existingRaw) {
    res.status(404).json({ error: 'Not Found', message: 'Запис не знайдено.' });
    return;
  }
  const existing = toPlainObject(existingRaw);

  if (permanent) {
    db.prepare('DELETE FROM certificates WHERE id = ?').run(id);
  } else {
    const now = nowIso();
    db.prepare('UPDATE certificates SET deleted_at = ?, updated_at = ? WHERE id = ?').run(
      now,
      now,
      id
    );
  }

  logAudit({
    action: 'record_delete',
    entityType: 'certificate',
    entityId: id,
    details: {
      mode: permanent ? 'permanent' : 'soft_trash',
      fullName: existing.full_name,
      registrationNumber: existing.registration_number,
    },
    req,
  });

  res.json({ ok: true, mode: permanent ? 'permanent' : 'soft' });
});

recordsRoutes.post('/:id/restore', (req, res) => {
  const id = getParam(req.params.id).trim();
  const db = getDb();
  const existingRaw = db
    .prepare('SELECT * FROM certificates WHERE id = ? LIMIT 1')
    .get(id) as unknown as CertificateRow | undefined;

  if (!existingRaw) {
    res.status(404).json({ error: 'Not Found', message: 'Запис не знайдено.' });
    return;
  }

  const now = nowIso();
  db.prepare('UPDATE certificates SET deleted_at = NULL, updated_at = ? WHERE id = ?').run(
    now,
    id
  );

  const restored = toPlainObject(
    db.prepare('SELECT * FROM certificates WHERE id = ? LIMIT 1').get(id) as unknown as CertificateRow
  );

  logAudit({
    action: 'record_restore',
    entityType: 'certificate',
    entityId: id,
    details: { fullName: restored.full_name, registrationNumber: restored.registration_number },
    req,
  });

  res.json({ item: toAdminDto(restored) });
});

const BULK_ACTIONS = new Set([
  'publish',
  'draft',
  'archive',
  'delete',
  'restore',
  'permanent_delete',
]);

recordsRoutes.post('/bulk', (req, res) => {
  const body = (req.body ?? {}) as { ids?: unknown; action?: unknown };
  const action = typeof body.action === 'string' ? body.action.trim() : '';

  if (!BULK_ACTIONS.has(action)) {
    res.status(400).json({ error: 'Bad Request', message: 'Невідома масова дія.' });
    return;
  }

  if (!Array.isArray(body.ids) || body.ids.length === 0) {
    res.status(400).json({ error: 'Bad Request', message: 'Не обрано жодного запису.' });
    return;
  }

  if (action === 'permanent_delete' && req.admin?.role !== 'superadmin') {
    res.status(403).json({
      error: 'Forbidden',
      message: 'Остаточне видалення записів доступне лише суперадміністратору.',
    });
    return;
  }

  const ids = body.ids
    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    .map((id) => id.trim());

  if (ids.length === 0) {
    res.status(400).json({ error: 'Bad Request', message: 'Порожній список коректних ID.' });
    return;
  }

  const db = getDb();
  const now = nowIso();
  const placeholders = ids.map(() => '?').join(', ');

  const affected = withTransaction(() => {
    switch (action) {
      case 'publish':
      case 'draft':
      case 'archive': {
        const mappedStatus: PublishStatus =
          action === 'publish' ? 'published' : action === 'archive' ? 'archived' : 'draft';
        const resUpd = db
          .prepare(
            `UPDATE certificates SET status = ?, updated_at = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`
          )
          .run(mappedStatus, now, ...ids);
        return Number(resUpd.changes);
      }
      case 'delete': {
        const resDel = db
          .prepare(
            `UPDATE certificates SET deleted_at = ?, updated_at = ? WHERE id IN (${placeholders}) AND deleted_at IS NULL`
          )
          .run(now, now, ...ids);
        return Number(resDel.changes);
      }
      case 'restore': {
        const resRes = db
          .prepare(
            `UPDATE certificates SET deleted_at = NULL, updated_at = ? WHERE id IN (${placeholders})`
          )
          .run(now, ...ids);
        return Number(resRes.changes);
      }
      case 'permanent_delete': {
        const resPerm = db
          .prepare(`DELETE FROM certificates WHERE id IN (${placeholders})`)
          .run(...ids);
        return Number(resPerm.changes);
      }
      default:
        return 0;
    }
  });

  logAudit({
    action: 'bulk_action',
    entityType: 'certificate',
    details: { bulkAction: action, requestedCount: ids.length, affectedCount: affected, ids },
    req,
  });

  res.json({ ok: true, action, affected });
});
