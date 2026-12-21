<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Адмін-маршрути експорту, бекапу, аудиту та користувачів:
 * /api/admin/export, /api/admin/backup, /api/admin/audit-logs, /api/admin/users/*
 */

function handle_admin_export(DbConnection $db, array $config): void
{
    require_auth($db, $config);

    $filter = build_admin_records_filter($_GET);
    $rows = $db->queryAll(
        'SELECT * FROM `certificates` WHERE ' . $filter['whereSql'] . ' ORDER BY `year` DESC, `full_name` ASC',
        $filter['params']
    );

    $stamp = gmdate('Y-m-d');
    stream_certificates_export($rows, 'karazin-registry-export-' . $stamp);
}

/**
 * Допоміжна функція генерації SQL-вставок батчами по 200 рядків.
 *
 * @param DbConnection $db
 * @param string $tableName
 * @param array $columns
 * @param array $rows
 * @param int $batchSize
 */
function stream_table_inserts_sql(DbConnection $db, string $tableName, array $columns, array $rows, int $batchSize = 200): void
{
    if (empty($rows)) {
        return;
    }

    $colSql = [];
    foreach ($columns as $col) {
        $colSql[] = '`' . $col . '`';
    }
    $colList = implode(', ', $colSql);
    $chunks = array_chunk($rows, $batchSize);

    foreach ($chunks as $chunk) {
        $valuesGroups = [];
        foreach ($chunk as $row) {
            $vals = [];
            foreach ($columns as $col) {
                $v = array_key_exists($col, $row) ? $row[$col] : null;
                $vals[] = $db->quoteSqlValue($v);
            }
            $valuesGroups[] = '(' . implode(', ', $vals) . ')';
        }
        echo 'INSERT INTO `' . $tableName . '` (' . $colList . ") VALUES\n";
        echo implode(",\n", $valuesGroups) . ";\n\n";
    }
}

