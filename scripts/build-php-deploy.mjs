/**
 * Повна збірка продакшн-комплекту deploy-ftp/ для університетського хостингу ХНУ
 * (certificates-base.karazin.ua: Apache 2.4 mod_fcgid + PHP 8.0.30 + MariaDB 10.6 + FTP).
 *
 * Використання:
 *   npm run build:php-deploy
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

const DIST_DIR = path.join(PROJECT_ROOT, 'dist');
const PHP_API_DIR = path.join(PROJECT_ROOT, 'php-api');
const DEPLOY_ROOT = path.join(PROJECT_ROOT, 'deploy-ftp');
const PUBLIC_HTML_DIR = path.join(DEPLOY_ROOT, 'public_html');
const API_OUT_DIR = path.join(PUBLIC_HTML_DIR, 'api');
const DB_IMPORT_DIR = path.join(DEPLOY_ROOT, '_db_import_only');

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function main() {
  console.log('[build:php-deploy] 1/5 Збірка фронтенду (npm run build)...');
  execSync('npm run build', { cwd: PROJECT_ROOT, stdio: 'inherit' });

  if (!fs.existsSync(DIST_DIR)) {
    throw new Error('Каталог dist/ не знайдено після збірки.');
  }

  console.log('[build:php-deploy] 2/5 Підготовка директорії deploy-ftp/...');
  fs.rmSync(DEPLOY_ROOT, { recursive: true, force: true });
  fs.mkdirSync(PUBLIC_HTML_DIR, { recursive: true });
  fs.mkdirSync(API_OUT_DIR, { recursive: true });
  fs.mkdirSync(DB_IMPORT_DIR, { recursive: true });

  console.log('[build:php-deploy] 3/5 Копіювання dist/, php-api/, .htaccess та інструкції...');
  copyDirRecursive(DIST_DIR, PUBLIC_HTML_DIR);

  // Копіюємо лише безпечні файли php-api/ (ніколи не копіюємо локальний config.php!)
  const phpEntries = fs.readdirSync(PHP_API_DIR, { withFileTypes: true });
  for (const entry of phpEntries) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    if (name === 'config.php') {
      console.warn('[build:php-deploy] Пропущено локальний php-api/config.php (безпека секретів).');
      continue;
    }
    if (name === 'root.htaccess') {
      continue;
    }
    if (name.endsWith('.php') || name === 'schema.mysql.sql' || name === '.htaccess') {
      fs.copyFileSync(path.join(PHP_API_DIR, name), path.join(API_OUT_DIR, name));
    }
  }

  fs.copyFileSync(
    path.join(PHP_API_DIR, 'root.htaccess'),
    path.join(PUBLIC_HTML_DIR, '.htaccess')
  );

  const guidePath = path.join(PROJECT_ROOT, 'DEPLOY_FTP_PHP.md');
  if (fs.existsSync(guidePath)) {
    fs.copyFileSync(guidePath, path.join(DEPLOY_ROOT, 'DEPLOY_FTP_PHP.md'));
  }

  fs.writeFileSync(
    path.join(DB_IMPORT_DIR, 'DO_NOT_UPLOAD_TO_FTP.txt'),
    [
      'УВАГА! НЕ ЗАВАНТАЖУЙТЕ ВМІСТ ЦІЄЇ ПАПКИ ПО FTP У ВЕБ-КОРІНЬ САЙТУ!',
      '',
      'Файл import_to_phpmyadmin.sql призначений ВИКЛЮЧНО для одноразового імпорту',
      'через веб-інтерфейс phpMyAdmin: https://certificates-base.karazin.ua/phpmyadmin',
      '',
      'У FileZilla заливайте на сервер лише вміст папки deploy-ftp/public_html/.',
      '',
    ].join('\n'),
    'utf8'
  );

  console.log('[build:php-deploy] 4/5 Експорт бази SQLite -> import_to_phpmyadmin.sql...');
  execSync('node scripts/export-mysql.mjs', { cwd: PROJECT_ROOT, stdio: 'inherit' });

  console.log('[build:php-deploy] 5/5 Перевірка безпеки збірки...');
  const forbiddenConfig = path.join(API_OUT_DIR, 'config.php');
  if (fs.existsSync(forbiddenConfig)) {
    throw new Error('SECURITY ERROR: deploy-ftp/public_html/api/config.php не має бути присутнім!');
  }
  const publicFiles = fs.readdirSync(PUBLIC_HTML_DIR);
  const leakedSql = publicFiles.filter((f) => f.toLowerCase().endsWith('.sql'));
  if (leakedSql.length > 0) {
    throw new Error(`SECURITY ERROR: SQL-файли виявлено у public_html/: ${leakedSql.join(', ')}`);
  }

  const dumpPath = path.join(DB_IMPORT_DIR, 'import_to_phpmyadmin.sql');
  if (!fs.existsSync(dumpPath)) {
    throw new Error('Не знайдено згенерований import_to_phpmyadmin.sql!');
  }

  console.log('✅ Продакшн-комплект готовий у deploy-ftp/:');
  console.log('   - deploy-ftp/public_html/                  (залити вміст по FTP у корінь сайту)');
  console.log('   - deploy-ftp/_db_import_only/*.sql         (імпортувати ТІЛЬКИ в phpMyAdmin!)');
  console.log('   - deploy-ftp/DEPLOY_FTP_PHP.md             (покрокова інструкція українською)');
}

main();
