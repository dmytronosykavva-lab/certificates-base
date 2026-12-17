import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../src/config.js';
import { closeDb, getDb, nowIso, toPlainObject, withTransaction } from '../src/db/database.js';
import { parseExcelBuffer } from '../src/services/excelParser.js';
import { buildDupKey, buildSearchText, cleanText } from '../src/services/searchText.js';
import type { DocumentType } from '../src/types.js';

interface LegacyStructuredRecord {
  id: string;
  documentType: DocumentType;
  registrationNumber: string;
  rawRegistrationNumber: string;
  issueDate: string;
  period: string;
  year: string;
  fullName: string;
  programTitle: string;
  department: string;
  facultyGroup: string;
  targetAudience?: string;
  hours: number | null;
  ects: number | null;
  volumeDisplay: string;
  deliveryForm?: string;
  signedBy: string;
  notes?: string;
}

interface LegacyFileIndexEntry {
  id: string;
  fileName: string;
  title: string;
  year: string;
  date: string;
  filePath: string;
}

function loadStructuredRecords(): LegacyStructuredRecord[] {
  const tsPath = path.join(PROJECT_ROOT, 'src', 'data', 'qualificationRegistry.ts');
  const content = fs.readFileSync(tsPath, 'utf8');
  const eqIdx = content.indexOf('= [');
  const lastBracketIdx = content.lastIndexOf(']');
  if (eqIdx === -1 || lastBracketIdx === -1 || lastBracketIdx <= eqIdx) {
    throw new Error('Не вдалося розпарсити масив QUALIFICATION_REGISTRY із src/data/qualificationRegistry.ts');
  }
  const jsonSlice = content.slice(eqIdx + 2, lastBracketIdx + 1);
  return JSON.parse(jsonSlice) as LegacyStructuredRecord[];
}

function loadLegacyFileIndex(): LegacyFileIndexEntry[] {
  const indexPath = path.join(PROJECT_ROOT, 'public', 'files-index.json');
  const content = fs.readFileSync(indexPath, 'utf8');
  return JSON.parse(content) as LegacyFileIndexEntry[];
}

function getOrCreateBatchBySourceKey(params: {
  sourceKey: string;
  originalFilename: string;
  department: string;
  year: string;
  notes: string;
}): { batchId: number; alreadyExists: boolean } {
  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM import_batches WHERE source_key = ? LIMIT 1')
    .get(params.sourceKey) as unknown as { id: number } | undefined;

  if (existing) {
    return { batchId: toPlainObject(existing).id, alreadyExists: true };
  }

  const now = nowIso();
  const inserted = db
    .prepare(
      `INSERT INTO import_batches (
        original_filename, stored_filename, department, year,
        records_count, status, uploaded_by, notes, source_key, created_at, updated_at
      ) VALUES (?, '', ?, ?, 0, 'published', NULL, ?, ?, ?, ?)`
    )
    .run(
      params.originalFilename,
      params.department,
      params.year,
      params.notes,
      params.sourceKey,
      now,
      now
    );

  return { batchId: Number(inserted.lastInsertRowid), alreadyExists: false };
}

