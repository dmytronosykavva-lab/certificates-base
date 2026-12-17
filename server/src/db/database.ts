import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { buildDupKey } from '../services/searchText.js';
import { SCHEMA_SQL } from './schema.js';

let dbInstance: DatabaseSync | null = null;

function ensureDupKeyColumnAndIndex(db: DatabaseSync): void {
  const cols = db.prepare('PRAGMA table_info(certificates)').all() as unknown as Array<{
    name: string;
  }>;
  const hasDupKey = cols.some((c) => c.name === 'dup_key');
  if (!hasDupKey) {
    db.exec("ALTER TABLE certificates ADD COLUMN dup_key TEXT NOT NULL DEFAULT ''");
  }

  db.exec('CREATE INDEX IF NOT EXISTS idx_certificates_dup_key ON certificates(dup_key);');

  // Backfill dup_key once for migrated rows that do not yet have it computed
  const missingRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM certificates
       WHERE dup_key = ''
         AND registration_number != ''
         AND full_name != ''
         AND u_lower(registration_number) NOT IN ('подяка', 'б/н', '-', '—')`
    )
    .get() as unknown as { cnt: number };

  if (missingRow.cnt > 0) {
    const rows = db
      .prepare(
        `SELECT id, registration_number, full_name FROM certificates
         WHERE dup_key = '' AND registration_number != '' AND full_name != ''`
      )
      .all() as unknown as Array<{
      id: string;
      registration_number: string;
      full_name: string;
    }>;

    const updateStmt = db.prepare('UPDATE certificates SET dup_key = ? WHERE id = ?');
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) {
        const key = buildDupKey(row.registration_number, row.full_name);
        if (key) {
          updateStmt.run(key, row.id);
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

function initializeDatabase(dbPath: string): DatabaseSync {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.mkdirSync(config.uploadsDir, { recursive: true });

  const db = new DatabaseSync(dbPath, {
    timeout: 5000,
    enableForeignKeyConstraints: true,
  });

  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  // Register Unicode/Cyrillic-aware lowercase function because SQLite LOWER() is ASCII-only
  db.function('u_lower', { deterministic: true }, (value) =>
    value === null || value === undefined ? '' : String(value).toLocaleLowerCase('uk-UA')
  );

  db.exec(SCHEMA_SQL);
  ensureDupKeyColumnAndIndex(db);
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = initializeDatabase(config.dbPath);
  }
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function withTransaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback errors if transaction was already closed
    }
    throw error;
  }
}

export function toPlainObject<T extends object>(row: T): T {
  return { ...row };
}

export function nowIso(): string {
  return new Date().toISOString();
}
