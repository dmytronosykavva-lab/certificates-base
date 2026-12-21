<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Адмін-маршрути статистики та CRUD записів: /api/admin/stats, /api/admin/records/*
 */

function handle_admin_stats(DbConnection $db, array $config): void
{
    require_auth($db, $config);

    $statusCounts = $db->queryOne(
        "SELECT
            COALESCE(SUM(CASE WHEN `deleted_at` IS NULL THEN 1 ELSE 0 END), 0) AS `totalActive`,
            COALESCE(SUM(CASE WHEN `status` = 'published' AND `deleted_at` IS NULL THEN 1 ELSE 0 END), 0) AS `published`,
            COALESCE(SUM(CASE WHEN `status` = 'draft' AND `deleted_at` IS NULL THEN 1 ELSE 0 END), 0) AS `draft`,
            COALESCE(SUM(CASE WHEN `status` = 'archived' AND `deleted_at` IS NULL THEN 1 ELSE 0 END), 0) AS `archived`,
            COALESCE(SUM(CASE WHEN `deleted_at` IS NOT NULL THEN 1 ELSE 0 END), 0) AS `trash`
         FROM `certificates`"
    );

    $batchCounts = $db->queryOne(
        "SELECT
            COUNT(*) AS `totalBatches`,
            COALESCE(SUM(CASE WHEN `status` = 'published' THEN 1 ELSE 0 END), 0) AS `publishedBatches`,
            COALESCE(SUM(CASE WHEN `status` = 'draft' THEN 1 ELSE 0 END), 0) AS `draftBatches`,
            COALESCE(SUM(CASE WHEN `status` = 'archived' THEN 1 ELSE 0 END), 0) AS `archivedBatches`
         FROM `import_batches`"
    );

    $potentialDuplicates = (int)$db->queryValue(
        "SELECT COALESCE(SUM(`dup_groups`.`cnt` - 1), 0) AS `potentialDuplicates`
         FROM (
             SELECT COUNT(*) AS `cnt`
             FROM `certificates`
             WHERE `deleted_at` IS NULL AND `dup_key` != ''
             GROUP BY `dup_key`
             HAVING COUNT(*) > 1
         ) AS `dup_groups`"
    );

    $byYearRows = $db->queryAll(
        "SELECT `year`, COUNT(*) AS `count`
         FROM `certificates`
         WHERE `deleted_at` IS NULL
         GROUP BY `year`
         ORDER BY `year` DESC"
    );

    $byDeptRows = $db->queryAll(
        "SELECT
            CASE WHEN `department` = '' THEN 'Не вказано' ELSE `department` END AS `department`,
            COUNT(*) AS `count`
         FROM `certificates`
         WHERE `deleted_at` IS NULL
         GROUP BY CASE WHEN `department` = '' THEN 'Не вказано' ELSE `department` END
         ORDER BY `count` DESC
         LIMIT 15"
    );

    $recentImportRows = $db->queryAll(
        'SELECT b.*, a.`username` AS `uploaded_by_username`
         FROM `import_batches` b
         LEFT JOIN `admins` a ON a.`id` = b.`uploaded_by`
         ORDER BY b.`created_at` DESC
         LIMIT 10'
    );

    $recentAuditRows = $db->queryAll(
        'SELECT * FROM `audit_logs` ORDER BY `id` DESC LIMIT 5'
    );

    $byYear = [];
    foreach ($byYearRows as $r) {
        $byYear[] = [
            'year' => (string)$r['year'],
            'count' => (int)$r['count'],
        ];
    }

    $byDepartment = [];
    foreach ($byDeptRows as $r) {
        $byDepartment[] = [
            'department' => (string)$r['department'],
            'count' => (int)$r['count'],
        ];
    }

    $recentImports = [];
    foreach ($recentImportRows as $r) {
        $recentImports[] = to_batch_dto($r);
    }

    $recentAuditLogs = [];
    foreach ($recentAuditRows as $r) {
        $details = null;
        if (isset($r['details_json']) && $r['details_json'] !== null && $r['details_json'] !== '') {
            $decoded = json_decode((string)$r['details_json'], true);
            $details = (json_last_error() === JSON_ERROR_NONE) ? $decoded : (string)$r['details_json'];
        }
        $recentAuditLogs[] = [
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
        'counts' => [
            'totalActive' => $statusCounts !== null ? (int)$statusCounts['totalActive'] : 0,
            'published' => $statusCounts !== null ? (int)$statusCounts['published'] : 0,
            'draft' => $statusCounts !== null ? (int)$statusCounts['draft'] : 0,
            'archived' => $statusCounts !== null ? (int)$statusCounts['archived'] : 0,
            'trash' => $statusCounts !== null ? (int)$statusCounts['trash'] : 0,
            'totalBatches' => $batchCounts !== null ? (int)$batchCounts['totalBatches'] : 0,
            'publishedBatches' => $batchCounts !== null ? (int)$batchCounts['publishedBatches'] : 0,
            'draftBatches' => $batchCounts !== null ? (int)$batchCounts['draftBatches'] : 0,
            'archivedBatches' => $batchCounts !== null ? (int)$batchCounts['archivedBatches'] : 0,
            'potentialDuplicates' => $potentialDuplicates,
        ],
        'byYear' => $byYear,
        'byDepartment' => $byDepartment,
        'recentImports' => $recentImports,
        'recentAuditLogs' => $recentAuditLogs,
    ], 200, true);
}

