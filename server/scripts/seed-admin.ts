import { closeDb, getDb, nowIso, toPlainObject } from '../src/db/database.js';
import { generateSecurePassword, hashPassword } from '../src/security/password.js';
import type { AdminRow } from '../src/types.js';

function runSeed(): void {
  const args = new Set(process.argv.slice(2));
  const shouldReset = args.has('--reset');

  const username = (process.env.ADMIN_USERNAME || 'admin').trim();
  const fullName = (process.env.ADMIN_FULL_NAME || 'Адміністратор реєстру ХНУ').trim();
  const envPassword = (process.env.ADMIN_PASSWORD || '').trim();

  if (!username) {
    console.error('❌ ADMIN_USERNAME не може бути порожнім.');
    process.exitCode = 1;
    return;
  }

  let plainPassword = envPassword;
  let wasGenerated = false;
  if (!plainPassword) {
    plainPassword = generateSecurePassword(18);
    wasGenerated = true;
  } else if (plainPassword.length < 10) {
    console.error('❌ ADMIN_PASSWORD має містити щонайменше 10 символів.');
    process.exitCode = 1;
    return;
  }

  const db = getDb();
  const existingRaw = db
    .prepare('SELECT id, username, full_name, role, is_active FROM admins WHERE username = ? LIMIT 1')
    .get(username) as unknown as Pick<
    AdminRow,
    'id' | 'username' | 'full_name' | 'role' | 'is_active'
  > | undefined;

  if (existingRaw && !shouldReset) {
    const existing = toPlainObject(existingRaw);
    console.log(
      `ℹ️  Адміністратор "${existing.username}" (role=${existing.role}, id=${existing.id}) вже існує. Пароль НЕ перезаписано (використайте --reset для примусового скидання).`
    );
    return;
  }

  const passwordHash = hashPassword(plainPassword);
  const now = nowIso();

  if (existingRaw && shouldReset) {
    const existing = toPlainObject(existingRaw);
    db.prepare(
      `UPDATE admins
       SET full_name = ?, role = 'superadmin', password_hash = ?, is_active = 1
       WHERE id = ?`
    ).run(fullName, passwordHash, existing.id);

    console.log(`✅ Пароль суперадміністратора "${username}" (id=${existing.id}) успішно скинуто.`);
  } else {
    const result = db
      .prepare(
        `INSERT INTO admins (username, full_name, role, password_hash, is_active, created_at)
         VALUES (?, ?, 'superadmin', ?, 1, ?)`
      )
      .run(username, fullName, passwordHash, now);

    console.log(
      `✅ Створено першого суперадміністратора "${username}" (id=${result.lastInsertRowid}).`
    );
  }

  console.log('------------------------------------------------------------');
  console.log(`Логін:   ${username}`);
  console.log(`Пароль:  ${plainPassword}`);
  if (wasGenerated) {
    console.log('⚠️  Тимчасовий пароль згенеровано автоматично. Збережіть його та змініть після першого входу.');
  }
  console.log('------------------------------------------------------------');
}

try {
  runSeed();
} finally {
  closeDb();
}