function handle_admin_backup(DbConnection $db, array $config): void
{
    $admin = require_auth($db, $config);
    require_superadmin($admin);

    $format = isset($_GET['format']) && is_string($_GET['format']) ? strtolower(trim($_GET['format'])) : 'sql';
    $stamp = gmdate('Y-m-d\TH-i-s');

    if ($format === 'json') {
        $admins = $db->queryAll(
            'SELECT `id`, `username`, `full_name`, `role`, `is_active`, `last_login_at`, `created_at`
             FROM `admins` ORDER BY `id` ASC'
        );
        $batches = $db->queryAll('SELECT * FROM `import_batches` ORDER BY `id` ASC');
        $certificates = $db->queryAll('SELECT * FROM `certificates` ORDER BY `created_at` ASC');
        $auditLogs = $db->queryAll('SELECT * FROM `audit_logs` ORDER BY `id` DESC LIMIT 5000');

        log_audit($db, $config, [
            'admin' => $admin,
            'action' => 'backup_download',
            'entityType' => 'database',
            'details' => [
                'format' => 'json',
                'certificatesCount' => count($certificates),
            ],
        ]);

        $payload = [
            'exportedAt' => now_iso(),
            'driver' => $db->getDriverName(),
            'phpVersion' => PHP_VERSION,
            'mysqlVersion' => $db->getServerVersion(),
            'admins' => $admins,
            'importBatches' => $batches,
            'certificates' => $certificates,
            'auditLogs' => $auditLogs,
        ];

        $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT;
        if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
            $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
        }
        $json = json_encode($payload, $flags);

        send_security_headers(true);
        header('Content-Type: application/json; charset=utf-8');
        header('Content-Disposition: attachment; filename="karazin-registry-backup-' . $stamp . '.json"');
        echo $json !== false ? $json : '{}';
        exit;
    }

    // SQL-дамп MariaDB / MySQL (підтримує ?format=sql та fallback для ?format=sqlite)
    $admins = $db->queryAll('SELECT * FROM `admins` ORDER BY `id` ASC');
    $batches = $db->queryAll('SELECT * FROM `import_batches` ORDER BY `id` ASC');
    $certificates = $db->queryAll('SELECT * FROM `certificates` ORDER BY `created_at` ASC, `id` ASC');
    $auditLogs = $db->queryAll('SELECT * FROM `audit_logs` ORDER BY `id` ASC');

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'backup_download',
        'entityType' => 'database',
        'details' => [
            'format' => 'sql',
            'certificatesCount' => count($certificates),
        ],
    ]);

    send_security_headers(true);
    header('Content-Type: application/sql; charset=utf-8');
    header('Content-Disposition: attachment; filename="karazin-registry-backup-' . $stamp . '.sql"');

    echo "-- Karazin certificates-base SQL backup\n";
    echo '-- Exported at: ' . now_iso() . "\n";
    echo '-- Driver: ' . $db->getDriverName() . ' | DB: ' . $db->getServerVersion() . "\n\n";
    echo "SET NAMES utf8mb4;\n";
    echo "SET TIME_ZONE = '+00:00';\n";
    echo "SET FOREIGN_KEY_CHECKS = 0;\n";
    echo "SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';\n\n";

    $schemaFile = __DIR__ . '/schema.mysql.sql';
    if (is_file($schemaFile)) {
        $schemaSql = file_get_contents($schemaFile);
        if ($schemaSql !== false) {
            echo $schemaSql . "\n\n";
        }
    }

    echo "TRUNCATE TABLE `audit_logs`;\n";
    echo "TRUNCATE TABLE `certificates`;\n";
    echo "TRUNCATE TABLE `import_batches`;\n";
    echo "TRUNCATE TABLE `admins`;\n\n";

    stream_table_inserts_sql($db, 'admins', [
        'id', 'username', 'full_name', 'role', 'password_hash', 'is_active', 'last_login_at', 'created_at',
    ], $admins, 50);

    stream_table_inserts_sql($db, 'import_batches', [
        'id', 'original_filename', 'stored_filename', 'department', 'year',
        'records_count', 'status', 'uploaded_by', 'notes', 'source_key',
        'created_at', 'updated_at',
    ], $batches, 200);

    stream_table_inserts_sql($db, 'certificates', [
        'id', 'batch_id', 'source_type', 'document_type',
        'registration_number', 'raw_registration_number', 'full_name',
        'program_title', 'department', 'faculty_group', 'target_audience',
        'hours', 'ects', 'volume_display', 'delivery_form',
        'issue_date', 'period', 'year', 'signed_by', 'notes',
        'status', 'search_text', 'dup_key', 'created_at', 'updated_at', 'deleted_at',
    ], $certificates, 200);

    stream_table_inserts_sql($db, 'audit_logs', [
        'id', 'admin_id', 'admin_username', 'action', 'entity_type', 'entity_id',
        'details_json', 'ip_address', 'user_agent', 'created_at',
    ], $auditLogs, 200);

    echo "SET FOREIGN_KEY_CHECKS = 1;\n";
    exit;
}

