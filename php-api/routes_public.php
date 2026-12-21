<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Публічні Read-Only маршрути: /api/health, /api/certificates, /api/certificates/:id.
 */

function handle_public_health(?DbConnection $db, ?string $dbError = null): void
{
    $extensions = get_php_extensions_status();

    if ($db === null) {
        send_json([
            'status' => 'error',
            'database' => 'unavailable',
            'driver' => 'none',
            'phpVersion' => PHP_VERSION,
            'mysqlVersion' => null,
            'extensions' => $extensions,
            'message' => $dbError !== null ? $dbError : 'Database check failed',
            'timestamp' => now_iso(),
        ], 503, true);
    }

    try {
        $publishedCerts = (int)$db->queryValue(
            "SELECT COUNT(*) FROM `certificates` WHERE `status` = 'published' AND `deleted_at` IS NULL"
        );
        $publishedBatches = (int)$db->queryValue(
            "SELECT COUNT(*) FROM `import_batches` WHERE `status` = 'published'"
        );

        send_json([
            'status' => 'ok',
            'database' => 'connected',
            'driver' => $db->getDriverName(),
            'phpVersion' => PHP_VERSION,
            'mysqlVersion' => $db->getServerVersion(),
            'extensions' => $extensions,
            'publishedCertificates' => $publishedCerts,
            'publishedBatches' => $publishedBatches,
            'timestamp' => now_iso(),
        ], 200, true);
    } catch (Throwable $e) {
        send_json([
            'status' => 'error',
            'database' => 'unavailable',
            'driver' => $db->getDriverName(),
            'phpVersion' => PHP_VERSION,
            'mysqlVersion' => $db->getServerVersion(),
            'extensions' => $extensions,
            'message' => $e->getMessage(),
            'timestamp' => now_iso(),
        ], 503, true);
    }
}

function handle_public_certificates_list(DbConnection $db): void
{
    $q = isset($_GET['q']) && is_string($_GET['q']) ? trim($_GET['q']) : '';
    $year = isset($_GET['year']) && is_string($_GET['year']) ? trim($_GET['year']) : '';
    $department = isset($_GET['department']) && is_string($_GET['department']) ? trim($_GET['department']) : '';
    $period = isset($_GET['period']) && is_string($_GET['period']) ? trim($_GET['period']) : '';

    $pageNum = isset($_GET['page']) ? max(1, (int)$_GET['page']) : 1;
    $limitRaw = isset($_GET['limit']) ? (int)$_GET['limit'] : 30;
    $limitNum = min(200, max(1, $limitRaw > 0 ? $limitRaw : 30));
    $offset = ($pageNum - 1) * $limitNum;

    $whereClauses = ["`status` = 'published'", '`deleted_at` IS NULL'];
    $params = [];

    if ($q !== '') {
        $whereClauses[] = "`search_text` LIKE ? ESCAPE '!'";
        $params[] = '%' . escape_like(mb_lower($q)) . '%';
    }
    if ($year !== '') {
        $whereClauses[] = '`year` = ?';
        $params[] = $year;
    }
    if ($department !== '') {
        // utf8mb4_unicode_ci вже регістронезалежне, додатково нормалізуємо регістр
        $whereClauses[] = '(`department` = ? OR `faculty_group` = ?)';
        $params[] = $department;
        $params[] = $department;
    }
    if ($period !== '') {
        $whereClauses[] = '(`period` = ? OR `issue_date` = ?)';
        $params[] = $period;
        $params[] = $period;
    }

    $whereSql = implode(' AND ', $whereClauses);

    $total = (int)$db->queryValue('SELECT COUNT(*) FROM `certificates` WHERE ' . $whereSql, $params);

    $listParams = array_merge($params, [$limitNum, $offset]);
    $rows = $db->queryAll(
        "SELECT * FROM `certificates`
         WHERE {$whereSql}
         ORDER BY CASE WHEN `source_type` = 'structured' THEN 0 ELSE 1 END, `year` DESC, `full_name` ASC
         LIMIT ? OFFSET ?",
        $listParams
    );

    $yearsRows = $db->queryAll(
        "SELECT DISTINCT `year` FROM `certificates`
         WHERE `status` = 'published' AND `deleted_at` IS NULL AND `year` != ''
         ORDER BY `year` DESC"
    );
    $deptRows = $db->queryAll(
        "SELECT DISTINCT `department` FROM `certificates`
         WHERE `status` = 'published' AND `deleted_at` IS NULL AND `department` != ''
         ORDER BY `department` ASC"
    );
    $periodRows = $db->queryAll(
        "SELECT DISTINCT `period` FROM `certificates`
         WHERE `status` = 'published' AND `deleted_at` IS NULL AND `period` != ''
         ORDER BY `period` ASC"
    );

    $items = [];
    foreach ($rows as $row) {
        $items[] = to_public_dto($row);
    }

    $years = [];
    foreach ($yearsRows as $r) {
        $years[] = (string)$r['year'];
    }
    $departments = [];
    foreach ($deptRows as $r) {
        $departments[] = (string)$r['department'];
    }
    $periods = [];
    foreach ($periodRows as $r) {
        $periods[] = (string)$r['period'];
    }

    send_json([
        'items' => $items,
        'pagination' => [
            'page' => $pageNum,
            'limit' => $limitNum,
            'total' => $total,
            'totalPages' => max(1, (int)ceil($total / $limitNum)),
        ],
        'meta' => [
            'years' => $years,
            'departments' => $departments,
            'periods' => $periods,
        ],
    ], 200, false);
}

function handle_public_certificate_by_id(DbConnection $db, string $id): void
{
    $cleanId = trim($id);
    if ($cleanId === '') {
        send_error(400, 'Bad Request', 'Не вказано ID документа.');
    }

    $row = $db->queryOne(
        "SELECT * FROM `certificates`
         WHERE `id` = ? AND `status` = 'published' AND `deleted_at` IS NULL
         LIMIT 1",
        [$cleanId]
    );

    if ($row === null) {
        send_error(404, 'Not Found', 'Документ не знайдено або його знято з публікації.');
    }

    send_json(['item' => to_public_dto($row)], 200, false);
}
