<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Адмін-маршрути файлів / пакетів імпорту Excel: /api/admin/files/*
 */

function handle_admin_files_preview(DbConnection $db, array $config): void
{
    require_auth($db, $config);

    $contentType = isset($_SERVER['CONTENT_TYPE']) ? strtolower((string)$_SERVER['CONTENT_TYPE']) : '';

    // 1) JSON-режим: клієнтський fallback (SheetJS у браузері) передає вже розпарсені рядки
    if (str_contains_compat($contentType, 'application/json')) {
        $body = read_json_body();
        $originalFilename = isset($body['originalFilename']) ? clean_text($body['originalFilename']) : 'import.xlsx';
        $fileSizeBytes = isset($body['fileSizeBytes']) ? max(0, (int)$body['fileSizeBytes']) : 0;
        $sheetsProcessed = isset($body['sheetsProcessed']) ? max(1, (int)$body['sheetsProcessed']) : 1;
        $detectedDepartment = isset($body['detectedDepartment']) ? clean_text($body['detectedDepartment']) : '';
        $detectedYear = isset($body['detectedYear']) ? clean_text($body['detectedYear']) : 'Не вказано';
        $incomingWarnings = isset($body['warnings']) && is_array($body['warnings']) ? $body['warnings'] : [];
        $rawRows = isset($body['rows']) && is_array($body['rows']) ? $body['rows'] : null;

        if ($rawRows === null) {
            send_error(400, 'Bad Request', 'Не передано масив рядків rows для попередньої перевірки.');
        }

        $sanitizedRows = [];
        foreach ($rawRows as $idx => $item) {
            if (!is_array($item)) {
                continue;
            }
            $fullName = clean_text(isset($item['fullName']) ? $item['fullName'] : '');
            if ($fullName === '') {
                continue;
            }
            $docTypeRaw = isset($item['documentType']) && is_string($item['documentType']) ? $item['documentType'] : 'certificate';
            $docType = is_valid_document_type($docTypeRaw) ? $docTypeRaw : 'certificate';
            $regNumber = clean_text(isset($item['registrationNumber']) ? $item['registrationNumber'] : '');
            $rawReg = clean_text(isset($item['rawRegistrationNumber']) ? $item['rawRegistrationNumber'] : '');
            if ($rawReg === '') {
                $rawReg = $regNumber;
            }
            $department = clean_text(isset($item['department']) ? $item['department'] : '');
            $facultyGroup = clean_text(isset($item['facultyGroup']) ? $item['facultyGroup'] : '');
            if ($facultyGroup === '') {
                $facultyGroup = $department;
            }
            $year = clean_text(isset($item['year']) ? $item['year'] : '');
            if ($year === '') {
                $year = 'Не вказано';
            }

            $sanitizedWarnings = [];
            if (isset($item['warnings']) && is_array($item['warnings'])) {
                foreach ($item['warnings'] as $w) {
                    if (is_string($w) && $w !== '') {
                        $sanitizedWarnings[] = $w;
                    }
                }
            }

            $sanitizedRows[] = [
                'tempKey' => (isset($item['tempKey']) && is_string($item['tempKey']) && $item['tempKey'] !== '')
                    ? $item['tempKey']
                    : uuid_v4(),
                'rowNumber' => isset($item['rowNumber']) ? (int)$item['rowNumber'] : ($idx + 1),
                'sheetName' => isset($item['sheetName']) ? clean_text($item['sheetName']) : 'Sheet1',
                'documentType' => $docType,
                'registrationNumber' => $regNumber,
                'rawRegistrationNumber' => $rawReg,
                'fullName' => $fullName,
                'programTitle' => clean_text(isset($item['programTitle']) ? $item['programTitle'] : ''),
                'department' => $department,
                'facultyGroup' => $facultyGroup,
                'targetAudience' => clean_text(isset($item['targetAudience']) ? $item['targetAudience'] : ''),
                'hours' => parse_nullable_float(isset($item['hours']) ? $item['hours'] : null),
                'ects' => parse_nullable_float(isset($item['ects']) ? $item['ects'] : null),
                'volumeDisplay' => clean_text(isset($item['volumeDisplay']) ? $item['volumeDisplay'] : ''),
                'deliveryForm' => clean_text(isset($item['deliveryForm']) ? $item['deliveryForm'] : ''),
                'issueDate' => clean_text(isset($item['issueDate']) ? $item['issueDate'] : ''),
                'period' => clean_text(isset($item['period']) ? $item['period'] : ''),
                'year' => $year,
                'signedBy' => clean_text(isset($item['signedBy']) ? $item['signedBy'] : ''),
                'notes' => clean_text(isset($item['notes']) ? $item['notes'] : ''),
                'isDuplicate' => false,
                'duplicateOfId' => null,
                'warnings' => $sanitizedWarnings,
            ];
        }

        $sanitizedWarnings = [];
        foreach ($incomingWarnings as $w) {
            if (!is_array($w)) {
                continue;
            }
            $sanitizedWarnings[] = [
                'rowNumber' => isset($w['rowNumber']) ? (int)$w['rowNumber'] : 0,
                'sheetName' => isset($w['sheetName']) ? (string)$w['sheetName'] : 'Sheet1',
                'level' => (isset($w['level']) && $w['level'] === 'warning') ? 'warning' : 'info',
                'code' => isset($w['code']) ? (string)$w['code'] : 'INFO',
                'message' => isset($w['message']) ? (string)$w['message'] : '',
            ];
        }

        $checked = apply_db_duplicate_checks($db, $sanitizedRows, $sanitizedWarnings);

        send_json([
            'originalFilename' => $originalFilename,
            'fileSizeBytes' => $fileSizeBytes,
            'sheetsProcessed' => $sheetsProcessed,
            'detectedDepartment' => $detectedDepartment,
            'detectedYear' => $detectedYear !== '' ? $detectedYear : 'Не вказано',
            'totalRows' => count($checked['rows']),
            'duplicatesCount' => (int)$checked['duplicatesCount'],
            'warnings' => $checked['warnings'],
            'rows' => $checked['rows'],
        ], 200, true);
    }

    // 2) Multipart-режим: завантаження файлу Excel на сервер
    if (!isset($_FILES['file']) || !is_array($_FILES['file'])) {
        send_error(400, 'Bad Request', 'Файл не передано. Оберіть .xlsx або .xls таблицю.');
    }

    $file = $_FILES['file'];
    $errCode = isset($file['error']) ? (int)$file['error'] : UPLOAD_ERR_NO_FILE;
    if ($errCode !== UPLOAD_ERR_OK) {
        if ($errCode === UPLOAD_ERR_INI_SIZE || $errCode === UPLOAD_ERR_FORM_SIZE) {
            send_error(413, 'Payload Too Large', 'Розмір файлу перевищує дозволений ліміт сервера.');
        }
        send_error(400, 'Bad Request', 'Помилка завантаження файлу (код ' . $errCode . ').');
    }

    $maxBytes = isset($config['uploads']['max_file_size_bytes'])
        ? (int)$config['uploads']['max_file_size_bytes']
        : 15728640;
    $fileSize = isset($file['size']) ? (int)$file['size'] : 0;
    if ($fileSize <= 0 || $fileSize > $maxBytes) {
        send_error(400, 'Bad Request', 'Неприпустимий розмір файлу (максимум 15 МБ).');
    }

    $originalFilename = isset($file['name']) ? (string)$file['name'] : '';
    $lowerName = mb_lower($originalFilename);
    $tmpPath = isset($file['tmp_name']) ? (string)$file['tmp_name'] : '';

    if (!str_ends_with_compat($lowerName, '.xlsx') && !str_ends_with_compat($lowerName, '.xls')) {
        send_error(400, 'Bad Request', 'Дозволено завантажувати лише файли формату .xlsx або .xls.');
    }

    if ($tmpPath === '' || !is_file($tmpPath)) {
        send_error(400, 'Bad Request', 'Тимчасовий файл завантаження не знайдено.');
    }

    // Старий бінарний .xls не підтримується нативним ZipArchive — просимо клієнтський fallback SheetJS
    if (str_ends_with_compat($lowerName, '.xls') && !is_valid_xlsx_file($tmpPath)) {
        send_error(
            501,
            'XLS_CLIENT_PARSE_REQUIRED',
            'Формат .xls потребує розбору на стороні браузера (SheetJS).',
            ['code' => 'XLS_CLIENT_PARSE_REQUIRED']
        );
    }

    if (!class_exists('ZipArchive') || !extension_loaded('simplexml')) {
        send_error(
            501,
            'ZIP_EXTENSION_MISSING',
            'На PHP-сервері відсутнє розширення zip (ZipArchive) або simplexml. Використовується клієнтський парсинг Excel.',
            ['code' => 'ZIP_EXTENSION_MISSING']
        );
    }

    if (!is_valid_xlsx_file($tmpPath)) {
        send_error(400, 'Bad Request', 'Вміст файлу не відповідає дійсному формату Excel (.xlsx).');
    }

    $fallbackDepartment = isset($_POST['department']) ? clean_text($_POST['department']) : '';
    $fallbackYear = isset($_POST['year']) ? clean_text($_POST['year']) : '';
    $fallbackProgram = isset($_POST['programTitle']) ? clean_text($_POST['programTitle']) : '';

    try {
        $result = parse_xlsx_file($tmpPath, [
            'originalFilename' => $originalFilename,
            'fallbackDepartment' => $fallbackDepartment,
            'fallbackYear' => $fallbackYear,
            'fallbackProgram' => $fallbackProgram,
            'checkDbDuplicates' => true,
        ], $db);
    } catch (RuntimeException $e) {
        if ($e->getMessage() === 'ZIP_EXTENSION_MISSING') {
            send_error(
                501,
                'ZIP_EXTENSION_MISSING',
                'На PHP-сервері відсутнє розширення zip (ZipArchive) або simplexml.',
                ['code' => 'ZIP_EXTENSION_MISSING']
            );
        }
        send_error(400, 'Bad Request', $e->getMessage());
    }

    send_json([
        'originalFilename' => $originalFilename,
        'fileSizeBytes' => $fileSize,
        'sheetsProcessed' => (int)$result['sheetsProcessed'],
        'detectedDepartment' => (string)$result['detectedDepartment'],
        'detectedYear' => (string)$result['detectedYear'],
        'totalRows' => count($result['rows']),
        'duplicatesCount' => (int)$result['duplicatesCount'],
        'warnings' => $result['warnings'],
        'rows' => $result['rows'],
    ], 200, true);
}

