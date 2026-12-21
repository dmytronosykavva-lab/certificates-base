<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Шаблон конфігурації для хостингу ХНУ (certificates-base.karazin.ua).
 *
 * Скопіюйте цей файл у api/config.php та заповніть реальними значеннями.
 * НІКОЛИ не додавайте api/config.php до Git!
 *
 * Для генерації випадкового session_secret (64 hex-символи) виконайте:
 *   openssl rand -hex 32
 * або в PHP CLI:
 *   php -r "echo bin2hex(random_bytes(32)) . PHP_EOL;"
 */
return [
    'db' => [
        'host' => 'localhost',
        'port' => 3306,
        'database' => 'certificates-base_db_01',
        'username' => 'REPLACE_WITH_DB_USER',
        'password' => 'REPLACE_WITH_DB_PASSWORD',
        'charset' => 'utf8mb4',
        'collation' => 'utf8mb4_unicode_ci',
        'socket' => '',
    ],
    'security' => [
        'session_secret' => 'REPLACE_WITH_AT_LEAST_64_HEX_CHARACTERS_RANDOM_SECRET',
        'session_cookie_name' => 'karazin_admin_session',
        'session_ttl_seconds' => 28800, // 8 годин
        'rate_limit_window_seconds' => 900, // 15 хвилин
        'rate_limit_max_attempts' => 5,
        'trust_proxy' => true,
    ],
    'uploads' => [
        'max_file_size_bytes' => 15728640, // 15 МБ
    ],
    'debug' => false,
];