/**
 * Спільний фільтр для /api/admin/records та /api/admin/export.
 *
 * @param array $query
 * @return array ['whereSql' => string, 'params' => array]
 */
function build_admin_records_filter(array $query): array
{
    $q = isset($query['q']) && is_string($query['q']) ? trim($query['q']) : '';
    $status = isset($query['status']) && is_string($query['status']) ? trim($query['status']) : '';
    $batchId = isset($query['batchId']) ? (int)$query['batchId'] : 0;
    $year = isset($query['year']) && is_string($query['year']) ? trim($query['year']) : '';
    $department = isset($query['department']) && is_string($query['department']) ? trim($query['department']) : '';
    $duplicatesOnly = isset($query['duplicatesOnly']) && $query['duplicatesOnly'] === 'true';
    $trash = isset($query['trash']) && $query['trash'] === 'true';

    $clauses = [$trash ? '`deleted_at` IS NOT NULL' : '`deleted_at` IS NULL'];
    $params = [];

    if ($q !== '') {
        $clauses[] = "`search_text` LIKE ? ESCAPE '!'";
        $params[] = '%' . escape_like(mb_lower($q)) . '%';
    }
    if ($status !== '' && is_valid_status($status)) {
        $clauses[] = '`status` = ?';
        $params[] = $status;
    }
    if ($batchId > 0) {
        $clauses[] = '`batch_id` = ?';
        $params[] = $batchId;
    }
    if ($year !== '') {
        $clauses[] = '`year` = ?';
        $params[] = $year;
    }
    if ($department !== '') {
        $clauses[] = '(`department` = ? OR `faculty_group` = ?)';
        $params[] = $department;
        $params[] = $department;
    }
    if ($duplicatesOnly && !$trash) {
        $clauses[] = "`dup_key` != '' AND `dup_key` IN (
            SELECT `dup_sub`.`dup_key` FROM (
                SELECT `dup_key`
                FROM `certificates`
                WHERE `deleted_at` IS NULL AND `dup_key` != ''
                GROUP BY `dup_key`
                HAVING COUNT(*) > 1
            ) AS `dup_sub`
        )";
    }

    return [
        'whereSql' => implode(' AND ', $clauses),
        'params' => $params,
    ];
}

