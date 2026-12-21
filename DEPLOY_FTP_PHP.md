# Розгортання `certificates-base` на хостингу ХНУ (`certificates-base.karazin.ua`)

Цільове середовище: **Apache 2.4 (`mod_fcgid`) + PHP 8.0.30 + MariaDB 10.6 (`localhost:3306`, `utf8mb4_unicode_ci`) + phpMyAdmin + FTP**.  
Нуль зовнішніх Composer-залежностей — бекенд працює на чистому PHP (сумісний із PHP 7.4 – 8.4).

---

## Крок 1. Імпорт бази даних у phpMyAdmin

> **УВАГА:** Ніколи не заливайте `.sql`-файли по FTP у веб-корінь сайту!

1. Відкрийте `https://certificates-base.karazin.ua/phpmyadmin` і увійдіть із наданими доступами до БД.
2. Оберіть базу даних **`certificates-base_db_01`** (переконайтесь, що порівняння `utf8mb4_unicode_ci`).
3. Перейдіть на вкладку **Імпорт (Import)**.
4. Оберіть файл **`deploy-ftp/_db_import_only/import_to_phpmyadmin.sql`** (він містить схему таблиць, усі 84 пакети імпорту, 6 974 опубліковані записи зі збереженими `id` та `dup_key` батчами по 200 рядків на `INSERT`, а також початкового `superadmin` з логіном `admin`).
5. Залиште кодування `utf-8` і натисніть **Вперед (Go)**.
6. Перевірте в phpMyAdmin:
   - `certificates` — `6974` рядки;
   - `import_batches` — `84` рядки;
   - `admins` — `1` рядок (`admin`, роль `superadmin`).

---

## Крок 2. Налаштування `api/config.php`

1. У папці **`deploy-ftp/public_html/api/`** скопіюйте **`config.example.php`** у новий файл **`config.php`** (можна зробити це локально або вже після заливки на сервер — головне не додавати `config.php` до Git).
2. Згенеруйте надійний випадковий `session_secret` (щонайменше 64 hex-символи):
   ```bash
   openssl rand -hex 32
   ```
   або через PHP:
   ```bash
   php -r "echo bin2hex(random_bytes(32)) . PHP_EOL;"
   ```
3. Заповніть параметри у `api/config.php`:
   ```php
   'db' => [
       'host' => 'localhost',
       'port' => 3306,
       'database' => 'certificates-base_db_01',
       'username' => 'ВАШ_ЛОГІН_БД',
       'password' => 'ВАШ_ПАРОЛЬ_БД',
       'charset' => 'utf8mb4',
       'collation' => 'utf8mb4_unicode_ci',
       'socket' => '',
   ],
   'security' => [
       'session_secret' => 'ЗГЕНЕРОВАНИЙ_64_HEX_СЕКРЕТ',
       ...
   ],
   ```
4. **Драйвер БД:** API автоматично використовує `PDO (pdo_mysql)` з `ATTR_EMULATE_PREPARES => false`. Якщо `pdo_mysql` вимкнено на сервері, бекенд автоматично перемкнеться на `mysqli` і покаже активний драйвер у `/api/health`.

---

## Крок 3. Завантаження файлів через FileZilla (FTP)

1. Підключіться у **FileZilla** до сервера `certificates-base.karazin.ua`.
2. У локальній панелі відкрийте **`deploy-ftp/public_html/`** (НЕ заливайте `_db_import_only/`!).
3. Увімкніть показ прихованих файлів у FileZilla (**Сервер → Примусово показувати приховані файли**), щоб точно скопіювались:
   - `.htaccess` у корені сайту;
   - `api/.htaccess` усередині папки `api/`.
4. Завантажте **весь вміст** `deploy-ftp/public_html/` у веб-корінь сайту (разом із `api/config.php`, який ви створили на кроці 2).
5. **Примітка для Apache 2.4 (`mod_fcgid`):** у `.htaccess` немає заборонених директив `php_value` / `php_flag`. Якщо після заливки сайт раптом поверне HTTP 500, закоментуйте рядок `# Options -Indexes` у кореневому `.htaccess` та `api/.htaccess`.

---

## Крок 4. Перевірка після розгортання та зміна пароля

1. **API Health:** відкрийте `https://certificates-base.karazin.ua/api/health`  
   Очікується JSON: `"status": "ok"`, `"database": "connected"`, `"driver": "pdo_mysql"` (або `"mysqli"`), `"publishedCertificates": 6974`, `"publishedBatches": 84`.
2. **phpMyAdmin не зламано:** відкрийте `https://certificates-base.karazin.ua/phpmyadmin` — має відкриватися форма входу phpMyAdmin (маршрут `/phpmyadmin` явно виключено з усіх правил `.htaccess`).
3. **Захист секретів:** відкрийте `https://certificates-base.karazin.ua/api/config.php` — має повернути **`403 Forbidden`**.
4. **Публічний реєстр:** відкрийте `https://certificates-base.karazin.ua/` — перевірте пошук кирилицею та фільтри.
5. **Пряма верифікація документа:** відкрийте `https://certificates-base.karazin.ua/?cert=qual-rbeks-001`.
6. **Адмін-панель і зміна пароля:**
   - Відкрийте `https://certificates-base.karazin.ua/admin`;
   - Увійдіть під логіном `admin` та тимчасовим паролем, який вивів `npm run db:export-mysql` / `npm run build:php-deploy` у консоль;
   - **Одразу змініть пароль** у розділі **Налаштування → Зміна власного пароля**.
