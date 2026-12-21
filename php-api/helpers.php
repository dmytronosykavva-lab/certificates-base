<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Допоміжні функції API, сумісні з PHP 7.4 – 8.4.
 */

function send_security_headers(bool $noStore = false): void
{
    if (!headers_sent()) {
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: SAMEORIGIN');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        if ($noStore) {
            header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
            header('Pragma: no-cache');
        }
    }
}

/**
 * @param mixed $data
 * @param int $status
 * @param bool $noStore
 */
function send_json($data, int $status = 200, bool $noStore = true): void
{
    http_response_code($status);
    send_security_headers($noStore);
    if (!headers_sent()) {
        header('Content-Type: application/json; charset=utf-8');
    }
    $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
    if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
        $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
    }
    $json = json_encode($data, $flags);
    if ($json === false) {
        http_response_code(500);
        echo '{"error":"Internal Server Error","message":"Помилка серіалізації JSON."}';
        exit;
    }
    echo $json;
    exit;
}

/**
 * @param int $status
 * @param string $error
 * @param string $message
 * @param array $extra
 */
function send_error(int $status, string $error, string $message, array $extra = []): void
{
    $payload = array_merge([
        'error' => $error,
        'message' => $message,
    ], $extra);
    send_json($payload, $status, true);
}

/**
 * @return array
 */
function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        send_error(400, 'Bad Request', 'Некоректний формат JSON у тілі запиту.');
    }
    return $decoded;
}

function now_iso(): string
{
    $mt = microtime(true);
    $ms = sprintf('%03d', (int)round(($mt - floor($mt)) * 1000));
    if ($ms === '1000') {
        $ms = '999';
    }
    return gmdate('Y-m-d\TH:i:s', (int)$mt) . '.' . $ms . 'Z';
}

function uuid_v4(): string
{
    $data = random_bytes(16);
    $data[6] = chr((ord($data[6]) & 0x0f) | 0x40);
    $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
}

function mb_lower(string $str): string
{
    if (function_exists('mb_strtolower')) {
        return mb_strtolower($str, 'UTF-8');
    }
    return strtolower($str);
}

function mb_upper(string $str): string
{
    if (function_exists('mb_strtoupper')) {
        return mb_strtoupper($str, 'UTF-8');
    }
    return strtoupper($str);
}

function mb_len(string $str): int
{
    if (function_exists('mb_strlen')) {
        return mb_strlen($str, 'UTF-8');
    }
    return strlen($str);
}

function mb_sub(string $str, int $start, ?int $length = null): string
{
    if (function_exists('mb_substr')) {
        return $length === null
            ? mb_substr($str, $start, null, 'UTF-8')
            : mb_substr($str, $start, $length, 'UTF-8');
    }
    return $length === null ? substr($str, $start) : substr($str, $start, $length);
}

function str_contains_compat(string $haystack, string $needle): bool
{
    if ($needle === '') {
        return true;
    }
    return strpos($haystack, $needle) !== false;
}

function str_starts_with_compat(string $haystack, string $needle): bool
{
    if ($needle === '') {
        return true;
    }
    return strncmp($haystack, $needle, strlen($needle)) === 0;
}

function str_ends_with_compat(string $haystack, string $needle): bool
{
    if ($needle === '') {
        return true;
    }
    $len = strlen($needle);
    if ($len > strlen($haystack)) {
        return false;
    }
    return substr($haystack, -$len) === $needle;
}

/**
 * Поліфіл для array_is_list() (PHP 8.1+).
 *
 * @param array $arr
 * @return bool
 */
function is_list_array(array $arr): bool
{
    if (empty($arr)) {
        return true;
    }
    $expected = 0;
    foreach ($arr as $key => $_val) {
        if ($key !== $expected) {
            return false;
        }
        $expected++;
    }
    return true;
}

/**
 * @param mixed $value
 * @return string
 */
function clean_text($value): string
{
    if ($value === null || is_array($value) || is_object($value)) {
        return '';
    }
    $str = (string)$value;
    $str = str_replace("\xC2\xA0", ' ', $str);
    $str = preg_replace('/\s+/u', ' ', $str);
    if ($str === null) {
        $str = preg_replace('/\s+/', ' ', (string)$value);
    }
    return trim((string)$str);
}