function handle_admin_files_commit(DbConnection $db, array $config): void
{
    $admin = require_auth($db, $config);
    $body = read_json_body();

    $originalFilename = isset($body['originalFilename']) && is_string($body['originalFilename'])
        ? clean_text($body['originalFilename'])
        : '';
    if ($originalFilename === '') {
        send_error(400, 'Bad Request', 'Не вказано назву файлу.');
    }

    if (!isset($body['rows']) || !is_array($body['rows']) || count($body['rows']) === 0) {
        send_error(400, 'Bad Request', 'Передайте непорожній масив рядків для імпорту.');
    }

    $statusRaw = isset($body['status']) && is_string($body['status']) ? $body['status'] : 'published';
    $batchStatus = is_valid_status($statusRaw) ? $statusRaw : 'published';
    $batchDept = isset($body['department']) && is_string($body['department']) ? clean_text($body['department']) : '';
    $batchYear = isset($body['year']) && is_string($body['year']) ? clean_text($body['year']) : '';
    $batchNotes = isset($body['notes']) && is_string($body['notes']) ? clean_text($body['notes']) : '';

    $now = now_iso();
    $insertedCount = 0;
    $newBatchId = 0;

    $db->beginTransaction();
    try {
        $db->execute(
            "INSERT INTO `import_batches` (
                `original_filename`, `stored_filename`, `department`, `year`,
                `records_count`, `status`, `uploaded_by`, `notes`, `source_key`,
                `created_at`, `updated_at`
             ) VALUES (?, '', ?, ?, 0, ?, ?, ?, NULL, ?, ?)",
            [
                $originalFilename,
                $batchDept,
                $batchYear,
                $batchStatus,
                (int)$admin['id'],
                $batchNotes,
                $now,
                $now,
            ]
        );
        $newBatchId = $db->lastInsertId();

        foreach ($body['rows'] as $rawItem) {
            if (!is_array($rawItem)) {
                continue;
            }
            $fullName = clean_text(isset($rawItem['fullName']) ? $rawItem['fullName'] : '');
            if ($fullName === '') {
                continue;
            }

            $docTypeRaw = isset($rawItem['documentType']) && is_string($rawItem['documentType'])
                ? $rawItem['documentType']
                : 'certificate';
            $docType = is_valid_document_type($docTypeRaw) ? $docTypeRaw : 'certificate';

            $registrationNumber = clean_text(isset($rawItem['registrationNumber']) ? $rawItem['registrationNumber'] : '');
            $rawRegistrationNumber = clean_text(isset($rawItem['rawRegistrationNumber']) ? $rawItem['rawRegistrationNumber'] : '');
            if ($rawRegistrationNumber === '') {
                $rawRegistrationNumber = $registrationNumber;
            }
            $programTitle = clean_text(isset($rawItem['programTitle']) ? $rawItem['programTitle'] : '');
            $department = clean_text(isset($rawItem['department']) ? $rawItem['department'] : '');
            if ($department === '') {
                $department = $batchDept;
            }
            $facultyGroup = clean_text(isset($rawItem['facultyGroup']) ? $rawItem['facultyGroup'] : '');
            if ($facultyGroup === '') {
                $facultyGroup = $department;
            }
            $targetAudience = clean_text(isset($rawItem['targetAudience']) ? $rawItem['targetAudience'] : '');
            $hours = array_key_exists('hours', $rawItem) && (is_int($rawItem['hours']) || is_float($rawItem['hours']))
                ? parse_nullable_float($rawItem['hours'])
                : null;
            $ects = array_key_exists('ects', $rawItem) && (is_int($rawItem['ects']) || is_float($rawItem['ects']))
                ? parse_nullable_float($rawItem['ects'])
                : null;
            $volumeDisplay = clean_text(isset($rawItem['volumeDisplay']) ? $rawItem['volumeDisplay'] : '');
            $deliveryForm = clean_text(isset($rawItem['deliveryForm']) ? $rawItem['deliveryForm'] : '');
            $issueDate = clean_text(isset($rawItem['issueDate']) ? $rawItem['issueDate'] : '');
            $period = clean_text(isset($rawItem['period']) ? $rawItem['period'] : '');
            $year = clean_text(isset($rawItem['year']) ? $rawItem['year'] : '');
            if ($year === '') {
                $year = $batchYear !== '' ? $batchYear : 'Не вказано';
            }
            $signedBy = clean_text(isset($rawItem['signedBy']) ? $rawItem['signedBy'] : '');
            $notes = clean_text(isset($rawItem['notes']) ? $rawItem['notes'] : '');

            $id = uuid_v4();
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
                'documentType' => $docType,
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
                    ?, ?, 'excel', ?,
                    ?, ?, ?,
                    ?, ?, ?, ?,
                    ?, ?, ?, ?,
                    ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?, NULL
                )",
                [
                    $id,
                    $newBatchId,
                    $docType,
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
                    $batchStatus,
                    $searchText,
                    $dupKey,
                    $now,
                    $now,
                ]
            );
            $insertedCount++;
        }

        if ($insertedCount === 0) {
            $db->rollBack();
            send_error(400, 'Bad Request', 'Жодного валідного запису з ПІБ не знайдено для збереження.');
        }

        $db->execute(
            'UPDATE `import_batches` SET `records_count` = ?, `updated_at` = ? WHERE `id` = ?',
            [$insertedCount, $now, $newBatchId]
        );
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'file_import',
        'entityType' => 'import_batch',
        'entityId' => $newBatchId,
        'details' => [
            'originalFilename' => $originalFilename,
            'recordsImported' => $insertedCount,
            'status' => $batchStatus,
            'department' => $batchDept,
            'year' => $batchYear,
        ],
    ]);

    $createdBatch = $db->queryOne('SELECT * FROM `import_batches` WHERE `id` = ? LIMIT 1', [$newBatchId]);
    send_json([
        'batch' => to_batch_dto($createdBatch),
        'recordsImported' => $insertedCount,
    ], 201, true);
}

