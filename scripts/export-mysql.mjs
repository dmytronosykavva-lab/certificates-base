/**
 * Експорт локальної SQLite-бази (server/data/registry.db) у готовий MariaDB/MySQL-дамп
 * для імпорту через phpMyAdmin (deploy-ftp/_db_import_only/import_to_phpmyadmin.sql).
 *
 * Використання:
 *   npm run db:export-mysql
 *   node scripts/export-mysql.mjs --out deploy-ftp/_db_import_only/import_to_phpmyadmin.sql
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { bcryptHash, verifyBcryptSelfTest } from './bcrypt.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  let outPath = path.join(PROJECT_ROOT, 'deploy-ftp', '_db_import_only', 'import_to_phpmyadmin.sql');
  let dbPath = path.join(PROJECT_ROOT, 'server', 'data', 'registry.db');

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) {
      outPath = path.resolve(PROJECT_ROOT, argv[i + 1]);
      i++;
    } else if (argv[i] === '--db' && argv[i + 1]) {
      dbPath = path.resolve(PROJECT_ROOT, argv[i + 1]);
      i++;
    }
  }
  return { outPath, dbPath };
}

function sqlEscape(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL';
  }
  const str = String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\u0000/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\u001a/g, '\\Z');
  return `'${str}'`;
}

function cleanText(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

const GENERIC_REG_NUMBERS = new Set(['подяка', 'б/н', '-', '—']);
function buildDupKey(reg, fullName) {
  const r = cleanText(reg).toLocaleLowerCase('uk-UA');
  const n = cleanText(fullName).toLocaleLowerCase('uk-UA');
  if (!r || !n || GENERIC_REG_NUMBERS.has(r)) return '';
  return `${r}|${n}`;
}

function generateTempPassword(length = 18) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_+=';
  const all = upper + lower + digits + symbols;
  const pick = (alphabet) => alphabet[crypto.randomInt(0, alphabet.length)];

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function formatBatchedInsert(table, columns, rows, batchSize, updateCols) {
  if (rows.length === 0) return '';
  const colList = columns.map((c) => `\`${c}\``).join(', ');
  const parts = [];

  for (let i = 0; i < rows.length; i += batchSize) {
    const slice = rows.slice(i, i + batchSize);
    const valuesSql = slice
      .map((row) => `(${columns.map((c) => sqlEscape(row[c])).join(', ')})`)
      .join(',\n');

    let stmt = `INSERT INTO \`${table}\` (${colList}) VALUES\n${valuesSql}`;
    if (updateCols && updateCols.length > 0) {
      stmt += `\nON DUPLICATE KEY UPDATE ${updateCols.map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(', ')}`;
    }
    parts.push(`${stmt};\n`);
  }

  return parts.join('\n');
}

function main() {
  const { outPath, dbPath } = parseArgs(process.argv.slice(2));

  console.log('[export-mysql] Перевірка self-test вбудованого bcrypt...');
  verifyBcryptSelfTest();
  console.log('[export-mysql] bcrypt self-test OK (обидва офіційні вектори OpenBSD/PHP збіглися).');

  if (!fs.existsSync(dbPath)) {
    throw new Error(`Локальна SQLite-база не знайдена: ${dbPath}`);
  }

  const schemaPath = path.join(PROJECT_ROOT, 'php-api', 'schema.mysql.sql');
  if (!fs.existsSync(schemaPath)) {
    throw new Error(`Файл схеми MySQL не знайдений: ${schemaPath}`);
  }
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  const db = new DatabaseSync(dbPath, { readOnly: true });
  let batches = [];
  let certs = [];
  let maxBatchId = 0;

  try {
    batches = db
      .prepare('SELECT * FROM import_batches ORDER BY id ASC')
      .all()
      .map((r) => ({ ...r }));

    certs = db
      .prepare(
        "SELECT * FROM certificates WHERE status = 'published' AND deleted_at IS NULL ORDER BY batch_id ASC, id ASC"
      )
      .all()
      .map((r) => {
        const plain = { ...r };
        if (!plain.dup_key || String(plain.dup_key).trim() === '') {
          plain.dup_key = buildDupKey(plain.registration_number, plain.full_name);
        }
        // Гарантуємо непорожні значення для TEXT NOT NULL колонок
        plain.program_title = plain.program_title ?? '';
        plain.signed_by = plain.signed_by ?? '';
        plain.notes = plain.notes ?? '';
        plain.search_text = plain.search_text ?? '';
        plain.stored_filename = plain.stored_filename ?? '';
        plain.department = plain.department ?? '';
        plain.faculty_group = plain.faculty_group ?? '';
        plain.target_audience = plain.target_audience ?? '';
        plain.volume_display = plain.volume_display ?? '';
        plain.delivery_form = plain.delivery_form ?? '';
        plain.issue_date = plain.issue_date ?? '';
        plain.period = plain.period ?? '';
        plain.year = plain.year ?? '';
        plain.registration_number = plain.registration_number ?? '';
        plain.raw_registration_number = plain.raw_registration_number ?? '';
        return plain;
      });

    for (const b of batches) {
      b.stored_filename = b.stored_filename ?? '';
      b.department = b.department ?? '';
      b.year = b.year ?? '';
      b.notes = b.notes ?? '';
      b.uploaded_by = null; // admin буде перестворено з bcrypt-хешем
      if (Number(b.id) > maxBatchId) maxBatchId = Number(b.id);
    }
  } finally {
    db.close();
  }

  const adminUsername = (process.env.PHP_ADMIN_USERNAME || 'admin').trim();
  const adminFullName = (process.env.PHP_ADMIN_FULL_NAME || 'Адміністратор реєстру ХНУ').trim();
  const envAdminPassword = (process.env.PHP_ADMIN_PASSWORD || '').trim();
  const adminPassword = envAdminPassword || generateTempPassword(18);
  const passwordWasGenerated = !envAdminPassword;
  const bcryptPasswordHash = bcryptHash(adminPassword, 10);
  const nowIso = new Date().toISOString();

  const nonEmptyDupKeys = certs.filter((c) => c.dup_key && String(c.dup_key).trim() !== '').length;

  const sqlChunks = [];
  sqlChunks.push('-- ============================================================\n');
  sqlChunks.push('-- certificates-base (ХНУ імені В. Н. Каразіна)\n');
  sqlChunks.push('-- Готовий дамп для імпорту у phpMyAdmin (MariaDB 10.6 / MySQL 8.0)\n');
  sqlChunks.push(`-- Згенеровано: ${nowIso}\n`);
  sqlChunks.push(`-- Пакетів імпорту: ${batches.length} | Опублікованих сертифікатів: ${certs.length}\n`);
  sqlChunks.push('-- НЕ ЗАЛИВАЙТЕ ЦЕЙ ФАЙЛ ПО FTP У ВЕБ-КОРІНЬ САЙТУ!\n');
  sqlChunks.push('-- ============================================================\n\n');
  sqlChunks.push("SET NAMES utf8mb4;\n");
  sqlChunks.push("SET TIME_ZONE = '+00:00';\n");
  sqlChunks.push("SET FOREIGN_KEY_CHECKS = 0;\n");
  sqlChunks.push("SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';\n\n");

  sqlChunks.push(schemaSql.trim());
  sqlChunks.push('\n\n');

  sqlChunks.push('-- Початковий superadmin (пароль захешовано нативним bcrypt $2y$10$ для PHP password_verify)\n');
  sqlChunks.push(
    formatBatchedInsert(
      'admins',
      ['id', 'username', 'full_name', 'role', 'password_hash', 'is_active', 'last_login_at', 'created_at'],
      [
        {
          id: 1,
          username: adminUsername,
          full_name: adminFullName,
          role: 'superadmin',
          password_hash: bcryptPasswordHash,
          is_active: 1,
          last_login_at: null,
          created_at: nowIso,
        },
      ],
      1,
      ['username']
    )
  );
  sqlChunks.push('\n');

  sqlChunks.push(`-- Перенесення пакетів імпорту (${batches.length} шт., батч по 200)\n`);
  sqlChunks.push(
    formatBatchedInsert(
      'import_batches',
      [
        'id',
        'original_filename',
        'stored_filename',
        'department',
        'year',
        'records_count',
        'status',
        'uploaded_by',
        'notes',
        'source_key',
        'created_at',
        'updated_at',
      ],
      batches,
      200,
      ['original_filename', 'department', 'year', 'records_count', 'status', 'notes', 'updated_at']
    )
  );
  sqlChunks.push('\n');

  sqlChunks.push(`-- Перенесення опублікованих сертифікатів (${certs.length} шт., батч по 200)\n`);
  sqlChunks.push(
    formatBatchedInsert(
      'certificates',
      [
        'id',
        'batch_id',
        'source_type',
        'document_type',
        'registration_number',
        'raw_registration_number',
        'full_name',
        'program_title',
        'department',
        'faculty_group',
        'target_audience',
        'hours',
        'ects',
        'volume_display',
        'delivery_form',
        'issue_date',
        'period',
        'year',
        'signed_by',
        'notes',
        'status',
        'search_text',
        'dup_key',
        'created_at',
        'updated_at',
        'deleted_at',
      ],
      certs,
      200,
      [
        'batch_id',
        'document_type',
        'registration_number',
        'raw_registration_number',
        'full_name',
        'program_title',
        'department',
        'faculty_group',
        'target_audience',
        'hours',
        'ects',
        'volume_display',
        'delivery_form',
        'issue_date',
        'period',
        'year',
        'signed_by',
        'notes',
        'status',
        'search_text',
        'dup_key',
        'updated_at',
      ]
    )
  );
  sqlChunks.push('\n');

  sqlChunks.push(`ALTER TABLE \`import_batches\` AUTO_INCREMENT = ${maxBatchId + 1};\n`);
  sqlChunks.push("SET FOREIGN_KEY_CHECKS = 1;\n");

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const finalSql = sqlChunks.join('');
  fs.writeFileSync(outPath, finalSql, 'utf8');

  const stats = fs.statSync(outPath);
  const sizeMb = (stats.size / (1024 * 1024)).toFixed(2);

  console.log('------------------------------------------------------------');
  console.log(`✅ SQL-дамп успішно згенеровано: ${outPath}`);
  console.log(`   Розмір:              ${stats.size.toLocaleString('en-US')} байт (${sizeMb} МБ)`);
  console.log(`   Пакетів імпорту:     ${batches.length}`);
  console.log(`   Сертифікатів:        ${certs.length}`);
  console.log(`   Із заповненим dup_key: ${nonEmptyDupKeys}`);
  console.log(`   Батч INSERT:         200 рядків`);
  console.log(`   Початковий superadmin: ${adminUsername}`);
  console.log(`   Хеш (префікс):       ${bcryptPasswordHash.slice(0, 7)}... (довжина ${bcryptPasswordHash.length})`);
  console.log(`   Тимчасовий пароль:   ${adminPassword}`);
  if (passwordWasGenerated) {
    console.log('⚠️  Збережіть цей пароль локально та обов’язково змініть його після першого входу в /admin!');
  }
  console.log('⚠️  НЕ завантажуйте цей .sql-файл по FTP у веб-корінь сайту!');
  console.log('------------------------------------------------------------');
}

main();