/**
 * Екранує спецсимволи LIKE із символом екранування '!'.
 * Використовувати разом із SQL: LIKE ? ESCAPE '!'
 */
function escape_like(string $value): string
{
    return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $value);
}

/**
 * @return array
 */
function get_php_extensions_status(): array
{
    return [
        'pdo_mysql' => extension_loaded('pdo_mysql'),
        'mysqli' => extension_loaded('mysqli'),
        'json' => extension_loaded('json'),
        'mbstring' => extension_loaded('mbstring'),
        'openssl' => extension_loaded('openssl'),
        'zip' => class_exists('ZipArchive'),
        'simplexml' => extension_loaded('simplexml'),
    ];
}

function is_valid_status(string $status): bool
{
    return in_array($status, ['published', 'draft', 'archived'], true);
}

function is_valid_document_type(string $docType): bool
{
    return in_array($docType, ['certificate', 'internship', 'acknowledgement', 'other'], true);
}

/**
 * Дзеркальний аналог server/src/services/searchText.ts -> buildDupKey().
 */
function build_dup_key(string $registrationNumber, string $fullName): string
{
    $reg = mb_lower(clean_text($registrationNumber));
    $name = mb_lower(clean_text($fullName));
    $generic = ['подяка', 'б/н', '-', '—'];
    if ($reg === '' || $name === '' || in_array($reg, $generic, true)) {
        return '';
    }
    return $reg . '|' . $name;
}

/**
 * Дзеркальний аналог server/src/services/searchText.ts -> buildSearchText().
 *
 * @param array $input
 * @return string
 */
function build_search_text(array $input): string
{
    $docType = isset($input['documentType']) ? (string)$input['documentType'] : 'certificate';
    if ($docType === 'acknowledgement') {
        $docTag = 'подяка відзнака';
    } elseif ($docType === 'internship') {
        $docTag = 'стажування міжнародне';
    } else {
        $docTag = 'сертифікат свідоцтво підвищення кваліфікації';
    }

    $parts = [
        isset($input['fullName']) ? (string)$input['fullName'] : '',
        isset($input['registrationNumber']) ? (string)$input['registrationNumber'] : '',
        isset($input['rawRegistrationNumber']) ? (string)$input['rawRegistrationNumber'] : '',
        isset($input['programTitle']) ? (string)$input['programTitle'] : '',
        isset($input['department']) ? (string)$input['department'] : '',
        isset($input['facultyGroup']) ? (string)$input['facultyGroup'] : '',
        isset($input['targetAudience']) ? (string)$input['targetAudience'] : '',
        isset($input['volumeDisplay']) ? (string)$input['volumeDisplay'] : '',
        isset($input['deliveryForm']) ? (string)$input['deliveryForm'] : '',
        isset($input['issueDate']) ? (string)$input['issueDate'] : '',
        isset($input['period']) ? (string)$input['period'] : '',
        isset($input['year']) ? (string)$input['year'] : '',
        isset($input['signedBy']) ? (string)$input['signedBy'] : '',
        isset($input['notes']) ? (string)$input['notes'] : '',
        $docTag,
    ];

    $nonEmpty = [];
    foreach ($parts as $p) {
        if ($p !== '') {
            $nonEmpty[] = $p;
        }
    }

    return mb_lower(clean_text(implode(' ', $nonEmpty)));
}

/**
 * @param mixed $val
 * @return float|null
 */
function parse_nullable_float($val): ?float
{
    if ($val === null || $val === '') {
        return null;
    }
    if (is_int($val) || is_float($val)) {
        return is_finite((float)$val) ? (float)$val : null;
    }
    if (is_numeric($val)) {
        $f = (float)$val;
        return is_finite($f) ? $f : null;
    }
    return null;
}

/**
 * Дзеркальний аналог toPublicDto().
 *
 * @param array $row
 * @return array
 */