function handle_admin_audit_logs(DbConnection $db, array $config): void
{
    require_auth($db, $config);

    $action = isset($_GET['action']) && is_string($_GET['action']) ? trim($_GET['action']) : '';
    $username = isset($_GET['username']) && is_string($_GET['username']) ? trim($_GET['username']) : '';
    $adminId = isset($_GET['adminId']) ? (int)$_GET['adminId'] : 0;
    $from = isset($_GET['from']) && is_string($_GET['from']) ? trim($_GET['from']) : '';
    $to = isset($_GET['to']) && is_string($_GET['to']) ? trim($_GET['to']) : '';

    $pageNum = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
    $limitRaw = isset($_GET['limit']) ? (int)$_GET['limit'] : 50;
    $limitNum = min(200, max(1, $limitRaw > 0 ? $limitRaw : 50));
    $offset = ($pageNum - 1) * $limitNum;

    $clauses = [];
    $params = [];

    if ($action !== '') {
        $clauses[] = '`action` = ?';
        $params[] = $action;
    }
    if ($username !== '') {
        $clauses[] = '`admin_username` = ?';
        $params[] = $username;
    }
    if ($adminId > 0) {
        $clauses[] = '`admin_id` = ?';
        $params[] = $adminId;
    }
    if ($from !== '') {
        $clauses[] = '`created_at` >= ?';
        $params[] = $from;
    }
    if ($to !== '') {
        $clauses[] = '`created_at` <= ?';
        $params[] = $to;
    }

    $whereSql = count($clauses) > 0 ? ('WHERE ' . implode(' AND ', $clauses)) : '';
    $total = (int)$db->queryValue('SELECT COUNT(*) FROM `audit_logs` ' . $whereSql, $params);

    $listParams = array_merge($params, [$limitNum, $offset]);
    $rows = $db->queryAll(
        "SELECT * FROM `audit_logs` {$whereSql} ORDER BY `id` DESC LIMIT ? OFFSET ?",
        $listParams
    );

    $items = [];
    foreach ($rows as $r) {
        $details = null;
        if (isset($r['details_json']) && $r['details_json'] !== null && $r['details_json'] !== '') {
            $decoded = json_decode((string)$r['details_json'], true);
            $details = (json_last_error() === JSON_ERROR_NONE) ? $decoded : (string)$r['details_json'];
        }
        $items[] = [
            'id' => (int)$r['id'],
            'adminId' => $r['admin_id'] !== null ? (int)$r['admin_id'] : null,
            'adminUsername' => (string)$r['admin_username'],
            'action' => (string)$r['action'],
            'entityType' => (string)$r['entity_type'],
            'entityId' => $r['entity_id'] !== null ? (string)$r['entity_id'] : null,
            'details' => $details,
            'ipAddress' => $r['ip_address'] !== null ? (string)$r['ip_address'] : null,
            'userAgent' => $r['user_agent'] !== null ? (string)$r['user_agent'] : null,
            'createdAt' => (string)$r['created_at'],
        ];
    }

    send_json([
        'items' => $items,
        'pagination' => [
            'page' => $pageNum,
            'limit' => $limitNum,
            'total' => $total,
            'totalPages' => max(1, (int)ceil($total / $limitNum)),
        ],
    ], 200, true);
}

function handle_admin_users_list(DbConnection $db, array $config): void
{
    $admin = require_auth($db, $config);
    require_superadmin($admin);

    $rows = $db->queryAll(
        'SELECT `id`, `username`, `full_name`, `role`, `is_active`, `last_login_at`, `created_at`
         FROM `admins`
         ORDER BY `id` ASC'
    );

    $items = [];
    foreach ($rows as $r) {
        $items[] = to_admin_user_dto($r);
    }

    send_json(['items' => $items], 200, true);
}

function handle_admin_users_create(DbConnection $db, array $config): void
{
    $admin = require_auth($db, $config);
    require_superadmin($admin);
    $body = read_json_body();

    $username = isset($body['username']) && is_string($body['username'])
        ? strtolower(trim($body['username']))
        : '';
    $fullName = clean_text(isset($body['fullName']) ? $body['fullName'] : '');
    $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
    $role = (isset($body['role']) && ($body['role'] === 'superadmin' || $body['role'] === 'moderator'))
        ? $body['role']
        : 'moderator';

    if ($username === '' || !preg_match('/^[a-z0-9._-]{3,40}$/', $username)) {
        send_error(400, 'Bad Request', 'Логін має містити 3–40 латинських літер, цифр або символів . _ -');
    }
    if ($fullName === '') {
        send_error(400, 'Bad Request', 'Вкажіть ПІБ адміністратора.');
    }
    if (mb_len($password) < 10) {
        send_error(400, 'Bad Request', 'Пароль повинен містити щонайменше 10 символів.');
    }

    $exists = $db->queryOne('SELECT `id` FROM `admins` WHERE `username` = ? LIMIT 1', [$username]);
    if ($exists !== null) {
        send_error(409, 'Conflict', 'Адміністратор з логіном "' . $username . '" вже існує.');
    }

    $hash = hash_password($password);
    $now = now_iso();
    $db->execute(
        'INSERT INTO `admins` (`username`, `full_name`, `role`, `password_hash`, `is_active`, `created_at`)
         VALUES (?, ?, ?, ?, 1, ?)',
        [$username, $fullName, $role, $hash, $now]
    );

    $newId = $db->lastInsertId();
    $created = $db->queryOne(
        'SELECT `id`, `username`, `full_name`, `role`, `is_active`, `last_login_at`, `created_at`
         FROM `admins` WHERE `id` = ? LIMIT 1',
        [$newId]
    );

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'admin_manage',
        'entityType' => 'admin',
        'entityId' => $newId,
        'details' => [
            'operation' => 'create',
            'username' => $username,
            'fullName' => $fullName,
            'role' => $role,
        ],
    ]);

    send_json(['user' => to_admin_user_dto($created)], 201, true);
}

