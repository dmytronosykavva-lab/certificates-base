<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Маршрути авторизації: /api/admin/auth/*
 */

function handle_auth_login(DbConnection $db, array $config): void
{
    $body = read_json_body();
    $username = isset($body['username']) && is_string($body['username']) ? trim($body['username']) : '';
    $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
    $ip = extract_client_ip($config);

    if ($username === '' || $password === '') {
        send_error(400, 'Bad Request', 'Введіть логін та пароль.');
    }

    $rateCheck = check_login_allowed($db, $config, $ip, $username);
    if (empty($rateCheck['allowed'])) {
        $retryAfterSec = (int)$rateCheck['retryAfterSec'];
        log_audit($db, $config, [
            'adminUsername' => $username,
            'action' => 'login_failed',
            'entityType' => 'auth',
            'details' => [
                'reason' => 'rate_limit_exceeded',
                'retryAfterSec' => $retryAfterSec,
            ],
        ]);
        send_error(
            429,
            'Too Many Requests',
            'Забагато невдалих спроб входу. Повторіть через ' . (int)ceil($retryAfterSec / 60) . ' хв.',
            ['retryAfterSec' => $retryAfterSec]
        );
    }

    $admin = $db->queryOne(
        'SELECT * FROM `admins` WHERE `username` = ? LIMIT 1',
        [$username]
    );

    if ($admin === null) {
        record_login_failure($db, $ip, $username);
        log_audit($db, $config, [
            'adminUsername' => $username,
            'action' => 'login_failed',
            'entityType' => 'auth',
            'details' => ['reason' => 'invalid_credentials'],
        ]);
        send_error(401, 'Unauthorized', 'Невірний логін або пароль.');
    }

    if ((int)$admin['is_active'] !== 1) {
        record_login_failure($db, $ip, $username);
        log_audit($db, $config, [
            'adminId' => (int)$admin['id'],
            'adminUsername' => (string)$admin['username'],
            'action' => 'login_failed',
            'entityType' => 'auth',
            'details' => ['reason' => 'account_disabled'],
        ]);
        send_error(403, 'Forbidden', 'Обліковий запис адміністратора деактивовано.');
    }

    if (!verify_password($password, (string)$admin['password_hash'])) {
        record_login_failure($db, $ip, $username);
        log_audit($db, $config, [
            'adminId' => (int)$admin['id'],
            'adminUsername' => (string)$admin['username'],
            'action' => 'login_failed',
            'entityType' => 'auth',
            'details' => ['reason' => 'invalid_password'],
        ]);
        send_error(401, 'Unauthorized', 'Невірний логін або пароль.');
    }

    clear_login_failures($db, $ip, $username);
    $db->execute(
        'UPDATE `admins` SET `last_login_at` = ? WHERE `id` = ?',
        [now_iso(), (int)$admin['id']]
    );

    $token = sign_session_token($admin, $config);
    set_session_cookie($token, $config);

    log_audit($db, $config, [
        'adminId' => (int)$admin['id'],
        'adminUsername' => (string)$admin['username'],
        'action' => 'login_success',
        'entityType' => 'auth',
        'entityId' => (int)$admin['id'],
    ]);

    send_json([
        'admin' => [
            'id' => (int)$admin['id'],
            'username' => (string)$admin['username'],
            'fullName' => (string)$admin['full_name'],
            'role' => (string)$admin['role'],
        ],
    ], 200, true);
}

function handle_auth_logout(DbConnection $db, array $config): void
{
    $cookieName = get_session_cookie_name($config);
    $token = isset($_COOKIE[$cookieName]) ? (string)$_COOKIE[$cookieName] : null;
    $payload = verify_session_token($token, $config);
    if ($payload !== null) {
        log_audit($db, $config, [
            'adminId' => (int)$payload['sub'],
            'adminUsername' => (string)$payload['username'],
            'action' => 'logout',
            'entityType' => 'auth',
            'entityId' => (int)$payload['sub'],
        ]);
    }
    clear_session_cookie($config);
    send_json(['ok' => true], 200, true);
}

function handle_auth_me(DbConnection $db, array $config): void
{
    $admin = require_auth($db, $config);
    send_json(['admin' => $admin], 200, true);
}

function handle_auth_change_password(DbConnection $db, array $config): void
{
    $admin = require_auth($db, $config);
    $body = read_json_body();
    $currentPassword = isset($body['currentPassword']) && is_string($body['currentPassword']) ? $body['currentPassword'] : '';
    $newPassword = isset($body['newPassword']) && is_string($body['newPassword']) ? $body['newPassword'] : '';

    if ($currentPassword === '' || $newPassword === '') {
        send_error(400, 'Bad Request', 'Вкажіть поточний і новий паролі.');
    }
    if (mb_len($newPassword) < 10) {
        send_error(400, 'Bad Request', 'Новий пароль повинен містити щонайменше 10 символів.');
    }

    $row = $db->queryOne(
        'SELECT `id`, `username`, `password_hash` FROM `admins` WHERE `id` = ? LIMIT 1',
        [(int)$admin['id']]
    );

    if ($row === null || !verify_password($currentPassword, (string)$row['password_hash'])) {
        send_error(401, 'Unauthorized', 'Поточний пароль вказано невірно.');
    }

    $newHash = hash_password($newPassword);
    $db->execute(
        'UPDATE `admins` SET `password_hash` = ? WHERE `id` = ?',
        [$newHash, (int)$admin['id']]
    );

    $refreshedToken = sign_session_token($admin, $config);
    set_session_cookie($refreshedToken, $config);

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'password_change',
        'entityType' => 'admin',
        'entityId' => (int)$admin['id'],
    ]);

    send_json(['ok' => true, 'message' => 'Пароль успішно змінено.'], 200, true);
}