function handle_admin_records_list(DbConnection $db, array $config): void
{
    require_auth($db, $config);

    $pageNum = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
    $limitRaw = isset($_GET['limit']) ? (int)$_GET['limit'] : 30;
    $limitNum = min(200, max(1, $limitRaw > 0 ? $limitRaw : 30));
    $offset = ($pageNum - 1) * $limitNum;

    $filter = build_admin_records_filter($_GET);
    $whereSql = $filter['whereSql'];
    $params = $filter['params'];

    $total = (int)$db->queryValue('SELECT COUNT(*) FROM `certificates` WHERE ' . $whereSql, $params);

    $listParams = array_merge($params, [$limitNum, $offset]);
    $rows = $db->queryAll(
        "SELECT * FROM `certificates`
         WHERE {$whereSql}
         ORDER BY `updated_at` DESC, `full_name` ASC
         LIMIT ? OFFSET ?",
        $listParams
    );

    // Швидка індексована перевірка дублікатів лише для записів поточної сторінки
    $pageDupKeys = [];
    foreach ($rows as $r) {
        if (($r['deleted_at'] === null || $r['deleted_at'] === '') && !empty($r['dup_key'])) {
            $pageDupKeys[(string)$r['dup_key']] = true;
        }
    }

    $duplicateKeySet = [];
    if (!empty($pageDupKeys)) {
        $keys = array_keys($pageDupKeys);
        $placeholders = implode(', ', array_fill(0, count($keys), '?'));
        $dupRows = $db->queryAll(
            "SELECT `dup_key` FROM `certificates`
             WHERE `deleted_at` IS NULL AND `dup_key` IN ({$placeholders})
             GROUP BY `dup_key`
             HAVING COUNT(*) > 1",
            $keys
        );
        foreach ($dupRows as $d) {
            $duplicateKeySet[(string)$d['dup_key']] = true;
        }
    }

    $items = [];
    foreach ($rows as $r) {
        $dk = isset($r['dup_key']) ? (string)$r['dup_key'] : '';
        $isDup = ($dk !== '' && isset($duplicateKeySet[$dk]));
        $items[] = to_admin_dto($r, $isDup);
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

function handle_admin_records_create(DbConnection $db, array $config): void
{
    $admin = require_auth($db, $config);
    $body = read_json_body();

    $fullName = clean_text(isset($body['fullName']) ? $body['fullName'] : '');
    if ($fullName === '') {
        send_error(400, 'Bad Request', 'Поле ПІБ слухача є обов’язковим.');
    }

    $docTypeRaw = isset($body['documentType']) && is_string($body['documentType']) ? $body['documentType'] : 'certificate';
    $documentType = is_valid_document_type($docTypeRaw) ? $docTypeRaw : 'certificate';

    $statusRaw = isset($body['status']) && is_string($body['status']) ? $body['status'] : 'published';
    $status = is_valid_status($statusRaw) ? $statusRaw : 'published';

    $registrationNumber = clean_text(isset($body['registrationNumber']) ? $body['registrationNumber'] : '');
    $rawRegistrationNumber = clean_text(isset($body['rawRegistrationNumber']) ? $body['rawRegistrationNumber'] : '');
    if ($rawRegistrationNumber === '') {
        $rawRegistrationNumber = $registrationNumber;
    }
    $programTitle = clean_text(isset($body['programTitle']) ? $body['programTitle'] : '');
    $department = clean_text(isset($body['department']) ? $body['department'] : '');
    $facultyGroup = clean_text(isset($body['facultyGroup']) ? $body['facultyGroup'] : '');
    if ($facultyGroup === '') {
        $facultyGroup = $department;
    }
    $targetAudience = clean_text(isset($body['targetAudience']) ? $body['targetAudience'] : '');
    $hours = array_key_exists('hours', $body) && (is_int($body['hours']) || is_float($body['hours']))
        ? parse_nullable_float($body['hours'])
        : null;
    $ects = array_key_exists('ects', $body) && (is_int($body['ects']) || is_float($body['ects']))
        ? parse_nullable_float($body['ects'])
        : null;
    $volumeDisplay = clean_text(isset($body['volumeDisplay']) ? $body['volumeDisplay'] : '');
    $deliveryForm = clean_text(isset($body['deliveryForm']) ? $body['deliveryForm'] : '');
    $issueDate = clean_text(isset($body['issueDate']) ? $body['issueDate'] : '');
    $period = clean_text(isset($body['period']) ? $body['period'] : '');
    $year = clean_text(isset($body['year']) ? $body['year'] : '');
    if ($year === '') {
        $year = 'Не вказано';
    }
    $signedBy = clean_text(isset($body['signedBy']) ? $body['signedBy'] : '');
    $notes = clean_text(isset($body['notes']) ? $body['notes'] : '');

    $id = uuid_v4();
    $now = now_iso();
    $searchText = build_search_text([
        'fullName' => $fullName,
        'registrationNumber' => $registrationNumber,
        'rawRegistrationNumber' => $rawRegistrationNumber,
        'programTitle' => $programTitle,
        'department' => $department,
        'facultyGroup' => $facultyGroup,
        'targetAudience' => $targetAudience,
        'volumeDisplay' => $volumeDisplay,
        'deliveryForm' => $deliveryForm,
        'issueDate' => $issueDate,
        'period' => $period,
        'year' => $year,
        'signedBy' => $signedBy,
        'notes' => $notes,
        'documentType' => $documentType,
    ]);
    $dupKey = build_dup_key($registrationNumber, $fullName);

    $db->execute(
        "INSERT INTO `certificates` (
            `id`, `batch_id`, `source_type`, `document_type`,
            `registration_number`, `raw_registration_number`, `full_name`,
            `program_title`, `department`, `faculty_group`, `target_audience`,
            `hours`, `ects`, `volume_display`, `delivery_form`,
            `issue_date`, `period`, `year`, `signed_by`, `notes`,
            `status`, `search_text`, `dup_key`, `created_at`, `updated_at`, `deleted_at`
        ) VALUES (
            ?, NULL, 'manual', ?,
            ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?,
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, NULL
        )",
        [
            $id,
            $documentType,
            $registrationNumber,
            $rawRegistrationNumber,
            $fullName,
            $programTitle,
            $department,
            $facultyGroup,
            $targetAudience,
            $hours,
            $ects,
            $volumeDisplay,
            $deliveryForm,
            $issueDate,
            $period,
            $year,
            $signedBy,
            $notes,
            $status,
            $searchText,
            $dupKey,
            $now,
            $now,
        ]
    );

    $created = $db->queryOne('SELECT * FROM `certificates` WHERE `id` = ? LIMIT 1', [$id]);

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'record_create',
        'entityType' => 'certificate',
        'entityId' => $id,
        'details' => [
            'fullName' => $fullName,
            'registrationNumber' => $registrationNumber,
            'department' => $department,
            'year' => $year,
            'status' => $status,
        ],
    ]);

    send_json(['item' => to_admin_dto($created)], 201, true);
}