function to_public_dto(array $row): array
{
    $dto = [
        'id' => (string)$row['id'],
        'documentType' => (string)$row['document_type'],
        'registrationNumber' => (string)$row['registration_number'],
        'rawRegistrationNumber' => (string)$row['raw_registration_number'],
        'issueDate' => (string)$row['issue_date'],
        'period' => (string)$row['period'],
        'year' => (string)$row['year'],
        'fullName' => (string)$row['full_name'],
        'programTitle' => (string)$row['program_title'],
        'department' => (string)$row['department'],
        'facultyGroup' => (string)$row['faculty_group'],
        'hours' => parse_nullable_float(isset($row['hours']) ? $row['hours'] : null),
        'ects' => parse_nullable_float(isset($row['ects']) ? $row['ects'] : null),
        'volumeDisplay' => (string)$row['volume_display'],
        'signedBy' => (string)$row['signed_by'],
    ];

    $targetAudience = isset($row['target_audience']) ? (string)$row['target_audience'] : '';
    if ($targetAudience !== '') {
        $dto['targetAudience'] = $targetAudience;
    }
    $deliveryForm = isset($row['delivery_form']) ? (string)$row['delivery_form'] : '';
    if ($deliveryForm !== '') {
        $dto['deliveryForm'] = $deliveryForm;
    }
    $notes = isset($row['notes']) ? (string)$row['notes'] : '';
    if ($notes !== '') {
        $dto['notes'] = $notes;
    }

    return $dto;
}

/**
 * Дзеркальний аналог toAdminDto().
 *
 * @param array $row
 * @param bool|null $isDuplicate
 * @return array
 */
function to_admin_dto(array $row, ?bool $isDuplicate = null): array
{
    $dto = to_public_dto($row);
    $dto['batchId'] = isset($row['batch_id']) && $row['batch_id'] !== null && $row['batch_id'] !== ''
        ? (int)$row['batch_id']
        : null;
    $dto['sourceType'] = (string)$row['source_type'];
    $dto['status'] = (string)$row['status'];
    $dto['createdAt'] = (string)$row['created_at'];
    $dto['updatedAt'] = (string)$row['updated_at'];
    $dto['deletedAt'] = isset($row['deleted_at']) && $row['deleted_at'] !== null && $row['deleted_at'] !== ''
        ? (string)$row['deleted_at']
        : null;

    if ($isDuplicate !== null) {
        $dto['isDuplicate'] = $isDuplicate;
    }

    return $dto;
}

/**
 * Форматує рядок import_batches під контракт ImportBatchItem (snake_case).
 *
 * @param array $row
 * @return array
 */
function to_batch_dto(array $row): array
{
    $dto = [
        'id' => (int)$row['id'],
        'original_filename' => (string)$row['original_filename'],
        'stored_filename' => isset($row['stored_filename']) ? (string)$row['stored_filename'] : '',
        'department' => isset($row['department']) ? (string)$row['department'] : '',
        'year' => isset($row['year']) ? (string)$row['year'] : '',
        'records_count' => (int)$row['records_count'],
        'status' => (string)$row['status'],
        'uploaded_by' => isset($row['uploaded_by']) && $row['uploaded_by'] !== null && $row['uploaded_by'] !== ''
            ? (int)$row['uploaded_by']
            : null,
        'notes' => isset($row['notes']) ? (string)$row['notes'] : '',
        'source_key' => isset($row['source_key']) && $row['source_key'] !== null
            ? (string)$row['source_key']
            : null,
        'created_at' => (string)$row['created_at'],
        'updated_at' => (string)$row['updated_at'],
    ];

    if (array_key_exists('uploaded_by_username', $row)) {
        $dto['uploaded_by_username'] = $row['uploaded_by_username'] !== null
            ? (string)$row['uploaded_by_username']
            : null;
    }
    if (array_key_exists('active_records_count', $row)) {
        $dto['active_records_count'] = (int)$row['active_records_count'];
    }

    return $dto;
}

/**
 * @param array $row
 * @return array
 */
function to_admin_user_dto(array $row): array
{
    return [
        'id' => (int)$row['id'],
        'username' => (string)$row['username'],
        'fullName' => (string)$row['full_name'],
        'role' => (string)$row['role'],
        'isActive' => (int)$row['is_active'] === 1,
        'lastLoginAt' => isset($row['last_login_at']) && $row['last_login_at'] !== null && $row['last_login_at'] !== ''
            ? (string)$row['last_login_at']
            : null,
        'createdAt' => (string)$row['created_at'],
    ];
}