function runMigration(): void {
  const db = getDb();
  const structuredRecords = loadStructuredRecords();
  const fileIndexEntries = loadLegacyFileIndex();

  const insertCertStmt = db.prepare(`
    INSERT OR IGNORE INTO certificates (
      id, batch_id, source_type, document_type,
      registration_number, raw_registration_number, full_name,
      program_title, department, faculty_group, target_audience,
      hours, ects, volume_display, delivery_form,
      issue_date, period, year, signed_by, notes,
      status, search_text, dup_key, created_at, updated_at, deleted_at
    ) VALUES (
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      'published', ?, ?, ?, ?, NULL
    )
  `);

  const updateBatchCountStmt = db.prepare(
    'UPDATE import_batches SET records_count = ?, updated_at = ? WHERE id = ?'
  );

  // 1. Міграція 167 структурованих записів (РБЕКС + ФІМ) зі збереженням оригінальних id
  let structuredInserted = 0;
  let structuredSkipped = 0;

  withTransaction(() => {
    const rbeksRecords = structuredRecords.filter((r) => !r.id.startsWith('qual-fim-'));
    const fimRecords = structuredRecords.filter((r) => r.id.startsWith('qual-fim-'));

    const rbeksBatch = getOrCreateBatchBySourceKey({
      sourceKey: 'legacy-structured:rbeks',
      originalFilename: 'Реєстр_виданих_документів_РБЕКС.xlsx',
      department: 'Факультет РБЕКС',
      year: '2026',
      notes: 'Міграція структурованого реєстру РБЕКС із qualificationRegistry.ts',
    });

    const fimBatch = getOrCreateBatchBySourceKey({
      sourceKey: 'legacy-structured:fim',
      originalFilename: 'ФІМ Реєстр_виданих_документів_01_26.xlsx',
      department: 'Міжнародний центр мовної підготовки та сертифікації факультету іноземних мов',
      year: '2026',
      notes: 'Міграція структурованого реєстру ФІМ із qualificationRegistry.ts',
    });

    const now = nowIso();

    for (const rec of structuredRecords) {
      const isFim = rec.id.startsWith('qual-fim-');
      const batchId = isFim ? fimBatch.batchId : rbeksBatch.batchId;
      const searchText = buildSearchText({
        fullName: rec.fullName,
        registrationNumber: rec.registrationNumber,
        rawRegistrationNumber: rec.rawRegistrationNumber,
        programTitle: rec.programTitle,
        department: rec.department,
        facultyGroup: rec.facultyGroup,
        targetAudience: rec.targetAudience,
        volumeDisplay: rec.volumeDisplay,
        deliveryForm: rec.deliveryForm,
        issueDate: rec.issueDate,
        period: rec.period,
        year: rec.year,
        signedBy: rec.signedBy,
        notes: rec.notes,
        documentType: rec.documentType,
      });

      const res = insertCertStmt.run(
        rec.id,
        batchId,
        'structured',
        rec.documentType,
        cleanText(rec.registrationNumber),
        cleanText(rec.rawRegistrationNumber),
        cleanText(rec.fullName),
        cleanText(rec.programTitle),
        cleanText(rec.department),
        cleanText(rec.facultyGroup),
        cleanText(rec.targetAudience ?? ''),
        rec.hours ?? null,
        rec.ects ?? null,
        cleanText(rec.volumeDisplay),
        cleanText(rec.deliveryForm ?? ''),
        cleanText(rec.issueDate),
        cleanText(rec.period),
        cleanText(rec.year),
        cleanText(rec.signedBy),
        cleanText(rec.notes ?? ''),
        searchText,
        buildDupKey(rec.registrationNumber, rec.fullName),
        now,
        now
      );

      if (res.changes > 0) structuredInserted++;
      else structuredSkipped++;
    }

    updateBatchCountStmt.run(rbeksRecords.length, now, rbeksBatch.batchId);
    updateBatchCountStmt.run(fimRecords.length, now, fimBatch.batchId);
  });

  // 2. Міграція 82 проіндексованих Excel-таблиць із public/programs/
  let excelBatchesCreated = 0;
  let excelBatchesSkipped = 0;
  let excelRecordsInserted = 0;
  let missingFiles = 0;

  for (const entry of fileIndexEntries) {
    const sourceKey = `legacy-excel:${entry.fileName}`;
    const existingBatch = db
      .prepare('SELECT id FROM import_batches WHERE source_key = ? LIMIT 1')
      .get(sourceKey) as unknown as { id: number } | undefined;

    if (existingBatch) {
      excelBatchesSkipped++;
      continue;
    }

    const relativePath = entry.filePath.replace(/^\//, '');
    const fullPath = path.join(PROJECT_ROOT, 'public', relativePath);
    if (!fs.existsSync(fullPath)) {
      console.warn(`⚠️  Пропущено відсутній файл: ${fullPath}`);
      missingFiles++;
      continue;
    }

    const buffer = fs.readFileSync(fullPath);
    const parsed = parseExcelBuffer(buffer, {
      originalFilename: entry.fileName,
      fallbackYear: entry.year === 'Не вказано' ? '' : entry.year,
      fallbackDate: entry.date === 'Не вказано' ? '' : entry.date,
      fallbackProgram: entry.title,
      checkDbDuplicates: false,
    });

    const fileHash = crypto.createHash('sha256').update(entry.fileName).digest('hex').slice(0, 10);

    withTransaction(() => {
      const batch = getOrCreateBatchBySourceKey({
        sourceKey,
        originalFilename: entry.fileName,
        department: parsed.detectedDepartment,
        year: parsed.detectedYear !== 'Не вказано' ? parsed.detectedYear : entry.year,
        notes: `Автоматична міграція із public/files-index.json (${entry.title})`,
      });

      const now = nowIso();
      let insertedForFile = 0;

      parsed.rows.forEach((row, idx) => {
        const certId = `excel-${fileHash}-${String(idx + 1).padStart(4, '0')}`;
        const searchText = buildSearchText({
          fullName: row.fullName,
          registrationNumber: row.registrationNumber,
          rawRegistrationNumber: row.rawRegistrationNumber,
          programTitle: row.programTitle,
          department: row.department,
          facultyGroup: row.facultyGroup,
          targetAudience: row.targetAudience,
          volumeDisplay: row.volumeDisplay,
          deliveryForm: row.deliveryForm,
          issueDate: row.issueDate,
          period: row.period,
          year: row.year,
          signedBy: row.signedBy,
          notes: row.notes,
          documentType: row.documentType,
        });

        const res = insertCertStmt.run(
          certId,
          batch.batchId,
          'excel',
          row.documentType,
          row.registrationNumber,
          row.rawRegistrationNumber,
          row.fullName,
          row.programTitle,
          row.department,
          row.facultyGroup,
          row.targetAudience,
          row.hours,
          row.ects,
          row.volumeDisplay,
          row.deliveryForm,
          row.issueDate,
          row.period,
          row.year,
          row.signedBy,
          row.notes,
          searchText,
          buildDupKey(row.registrationNumber, row.fullName),
          now,
          now
        );

        if (res.changes > 0) {
          insertedForFile++;
          excelRecordsInserted++;
        }
      });

      updateBatchCountStmt.run(insertedForFile, now, batch.batchId);
      excelBatchesCreated++;
    });
  }

  const totalCerts = (
    db.prepare('SELECT COUNT(*) AS cnt FROM certificates WHERE deleted_at IS NULL').get() as unknown as {
      cnt: number;
    }
  ).cnt;
  const totalBatches = (
    db.prepare('SELECT COUNT(*) AS cnt FROM import_batches').get() as unknown as { cnt: number }
  ).cnt;

  console.log('=== ЗВІТ МІГРАЦІЇ ДАНИХ У SQLITE ===');
  console.log(`Структуровані записи (qualificationRegistry.ts): додано ${structuredInserted}, пропущено (вже існують) ${structuredSkipped}`);
  console.log(`Excel-файли (files-index.json): створено пакетів ${excelBatchesCreated}, пропущено ${excelBatchesSkipped}, не знайдено файлів ${missingFiles}`);
  console.log(`Додано записів з Excel-таблиць: ${excelRecordsInserted}`);
  console.log(`Разом у БД зараз: ${totalCerts} сертифікатів у ${totalBatches} пакетах імпорту.`);
}

try {
  runMigration();
} finally {
  closeDb();
}