function handle_admin_records_update(DbConnection $db, array $config, string $id): void
{
    $admin = require_auth($db, $config);
    $cleanId = trim($id);
    $existing = $db->queryOne('SELECT * FROM `certificates` WHERE `id` = ? LIMIT 1', [$cleanId]);
    if ($existing === null) {
        send_error(404, 'Not Found', 'Запис не знайдено.');
    }

    $body = read_json_body();

    $fullName = array_key_exists('fullName', $body)
        ? clean_text($body['fullName'])
        : (string)$existing['full_name'];
    if ($fullName === '') {
        send_error(400, 'Bad Request', 'ПІБ не може бути порожнім.');
    }

    $documentType = (isset($body['documentType']) && is_string($body['documentType']) && is_valid_document_type($body['documentType']))
        ? $body['documentType']
        : (string)$existing['document_type'];

    if (isset($body['status']) && is_string($body['status']) && !is_valid_status($body['status'])) {
        send_error(400, 'Bad Request', 'Некоректний статус документа.');
    }
    $status = (isset($body['status']) && is_string($body['status']) && is_valid_status($body['status']))
        ? $body['status']
        : (string)$existing['status'];

    $registrationNumber = array_key_exists('registrationNumber', $body)
        ? clean_text($body['registrationNumber'])
        : (string)$existing['registration_number'];
    $rawRegistrationNumber = array_key_exists('rawRegistrationNumber', $body)
        ? clean_text($body['rawRegistrationNumber'])
        : (string)$existing['raw_registration_number'];
    $programTitle = array_key_exists('programTitle', $body)
        ? clean_text($body['programTitle'])
        : (string)$existing['program_title'];
    $department = array_key_exists('department', $body)
        ? clean_text($body['department'])
        : (string)$existing['department'];
    $facultyGroup = array_key_exists('facultyGroup', $body)
        ? clean_text($body['facultyGroup'])
        : (string)$existing['faculty_group'];
    $targetAudience = array_key_exists('targetAudience', $body)
        ? clean_text($body['targetAudience'])
        : (string)$existing['target_audience'];

    $hours = array_key_exists('hours', $body)
        ? ((is_int($body['hours']) || is_float($body['hours'])) ? parse_nullable_float($body['hours']) : null)
        : parse_nullable_float($existing['hours']);
    $ects = array_key_exists('ects', $body)
        ? ((is_int($body['ects']) || is_float($body['ects'])) ? parse_nullable_float($body['ects']) : null)
        : parse_nullable_float($existing['ects']);

    $volumeDisplay = array_key_exists('volumeDisplay', $body)
        ? clean_text($body['volumeDisplay'])
        : (string)$existing['volume_display'];
    $deliveryForm = array_key_exists('deliveryForm', $body)
        ? clean_text($body['deliveryForm'])
        : (string)$existing['delivery_form'];
    $issueDate = array_key_exists('issueDate', $body)
        ? clean_text($body['issueDate'])
        : (string)$existing['issue_date'];
    $period = array_key_exists('period', $body)
        ? clean_text($body['period'])
        : (string)$existing['period'];
    $year = array_key_exists('year', $body)
        ? clean_text($body['year'])
        : (string)$existing['year'];
    $signedBy = array_key_exists('signedBy', $body)
        ? clean_text($body['signedBy'])
        : (string)$existing['signed_by'];
    $notes = array_key_exists('notes', $body)
        ? clean_text($body['notes'])
        : (string)$existing['notes'];

    $now = now_iso();
    $searchText = build_search_text([
        'fullName' => $fullName,
        'registrationNumber' => $registrationNumber,
        'rawRegistrationNumber' => $rawRegistrationNumber,
        'programTitle' => $programTitle,
        'department' => $department,
        'facultyGroup' => $facultyGroup,
        'targetAudience' => $targetAudience,
        'volumeDisplay' => $volumeDisplay,
        'deliveryForm' => $deliveryForm,
        'issueDate' => $issueDate,
        'period' => $period,
        'year' => $year,
        'signedBy' => $signedBy,
        'notes' => $notes,
        'documentType' => $documentType,
    ]);
    $dupKey = build_dup_key($registrationNumber, $fullName);

    $db->execute(
        'UPDATE `certificates`
         SET `document_type` = ?, `registration_number` = ?, `raw_registration_number` = ?,
             `full_name` = ?, `program_title` = ?, `department` = ?, `faculty_group` = ?,
             `target_audience` = ?, `hours` = ?, `ects` = ?, `volume_display` = ?,
             `delivery_form` = ?, `issue_date` = ?, `period` = ?, `year` = ?,
             `signed_by` = ?, `notes` = ?, `status` = ?, `search_text` = ?, `dup_key` = ?, `updated_at` = ?
         WHERE `id` = ?',
        [
            $documentType,
            $registrationNumber,
            $rawRegistrationNumber,
            $fullName,
            $programTitle,
            $department,
            $facultyGroup,
            $targetAudience,
            $hours,
            $ects,
            $volumeDisplay,
            $deliveryForm,
            $issueDate,
            $period,
            $year,
            $signedBy,
            $notes,
            $status,
            $searchText,
            $dupKey,
            $now,
            $cleanId,
        ]
    );

    $updated = $db->queryOne('SELECT * FROM `certificates` WHERE `id` = ? LIMIT 1', [$cleanId]);

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'record_update',
        'entityType' => 'certificate',
        'entityId' => $cleanId,
        'details' => [
            'before' => to_admin_dto($existing),
            'after' => to_admin_dto($updated),
        ],
    ]);

    send_json(['item' => to_admin_dto($updated)], 200, true);
}

