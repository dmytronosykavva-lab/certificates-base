<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Аутентифікація, підписані HMAC-SHA256 cookie-сесії та rate-limiting у MySQL.
 */

function base64url_encode(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

/**
 * @param string $data
 * @return string|false
 */
function base64url_decode(string $data)
{
    $remainder = strlen($data) % 4;
    if ($remainder > 0) {
        $data .= str_repeat('=', 4 - $remainder);
    }
    return base64_decode(strtr($data, '-_', '+/'), true);
}

function get_session_secret(array $config): string
{
    $secret = isset($config['security']['session_secret'])
        ? trim((string)$config['security']['session_secret'])
        : '';
    $placeholder = 'REPLACE_WITH_AT_LEAST_64_HEX_CHARACTERS_RANDOM_SECRET';
    if ($secret === '' || strlen($secret) < 32 || $secret === $placeholder) {
        throw new RuntimeException(
            'Небезпечна або відсутня конфігурація session_secret в api/config.php (потрібно щонайменше 32 символи).'
        );
    }
    return $secret;
}

function get_session_cookie_name(array $config): string
{
    return isset($config['security']['session_cookie_name']) && $config['security']['session_cookie_name'] !== ''
        ? (string)$config['security']['session_cookie_name']
        : 'karazin_admin_session';
}

function get_session_ttl(array $config): int
{
    $ttl = isset($config['security']['session_ttl_seconds'])
        ? (int)$config['security']['session_ttl_seconds']
        : 28800;
    return $ttl > 0 ? $ttl : 28800;
}

function sign_session_token(array $admin, array $config): string
{
    $secret = get_session_secret($config);
    $now = time();
    $payload = [
        'sub' => (int)$admin['id'],
        'username' => (string)$admin['username'],
        'role' => (string)$admin['role'],
        'iat' => $now,
        'exp' => $now + get_session_ttl($config),
    ];
    $encoded = base64url_encode((string)json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    $sig = base64url_encode(hash_hmac('sha256', $encoded, $secret, true));
    return $encoded . '.' . $sig;
}

/**
 * @param string|null $token
 * @param array $config
 * @return array|null
 */
function verify_session_token(?string $token, array $config): ?array
{
    if ($token === null || $token === '') {
        return null;
    }

    try {
        $secret = get_session_secret($config);
    } catch (Throwable $e) {
        return null;
    }

    $parts = explode('.', $token);
    if (count($parts) !== 2) {
        return null;
    }

    $encoded = $parts[0];
    $providedSig = $parts[1];
    if ($encoded === '' || $providedSig === '') {
        return null;
    }

    $expectedSig = base64url_encode(hash_hmac('sha256', $encoded, $secret, true));
    if (!hash_equals($expectedSig, $providedSig)) {
        return null;
    }

    $decodedJson = base64url_decode($encoded);
    if ($decodedJson === false) {
        return null;
    }

    $payload = json_decode($decodedJson, true);
    if (!is_array($payload)) {
        return null;
    }

    if (
        !isset($payload['sub'], $payload['username'], $payload['exp']) ||
        !is_int($payload['sub']) ||
        !is_string($payload['username']) ||
        !is_int($payload['exp'])
    ) {
        return null;
    }

    if ($payload['exp'] <= time()) {
        return null;
    }

    return $payload;
}

function set_session_cookie(string $token, array $config): void
{
    $name = get_session_cookie_name($config);
    $expires = time() + get_session_ttl($config);
    $secure = is_https_request();
    setcookie($name, $token, [
        'expires' => $expires,
        'path' => '/',
        'domain' => '',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function clear_session_cookie(array $config): void
{
    $name = get_session_cookie_name($config);
    $secure = is_https_request();
    setcookie($name, '', [
        'expires' => time() - 3600,
        'path' => '/',
        'domain' => '',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function hash_password(string $password): string
{
    $hash = password_hash($password, PASSWORD_DEFAULT);
    if ($hash === false) {
        throw new RuntimeException('Не вдалося згенерувати хеш пароля.');
    }
    return $hash;
}

function verify_password(string $password, string $storedHash): bool
{
    if ($storedHash === '') {
        return false;
    }
    return password_verify($password, $storedHash);
}

/**
 * Перевіряє автентифікацію адміністратора за cookie-сесією.
 * У разі помилки завершує запит із HTTP 401.
 *
 * @param DbConnection $db
 * @param array $config
 * @return array
 */
function require_auth(DbConnection $db, array $config): array
{
    $cookieName = get_session_cookie_name($config);
    $token = isset($_COOKIE[$cookieName]) ? (string)$_COOKIE[$cookieName] : null;
    $payload = verify_session_token($token, $config);

    if ($payload === null) {
        send_error(401, 'Unauthorized', 'Необхідна авторизація адміністратора.');
    }

    $row = $db->queryOne(
        'SELECT `id`, `username`, `full_name`, `role`, `is_active`
         FROM `admins`
         WHERE `id` = ?
         LIMIT 1',
        [(int)$payload['sub']]
    );

    if ($row === null || (int)$row['is_active'] !== 1) {
        clear_session_cookie($config);
        send_error(401, 'Unauthorized', 'Сесія недійсна або обліковий запис деактивовано.');
    }

    return [
        'id' => (int)$row['id'],
        'username' => (string)$row['username'],
        'fullName' => (string)$row['full_name'],
        'role' => (string)$row['role'],
    ];
}

/**
 * Перевіряє наявність ролі superadmin.
 *
 * @param array $admin
 */
function require_superadmin(array $admin): void
{
    if (!isset($admin['role']) || $admin['role'] !== 'superadmin') {
        send_error(403, 'Forbidden', 'Ця операція доступна лише для суперадміністратора.');
    }
}

/**
 * Перевірка ліміту невдалих спроб входу (5 спроб / 15 хв на IP або IP+логін) у таблиці login_attempts.
 *
 * @param DbConnection $db
 * @param array $config
 * @param string $ip
 * @param string $username
 * @return array
 */
function check_login_allowed(DbConnection $db, array $config, string $ip, string $username): array
{
    $window = isset($config['security']['rate_limit_window_seconds'])
        ? (int)$config['security']['rate_limit_window_seconds']
        : 900;
    $maxAttempts = isset($config['security']['rate_limit_max_attempts'])
        ? (int)$config['security']['rate_limit_max_attempts']
        : 5;

    $now = time();
    $cutoff = $now - $window;
    $cleanIp = $ip !== '' ? substr($ip, 0, 64) : 'unknown';
    $cleanUser = mb_sub(mb_lower(trim($username)), 0, 100);

    // Прибираємо застарілі записи
    $db->execute('DELETE FROM `login_attempts` WHERE `attempted_at` <= ?', [$cutoff]);

    $ipStat = $db->queryOne(
        'SELECT COUNT(*) AS `cnt`, MIN(`attempted_at`) AS `oldest`
         FROM `login_attempts`
         WHERE `ip_address` = ? AND `attempted_at` > ?',
        [$cleanIp, $cutoff]
    );

    $maxRetryAfter = 0;
    if ($ipStat !== null && (int)$ipStat['cnt'] >= $maxAttempts) {
        $oldest = (int)$ipStat['oldest'];
        $retry = max(1, ($oldest + $window) - $now);
        if ($retry > $maxRetryAfter) {
            $maxRetryAfter = $retry;
        }
    }

    if ($cleanUser !== '') {
        $userStat = $db->queryOne(
            'SELECT COUNT(*) AS `cnt`, MIN(`attempted_at`) AS `oldest`
             FROM `login_attempts`
             WHERE `ip_address` = ? AND `username` = ? AND `attempted_at` > ?',
            [$cleanIp, $cleanUser, $cutoff]
        );
        if ($userStat !== null && (int)$userStat['cnt'] >= $maxAttempts) {
            $oldest = (int)$userStat['oldest'];
            $retry = max(1, ($oldest + $window) - $now);
            if ($retry > $maxRetryAfter) {
                $maxRetryAfter = $retry;
            }
        }
    }

    return [
        'allowed' => $maxRetryAfter === 0,
        'retryAfterSec' => $maxRetryAfter,
    ];
}

function record_login_failure(DbConnection $db, string $ip, string $username): void
{
    $cleanIp = $ip !== '' ? substr($ip, 0, 64) : 'unknown';
    $cleanUser = mb_sub(mb_lower(trim($username)), 0, 100);
    $db->execute(
        'INSERT INTO `login_attempts` (`ip_address`, `username`, `attempted_at`) VALUES (?, ?, ?)',
        [$cleanIp, $cleanUser, time()]
    );
}

function clear_login_failures(DbConnection $db, string $ip, string $username): void
{
    $cleanIp = $ip !== '' ? substr($ip, 0, 64) : 'unknown';
    $cleanUser = mb_sub(mb_lower(trim($username)), 0, 100);
    if ($cleanUser !== '') {
        $db->execute(
            'DELETE FROM `login_attempts` WHERE `ip_address` = ? AND `username` = ?',
            [$cleanIp, $cleanUser]
        );
    }
    $db->execute('DELETE FROM `login_attempts` WHERE `ip_address` = ?', [$cleanIp]);
}
