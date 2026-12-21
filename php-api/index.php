<?php
/**
 * Єдина точка входу REST API (чистий PHP 7.4 – 8.4) для certificates-base.karazin.ua.
 * Нуль зовнішніх Composer-залежностей.
 */

define('APP_API_ENTRYPOINT', true);

date_default_timezone_set('UTC');
if (function_exists('mb_internal_encoding')) {
    mb_internal_encoding('UTF-8');
}

ini_set('display_errors', '0');
error_reporting(E_ALL);

require_once __DIR__ . '/helpers.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/xlsx_parser.php';
require_once __DIR__ . '/xlsx_exporter.php';
require_once __DIR__ . '/routes_public.php';
require_once __DIR__ . '/routes_auth.php';
require_once __DIR__ . '/routes_admin_records.php';
require_once __DIR__ . '/routes_admin_files.php';
require_once __DIR__ . '/routes_admin_system.php';

$apiDebug = false;

set_exception_handler(function ($e) use (&$apiDebug) {
    error_log('[php-api] Unhandled exception: ' . $e->getMessage());
    $msg = $apiDebug
        ? $e->getMessage()
        : 'Внутрішня помилка сервера. Зверніться до адміністратора.';
    send_error(500, 'Internal Server Error', $msg);
});

$method = isset($_SERVER['REQUEST_METHOD']) ? strtoupper((string)$_SERVER['REQUEST_METHOD']) : 'GET';
$requestUri = isset($_SERVER['REQUEST_URI']) ? (string)$_SERVER['REQUEST_URI'] : '/';
$rawPath = parse_url($requestUri, PHP_URL_PATH);
$path = is_string($rawPath) ? $rawPath : '/';

// Нормалізуємо шлях незалежно від того, чи викликано /api/... чи /api/index.php/...
if (preg_match('#^/api/index\.php(?:/(.*))?$#', $path, $m)) {
    $route = '/' . (isset($m[1]) ? $m[1] : '');
} elseif (preg_match('#^/api(?:/(.*))?$#', $path, $m)) {
    $route = '/' . (isset($m[1]) ? $m[1] : '');
} else {
    $route = $path;
}

if ($route !== '/') {
    $route = rtrim($route, '/');
}

// Завантаження конфігурації
$configPath = __DIR__ . '/config.php';
if (!is_file($configPath)) {
    $msg = 'Файл api/config.php не знайдено. Скопіюйте api/config.example.php у api/config.php та заповніть параметри підключення до БД.';
    if ($method === 'GET' && $route === '/health') {
        handle_public_health(null, $msg);
    }
    send_error(503, 'Service Unavailable', $msg);
}

$config = require $configPath;
if (!is_array($config) || !isset($config['db']) || !is_array($config['db'])) {
    $msg = 'Некоректна структура api/config.php.';
    if ($method === 'GET' && $route === '/health') {
        handle_public_health(null, $msg);
    }
    send_error(503, 'Service Unavailable', $msg);
}
$apiDebug = !empty($config['debug']);

// Підключення до MariaDB / MySQL (pdo_mysql з автоматичним fallback на mysqli)
$db = null;
$dbError = null;
try {
    $db = new DbConnection($config['db']);
} catch (Throwable $e) {
    $dbError = $e->getMessage();
    error_log('[php-api] DB connection failed: ' . $dbError);
}

// /api/health завжди відповідає структурованим JSON навіть за збою БД
if ($method === 'GET' && $route === '/health') {
    handle_public_health($db, $dbError);
}

if ($db === null) {
    $msg = $apiDebug && $dbError !== null
        ? $dbError
        : 'База даних тимчасово недоступна. Перевірте параметри api/config.php та стан MariaDB/MySQL.';
    send_json([
        'error' => 'Service Unavailable',
        'message' => $msg,
        'phpVersion' => PHP_VERSION,
        'extensions' => get_php_extensions_status(),
    ], 503, true);
}

// === Публічні маршрути ===
if ($method === 'GET' && $route === '/certificates') {
    handle_public_certificates_list($db);
}

if ($method === 'GET' && preg_match('#^/certificates/([^/]+)$#', $route, $m)) {
    handle_public_certificate_by_id($db, rawurldecode($m[1]));
}

// === Авторизація ===
if ($method === 'POST' && $route === '/admin/auth/login') {
    handle_auth_login($db, $config);
}
if ($method === 'POST' && $route === '/admin/auth/logout') {
    handle_auth_logout($db, $config);
}
if ($method === 'GET' && $route === '/admin/auth/me') {
    handle_auth_me($db, $config);
}
if ($method === 'POST' && $route === '/admin/auth/change-password') {
    handle_auth_change_password($db, $config);
}

// === Статистика ===
if ($method === 'GET' && $route === '/admin/stats') {
    handle_admin_stats($db, $config);
}

// === Записи (конкретні маршрути ПЕРЕД :id) ===
if ($method === 'POST' && $route === '/admin/records/bulk') {
    handle_admin_records_bulk($db, $config);
}
if ($method === 'POST' && preg_match('#^/admin/records/([^/]+)/restore$#', $route, $m)) {
    handle_admin_records_restore($db, $config, rawurldecode($m[1]));
}
if ($method === 'GET' && $route === '/admin/records') {
    handle_admin_records_list($db, $config);
}
if ($method === 'POST' && $route === '/admin/records') {
    handle_admin_records_create($db, $config);
}
if ($method === 'PATCH' && preg_match('#^/admin/records/([^/]+)$#', $route, $m)) {
    handle_admin_records_update($db, $config, rawurldecode($m[1]));
}
if ($method === 'DELETE' && preg_match('#^/admin/records/([^/]+)$#', $route, $m)) {
    handle_admin_records_delete($db, $config, rawurldecode($m[1]));
}

// === Файли / Пакети імпорту ===
if ($method === 'POST' && $route === '/admin/files/preview') {
    handle_admin_files_preview($db, $config);
}
if ($method === 'POST' && $route === '/admin/files/commit') {
    handle_admin_files_commit($db, $config);
}
if ($method === 'GET' && preg_match('#^/admin/files/(\d+)/export$#', $route, $m)) {
    handle_admin_files_export($db, $config, $m[1]);
}
if ($method === 'GET' && $route === '/admin/files') {
    handle_admin_files_list($db, $config);
}
if ($method === 'PATCH' && preg_match('#^/admin/files/(\d+)$#', $route, $m)) {
    handle_admin_files_update($db, $config, $m[1]);
}
if ($method === 'DELETE' && preg_match('#^/admin/files/(\d+)$#', $route, $m)) {
    handle_admin_files_delete($db, $config, $m[1]);
}

// === Експорт / Бекап / Аудит / Користувачі ===
if ($method === 'GET' && $route === '/admin/export') {
    handle_admin_export($db, $config);
}
if ($method === 'GET' && $route === '/admin/backup') {
    handle_admin_backup($db, $config);
}
if ($method === 'GET' && $route === '/admin/audit-logs') {
    handle_admin_audit_logs($db, $config);
}
if ($method === 'GET' && $route === '/admin/users') {
    handle_admin_users_list($db, $config);
}
if ($method === 'POST' && $route === '/admin/users') {
    handle_admin_users_create($db, $config);
}
if ($method === 'PATCH' && preg_match('#^/admin/users/(\d+)$#', $route, $m)) {
    handle_admin_users_update($db, $config, $m[1]);
}

// Невідомий API-маршрут
send_error(404, 'Not Found', 'Запитаний API-маршрут не знайдено.');