function handle_admin_users_update(DbConnection $db, array $config, string $idRaw): void
{
    $admin = require_auth($db, $config);
    require_superadmin($admin);
    $userId = (int)$idRaw;
    if ($userId <= 0) {
        send_error(400, 'Bad Request', 'Некоректний ID користувача.');
    }

    $existing = $db->queryOne(
        'SELECT `id`, `username`, `full_name`, `role`, `is_active`, `last_login_at`, `created_at`
         FROM `admins` WHERE `id` = ? LIMIT 1',
        [$userId]
    );
    if ($existing === null) {
        send_error(404, 'Not Found', 'Адміністратора не знайдено.');
    }

    $body = read_json_body();
    $nextFullName = array_key_exists('fullName', $body)
        ? clean_text($body['fullName'])
        : (string)$existing['full_name'];
    if ($nextFullName === '') {
        send_error(400, 'Bad Request', 'ПІБ не може бути порожнім.');
    }

    $nextRole = (isset($body['role']) && ($body['role'] === 'superadmin' || $body['role'] === 'moderator'))
        ? $body['role']
        : (string)$existing['role'];
    $nextIsActive = (isset($body['isActive']) && is_bool($body['isActive']))
        ? ($body['isActive'] ? 1 : 0)
        : (int)$existing['is_active'];

    if ($userId === (int)$admin['id'] && ($nextIsActive === 0 || $nextRole !== 'superadmin')) {
        send_error(400, 'Bad Request', 'Не можна деактивувати власний обліковий запис або знизити свою роль.');
    }

    $newPasswordHash = null;
    if (isset($body['password']) && is_string($body['password']) && $body['password'] !== '') {
        if (mb_len($body['password']) < 10) {
            send_error(400, 'Bad Request', 'Пароль повинен містити щонайменше 10 символів.');
        }
        $newPasswordHash = hash_password($body['password']);
    }

    if ($newPasswordHash !== null) {
        $db->execute(
            'UPDATE `admins` SET `full_name` = ?, `role` = ?, `is_active` = ?, `password_hash` = ? WHERE `id` = ?',
            [$nextFullName, $nextRole, $nextIsActive, $newPasswordHash, $userId]
        );
    } else {
        $db->execute(
            'UPDATE `admins` SET `full_name` = ?, `role` = ?, `is_active` = ? WHERE `id` = ?',
            [$nextFullName, $nextRole, $nextIsActive, $userId]
        );
    }

    $updated = $db->queryOne(
        'SELECT `id`, `username`, `full_name`, `role`, `is_active`, `last_login_at`, `created_at`
         FROM `admins` WHERE `id` = ? LIMIT 1',
        [$userId]
    );

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'admin_manage',
        'entityType' => 'admin',
        'entityId' => $userId,
        'details' => [
            'operation' => 'update',
            'username' => (string)$existing['username'],
            'passwordReset' => $newPasswordHash !== null,
            'before' => [
                'fullName' => (string)$existing['full_name'],
                'role' => (string)$existing['role'],
                'isActive' => (int)$existing['is_active'] === 1,
            ],
            'after' => [
                'fullName' => $nextFullName,
                'role' => $nextRole,
                'isActive' => $nextIsActive === 1,
            ],
        ],
    ]);

    send_json(['user' => to_admin_user_dto($updated)], 200, true);
}