function handle_admin_records_delete(DbConnection $db, array $config, string $id): void
{
    $admin = require_auth($db, $config);
    $cleanId = trim($id);
    $permanent = isset($_GET['permanent']) && $_GET['permanent'] === 'true';

    if ($permanent && $admin['role'] !== 'superadmin') {
        send_error(403, 'Forbidden', 'Остаточне видалення з кошика доступне лише суперадміністратору.');
    }

    $existing = $db->queryOne('SELECT * FROM `certificates` WHERE `id` = ? LIMIT 1', [$cleanId]);
    if ($existing === null) {
        send_error(404, 'Not Found', 'Запис не знайдено.');
    }

    if ($permanent) {
        $db->execute('DELETE FROM `certificates` WHERE `id` = ?', [$cleanId]);
    } else {
        $now = now_iso();
        $db->execute(
            'UPDATE `certificates` SET `deleted_at` = ?, `updated_at` = ? WHERE `id` = ?',
            [$now, $now, $cleanId]
        );
    }

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'record_delete',
        'entityType' => 'certificate',
        'entityId' => $cleanId,
        'details' => [
            'mode' => $permanent ? 'permanent' : 'soft_trash',
            'fullName' => (string)$existing['full_name'],
            'registrationNumber' => (string)$existing['registration_number'],
        ],
    ]);

    send_json(['ok' => true, 'mode' => $permanent ? 'permanent' : 'soft'], 200, true);
}