function handle_admin_files_list(DbConnection $db, array $config): void
{
    require_auth($db, $config);

    $status = isset($_GET['status']) && is_string($_GET['status']) ? trim($_GET['status']) : '';
    $year = isset($_GET['year']) && is_string($_GET['year']) ? trim($_GET['year']) : '';
    $q = isset($_GET['q']) && is_string($_GET['q']) ? trim($_GET['q']) : '';

    $where = [];
    $params = [];

    if ($status !== '' && is_valid_status($status)) {
        $where[] = 'b.`status` = ?';
        $params[] = $status;
    }
    if ($year !== '') {
        $where[] = 'b.`year` = ?';
        $params[] = $year;
    }
    if ($q !== '') {
        $like = '%' . escape_like(mb_lower($q)) . '%';
        $where[] = "(b.`original_filename` LIKE ? ESCAPE '!' OR b.`department` LIKE ? ESCAPE '!')";
        $params[] = $like;
        $params[] = $like;
    }

    $whereSql = count($where) > 0 ? ('WHERE ' . implode(' AND ', $where)) : '';

    $rows = $db->queryAll(
        "SELECT
            b.*,
            a.`username` AS `uploaded_by_username`,
            (SELECT COUNT(*) FROM `certificates` c WHERE c.`batch_id` = b.`id` AND c.`deleted_at` IS NULL) AS `active_records_count`
         FROM `import_batches` b
         LEFT JOIN `admins` a ON a.`id` = b.`uploaded_by`
         {$whereSql}
         ORDER BY b.`created_at` DESC",
        $params
    );

    $items = [];
    foreach ($rows as $r) {
        $items[] = to_batch_dto($r);
    }

    send_json(['items' => $items], 200, true);
}