function is_https_request(): bool
{
    if (isset($_SERVER['HTTPS'])) {
        $https = strtolower((string)$_SERVER['HTTPS']);
        if ($https === 'on' || $https === '1') {
            return true;
        }
    }
    if (isset($_SERVER['SERVER_PORT']) && (int)$_SERVER['SERVER_PORT'] === 443) {
        return true;
    }
    if (isset($_SERVER['HTTP_X_FORWARDED_PROTO'])) {
        $proto = strtolower(trim(explode(',', (string)$_SERVER['HTTP_X_FORWARDED_PROTO'])[0]));
        if ($proto === 'https') {
            return true;
        }
    }
    if (isset($_SERVER['HTTP_X_FORWARDED_SSL']) && strtolower((string)$_SERVER['HTTP_X_FORWARDED_SSL']) === 'on') {
        return true;
    }
    return false;
}

/**
 * @param array $config
 * @return string
 */
function extract_client_ip(array $config): string
{
    $trustProxy = !empty($config['security']['trust_proxy']);
    if ($trustProxy) {
        if (!empty($_SERVER['HTTP_X_REAL_IP'])) {
            $ip = trim((string)$_SERVER['HTTP_X_REAL_IP']);
            if ($ip !== '') {
                return substr($ip, 0, 64);
            }
        }
        if (!empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
            $first = trim(explode(',', (string)$_SERVER['HTTP_X_FORWARDED_FOR'])[0]);
            if ($first !== '') {
                return substr($first, 0, 64);
            }
        }
    }
    if (!empty($_SERVER['REMOTE_ADDR'])) {
        return substr(trim((string)$_SERVER['REMOTE_ADDR']), 0, 64);
    }
    return 'unknown';
}

function extract_user_agent(): string
{
    if (!isset($_SERVER['HTTP_USER_AGENT'])) {
        return '';
    }
    return mb_sub((string)$_SERVER['HTTP_USER_AGENT'], 0, 500);
}

/**
 * Запис події в audit_logs.
 *
 * @param DbConnection $db
 * @param array $config
 * @param array $input
 */
function log_audit(DbConnection $db, array $config, array $input): void
{
    try {
        $admin = isset($input['admin']) && is_array($input['admin']) ? $input['admin'] : null;
        $adminId = array_key_exists('adminId', $input)
            ? ($input['adminId'] !== null ? (int)$input['adminId'] : null)
            : ($admin !== null ? (int)$admin['id'] : null);
        $adminUsername = isset($input['adminUsername']) && $input['adminUsername'] !== ''
            ? (string)$input['adminUsername']
            : ($admin !== null ? (string)$admin['username'] : 'anonymous');
        $action = isset($input['action']) ? (string)$input['action'] : '';
        $entityType = isset($input['entityType']) ? (string)$input['entityType'] : '';
        $entityId = array_key_exists('entityId', $input) && $input['entityId'] !== null
            ? (string)$input['entityId']
            : null;
        $detailsJson = null;
        if (array_key_exists('details', $input) && $input['details'] !== null) {
            $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
            if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
                $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
            }
            $encoded = json_encode($input['details'], $flags);
            if ($encoded !== false) {
                $detailsJson = $encoded;
            }
        }
        $ip = extract_client_ip($config);
        $ua = extract_user_agent();

        $db->execute(
            'INSERT INTO `audit_logs` (
                `admin_id`, `admin_username`, `action`, `entity_type`, `entity_id`,
                `details_json`, `ip_address`, `user_agent`, `created_at`
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$adminId, $adminUsername, $action, $entityType, $entityId, $detailsJson, $ip, $ua, now_iso()]
        );
    } catch (Throwable $e) {
        error_log('[audit] Failed to record audit log: ' . $e->getMessage());
    }
}

/**
 * Безпечно очищає ім'я файлу для Content-Disposition.
 */
function sanitize_download_filename(string $name, string $fallback = 'export'): string
{
    $name = preg_replace('/[\r\n"\\\\\/:*?<>|]+/u', '_', $name);
    $name = trim((string)$name);
    return $name !== '' ? $name : $fallback;
}