function handle_admin_records_restore(DbConnection $db, array $config, string $id): void
{
    $admin = require_auth($db, $config);
    $cleanId = trim($id);

    $existing = $db->queryOne('SELECT * FROM `certificates` WHERE `id` = ? LIMIT 1', [$cleanId]);
    if ($existing === null) {
        send_error(404, 'Not Found', 'Запис не знайдено.');
    }

    $now = now_iso();
    $db->execute(
        'UPDATE `certificates` SET `deleted_at` = NULL, `updated_at` = ? WHERE `id` = ?',
        [$now, $cleanId]
    );

    $restored = $db->queryOne('SELECT * FROM `certificates` WHERE `id` = ? LIMIT 1', [$cleanId]);

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'record_restore',
        'entityType' => 'certificate',
        'entityId' => $cleanId,
        'details' => [
            'fullName' => (string)$restored['full_name'],
            'registrationNumber' => (string)$restored['registration_number'],
        ],
    ]);

    send_json(['item' => to_admin_dto($restored)], 200, true);
}

function handle_admin_records_bulk(DbConnection $db, array $config): void
{
    $admin = require_auth($db, $config);
    $body = read_json_body();

    $action = isset($body['action']) && is_string($body['action']) ? trim($body['action']) : '';
    $validActions = ['publish', 'draft', 'archive', 'delete', 'restore', 'permanent_delete'];
    if (!in_array($action, $validActions, true)) {
        send_error(400, 'Bad Request', 'Невідома масова дія.');
    }

    if (!isset($body['ids']) || !is_array($body['ids']) || count($body['ids']) === 0) {
        send_error(400, 'Bad Request', 'Не обрано жодного запису.');
    }

    if ($action === 'permanent_delete' && $admin['role'] !== 'superadmin') {
        send_error(403, 'Forbidden', 'Остаточне видалення записів доступне лише суперадміністратору.');
    }

    $ids = [];
    foreach ($body['ids'] as $rawId) {
        if (is_string($rawId)) {
            $trimmed = trim($rawId);
            if ($trimmed !== '') {
                $ids[] = $trimmed;
            }
        }
    }
    $ids = array_values(array_unique($ids));
    if (count($ids) === 0) {
        send_error(400, 'Bad Request', 'Порожній список коректних ID.');
    }

    $now = now_iso();
    $placeholders = implode(', ', array_fill(0, count($ids), '?'));
    $affected = 0;

    $db->beginTransaction();
    try {
        if ($action === 'publish' || $action === 'draft' || $action === 'archive') {
            $mappedStatus = $action === 'publish' ? 'published' : ($action === 'archive' ? 'archived' : 'draft');
            $params = array_merge([$mappedStatus, $now], $ids);
            $affected = $db->execute(
                "UPDATE `certificates` SET `status` = ?, `updated_at` = ? WHERE `id` IN ({$placeholders}) AND `deleted_at` IS NULL",
                $params
            );
        } elseif ($action === 'delete') {
            $params = array_merge([$now, $now], $ids);
            $affected = $db->execute(
                "UPDATE `certificates` SET `deleted_at` = ?, `updated_at` = ? WHERE `id` IN ({$placeholders}) AND `deleted_at` IS NULL",
                $params
            );
        } elseif ($action === 'restore') {
            $params = array_merge([$now], $ids);
            $affected = $db->execute(
                "UPDATE `certificates` SET `deleted_at` = NULL, `updated_at` = ? WHERE `id` IN ({$placeholders})",
                $params
            );
        } elseif ($action === 'permanent_delete') {
            $affected = $db->execute(
                "DELETE FROM `certificates` WHERE `id` IN ({$placeholders})",
                $ids
            );
        }
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'bulk_action',
        'entityType' => 'certificate',
        'details' => [
            'bulkAction' => $action,
            'requestedCount' => count($ids),
            'affectedCount' => $affected,
            'ids' => $ids,
        ],
    ]);

    send_json([
        'ok' => true,
        'action' => $action,
        'affected' => $affected,
    ], 200, true);
}