function handle_admin_files_update(DbConnection $db, array $config, string $idRaw): void
{
    $admin = require_auth($db, $config);
    $batchId = (int)$idRaw;
    if ($batchId <= 0) {
        send_error(400, 'Bad Request', 'Некоректний ID пакета імпорту.');
    }

    $existing = $db->queryOne('SELECT * FROM `import_batches` WHERE `id` = ? LIMIT 1', [$batchId]);
    if ($existing === null) {
        send_error(404, 'Not Found', 'Пакет імпорту не знайдено.');
    }

    $body = read_json_body();

    $nextFilename = (isset($body['originalFilename']) && is_string($body['originalFilename']) && clean_text($body['originalFilename']) !== '')
        ? clean_text($body['originalFilename'])
        : (string)$existing['original_filename'];
    $nextDepartment = (isset($body['department']) && is_string($body['department']))
        ? clean_text($body['department'])
        : (string)$existing['department'];
    $nextYear = (isset($body['year']) && is_string($body['year']))
        ? clean_text($body['year'])
        : (string)$existing['year'];
    $nextNotes = (isset($body['notes']) && is_string($body['notes']))
        ? clean_text($body['notes'])
        : (string)$existing['notes'];

    if (isset($body['status']) && is_string($body['status']) && !is_valid_status($body['status'])) {
        send_error(400, 'Bad Request', 'Некоректний статус пакета.');
    }
    $nextStatus = (isset($body['status']) && is_string($body['status']) && is_valid_status($body['status']))
        ? $body['status']
        : (string)$existing['status'];

    $propagateFlag = (!array_key_exists('propagateStatus', $body) || $body['propagateStatus'] !== false);
    $shouldPropagate = $propagateFlag && ($nextStatus !== (string)$existing['status']);
    $now = now_iso();

    $db->beginTransaction();
    try {
        $db->execute(
            'UPDATE `import_batches`
             SET `original_filename` = ?, `department` = ?, `year` = ?, `status` = ?, `notes` = ?, `updated_at` = ?
             WHERE `id` = ?',
            [$nextFilename, $nextDepartment, $nextYear, $nextStatus, $nextNotes, $now, $batchId]
        );
        if ($shouldPropagate) {
            $db->execute(
                'UPDATE `certificates` SET `status` = ?, `updated_at` = ? WHERE `batch_id` = ? AND `deleted_at` IS NULL',
                [$nextStatus, $now, $batchId]
            );
        }
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }

    $updated = $db->queryOne('SELECT * FROM `import_batches` WHERE `id` = ? LIMIT 1', [$batchId]);

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'file_update',
        'entityType' => 'import_batch',
        'entityId' => $batchId,
        'details' => [
            'before' => to_batch_dto($existing),
            'after' => to_batch_dto($updated),
            'propagatedStatus' => $shouldPropagate,
        ],
    ]);

    send_json(['batch' => to_batch_dto($updated)], 200, true);
}

function handle_admin_files_export(DbConnection $db, array $config, string $idRaw): void
{
    require_auth($db, $config);
    $batchId = (int)$idRaw;
    if ($batchId <= 0) {
        send_error(400, 'Bad Request', 'Некоректний ID пакета імпорту.');
    }

    $batch = $db->queryOne('SELECT * FROM `import_batches` WHERE `id` = ? LIMIT 1', [$batchId]);
    if ($batch === null) {
        send_error(404, 'Not Found', 'Пакет імпорту не знайдено.');
    }

    $records = $db->queryAll(
        'SELECT * FROM `certificates` WHERE `batch_id` = ? AND `deleted_at` IS NULL ORDER BY `full_name` ASC',
        [$batchId]
    );

    $baseName = preg_replace('/\.[^\/.]+$/', '', (string)$batch['original_filename']);
    $baseName = ($baseName !== null && $baseName !== '') ? ($baseName . '-export') : ('export-' . $batchId);

    stream_certificates_export($records, $baseName);
}

function handle_admin_files_delete(DbConnection $db, array $config, string $idRaw): void
{
    $admin = require_auth($db, $config);
    $batchId = (int)$idRaw;
    if ($batchId <= 0) {
        send_error(400, 'Bad Request', 'Некоректний ID пакета імпорту.');
    }

    $permanent = isset($_GET['permanent']) && $_GET['permanent'] === 'true';
    if ($permanent && $admin['role'] !== 'superadmin') {
        send_error(403, 'Forbidden', 'Повне видалення пакета доступне лише суперадміністратору.');
    }

    $existing = $db->queryOne('SELECT * FROM `import_batches` WHERE `id` = ? LIMIT 1', [$batchId]);
    if ($existing === null) {
        send_error(404, 'Not Found', 'Пакет імпорту не знайдено.');
    }

    $now = now_iso();
    $affectedRecords = 0;

    $db->beginTransaction();
    try {
        if ($permanent) {
            $affectedRecords = $db->execute('DELETE FROM `certificates` WHERE `batch_id` = ?', [$batchId]);
            $db->execute('DELETE FROM `import_batches` WHERE `id` = ?', [$batchId]);
        } else {
            $affectedRecords = $db->execute(
                'UPDATE `certificates` SET `deleted_at` = ?, `updated_at` = ? WHERE `batch_id` = ? AND `deleted_at` IS NULL',
                [$now, $now, $batchId]
            );
            $db->execute(
                "UPDATE `import_batches` SET `status` = 'archived', `updated_at` = ? WHERE `id` = ?",
                [$now, $batchId]
            );
        }
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }

    log_audit($db, $config, [
        'admin' => $admin,
        'action' => 'file_delete',
        'entityType' => 'import_batch',
        'entityId' => $batchId,
        'details' => [
            'mode' => $permanent ? 'permanent' : 'soft_rollback',
            'originalFilename' => (string)$existing['original_filename'],
            'affectedRecords' => $affectedRecords,
        ],
    ]);

    send_json([
        'ok' => true,
        'mode' => $permanent ? 'permanent' : 'soft',
        'affectedRecords' => $affectedRecords,
    ], 200, true);
}
