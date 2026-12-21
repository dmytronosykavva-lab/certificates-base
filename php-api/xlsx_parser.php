<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Чистий PHP-парсер Excel (.xlsx) на стандартних ZipArchive + SimpleXML.
 * Дзеркально повторює правила нормалізації server/src/services/excelParser.ts.
 */

function is_valid_xlsx_file(string $filePath): bool
{
    $fp = @fopen($filePath, 'rb');
    if ($fp === false) {
        return false;
    }
    $magic = fread($fp, 4);
    fclose($fp);
    return $magic === "PK\x03\x04";
}

function xlsx_load_xml(string $xmlString): ?SimpleXMLElement
{
    if ($xmlString === '') {
        return null;
    }
    $prevUseErrors = libxml_use_internal_errors(true);
    // Без LIBXML_NOENT і з LIBXML_NONET для захисту від XXE
    $xml = simplexml_load_string($xmlString, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
    libxml_clear_errors();
    libxml_use_internal_errors($prevUseErrors);
    return $xml instanceof SimpleXMLElement ? $xml : null;
}

function xlsx_zip_get_string(ZipArchive $zip, string $path): string
{
    $normalized = ltrim(str_replace('\\', '/', $path), '/');
    $content = $zip->getFromName($normalized);
    if ($content !== false) {
        return $content;
    }
    // Деякі генератори .xlsx використовують інший регістр шляху
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $stat = $zip->statIndex($i);
        if (is_array($stat) && isset($stat['name']) && strcasecmp((string)$stat['name'], $normalized) === 0) {
            $alt = $zip->getFromIndex($i);
            return $alt !== false ? $alt : '';
        }
    }
    return '';
}

function xlsx_col_letters_to_index(string $letters): int
{
    $letters = strtoupper($letters);
    $index = 0;
    $len = strlen($letters);
    for ($i = 0; $i < $len; $i++) {
        $index = ($index * 26) + (ord($letters[$i]) - ord('A') + 1);
    }
    return $index - 1;
}

/**
 * @param string $ref e.g. "AB12"
 * @return array|null [row0Based, col0Based]
 */
function xlsx_parse_cell_ref(string $ref): ?array
{
    if (!preg_match('/^([A-Za-z]+)(\d+)$/', $ref, $m)) {
        return null;
    }
    return [((int)$m[2]) - 1, xlsx_col_letters_to_index($m[1])];
}

/**
 * Конвертує серійний номер дати Excel у [year, month, day].
 *
 * @param float $serial
 * @param bool $date1904
 * @return array|null
 */
function xlsx_serial_to_date(float $serial, bool $date1904 = false): ?array
{
    if (!is_finite($serial) || $serial <= 0) {
        return null;
    }

    $days = (int)floor($serial);
    if ($date1904) {
        $days += 1462;
    } else {
        // Помилка високосного 1900 року в Excel
        if ($days >= 60) {
            $days -= 1;
        }
    }

    $unixTimestamp = ($days - 25568) * 86400;
    $dt = @gmdate('Y-n-j', $unixTimestamp);
    if ($dt === false) {
        return null;
    }
    $parts = explode('-', $dt);
    if (count($parts) !== 3) {
        return null;
    }
    return [(int)$parts[0], (int)$parts[1], (int)$parts[2]];
}

function xlsx_is_date_format_code(string $fmtCode): bool
{
    if ($fmtCode === '') {
        return false;
    }
    // Прибираємо секції в лапках, квадратні дужки кольорів/локалей та екрановані символи
    $stripped = preg_replace('/"[^"]*"/', '', $fmtCode);
    $stripped = preg_replace('/\[[^\]]*\]/', '', (string)$stripped);
    $stripped = preg_replace('/\\\\./', '', (string)$stripped);
    $stripped = strtolower((string)$stripped);
    if ($stripped === '') {
        return false;
    }
    // Якщо є маркери часу/дати і немає символів лише для грошей/чисел
    if (preg_match('/[ymd]/', $stripped)) {
        return true;
    }
    if (preg_match('/\b(h|hh|s|ss)\b/', $stripped)) {
        return true;
    }
    return false;
}

/**
 * @param ZipArchive $zip
 * @return array
 */
function xlsx_read_shared_strings(ZipArchive $zip): array
{
    $xmlStr = xlsx_zip_get_string($zip, 'xl/sharedStrings.xml');
    $xml = xlsx_load_xml($xmlStr);
    if ($xml === null) {
        return [];
    }

    $strings = [];
    foreach ($xml->children() as $si) {
        if ($si->getName() !== 'si') {
            continue;
        }
        if (isset($si->t)) {
            $strings[] = (string)$si->t;
        } else {
            $parts = [];
            if (isset($si->r)) {
                foreach ($si->r as $run) {
                    if (isset($run->t)) {
                        $parts[] = (string)$run->t;
                    }
                }
            }
            $strings[] = implode('', $parts);
        }
    }
    return $strings;
}

/**
 * Повертає мапу xfIndex => bool (чи є формат датою).
 *
 * @param ZipArchive $zip
 * @return array
 */
function xlsx_read_date_style_map(ZipArchive $zip): array
{
    $xmlStr = xlsx_zip_get_string($zip, 'xl/styles.xml');
    $xml = xlsx_load_xml($xmlStr);
    if ($xml === null) {
        return [];
    }

    $builtinDateIds = [
        14, 15, 16, 17, 18, 19, 20, 21, 22,
        27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
        45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58,
    ];

    $customNumFmts = [];
    if (isset($xml->numFmts) && isset($xml->numFmts->numFmt)) {
        foreach ($xml->numFmts->numFmt as $nf) {
            $id = (int)$nf['numFmtId'];
            $code = (string)$nf['formatCode'];
            $customNumFmts[$id] = $code;
        }
    }

    $dateXfMap = [];
    if (isset($xml->cellXfs) && isset($xml->cellXfs->xf)) {
        $idx = 0;
        foreach ($xml->cellXfs->xf as $xf) {
            $numFmtId = (int)$xf['numFmtId'];
            $isDate = false;
            if (in_array($numFmtId, $builtinDateIds, true)) {
                $isDate = true;
            } elseif (isset($customNumFmts[$numFmtId])) {
                $isDate = xlsx_is_date_format_code($customNumFmts[$numFmtId]);
            }
            $dateXfMap[$idx] = $isDate;
            $idx++;
        }
    }

    return $dateXfMap;
}

/**
 * Повертає ['date1904' => bool, 'sheets' => [['name' => ..., 'path' => ...], ...]].
 *
 * @param ZipArchive $zip
 * @return array
 */
function xlsx_read_workbook_sheets(ZipArchive $zip): array
{
    $wbXml = xlsx_load_xml(xlsx_zip_get_string($zip, 'xl/workbook.xml'));
    if ($wbXml === null) {
        throw new RuntimeException('Не вдалося прочитати структуру xl/workbook.xml у файлі .xlsx.');
    }

    $date1904 = false;
    if (isset($wbXml->workbookPr)) {
        $val = strtolower((string)$wbXml->workbookPr['date1904']);
        $date1904 = ($val === '1' || $val === 'true');
    }

    $rels = [];
    $relsXml = xlsx_load_xml(xlsx_zip_get_string($zip, 'xl/_rels/workbook.xml.rels'));
    if ($relsXml !== null) {
        foreach ($relsXml->children() as $rel) {
            if ($rel->getName() !== 'Relationship') {
                continue;
            }
            $id = (string)$rel['Id'];
            $target = str_replace('\\', '/', (string)$rel['Target']);
            if ($target !== '' && $target[0] === '/') {
                $target = ltrim($target, '/');
            } elseif (!str_starts_with_compat($target, 'xl/')) {
                $target = 'xl/' . ltrim($target, './');
            }
            $rels[$id] = $target;
        }
    }

    $sheets = [];
    if (isset($wbXml->sheets) && isset($wbXml->sheets->sheet)) {
        $sheetIdx = 1;
        foreach ($wbXml->sheets->sheet as $sheetNode) {
            $name = (string)$sheetNode['name'];
            $rNs = $sheetNode->attributes('http://schemas.openxmlformats.org/officeDocument/2006/relationships');
            $rid = isset($rNs['id']) ? (string)$rNs['id'] : '';
            $targetPath = ($rid !== '' && isset($rels[$rid]))
                ? $rels[$rid]
                : ('xl/worksheets/sheet' . $sheetIdx . '.xml');
            $sheets[] = [
                'name' => $name !== '' ? $name : ('Sheet' . $sheetIdx),
                'path' => $targetPath,
            ];
            $sheetIdx++;
        }
    }

    return [
        'date1904' => $date1904,
        'sheets' => $sheets,
    ];
}

function xlsx_is_all_uppercase_name(string $text): bool
{
    if (!preg_match_all('/[A-Za-zА-ЯІЇЄҐа-яіїєґ]/u', $text, $m)) {
        return false;
    }
    if (count($m[0]) < 4) {
        return false;
    }
    $hasLower = preg_match('/[a-zа-яіїєґ]/u', $text) === 1;
    $hasUpper = preg_match('/[A-ZА-ЯІЇЄҐ]/u', $text) === 1;
    return $hasUpper && !$hasLower;
}

/**
 * @param string $raw
 * @return array ['value' => string, 'wasUpperNormalized' => bool]
 */
function xlsx_normalize_full_name(string $raw): array
{
    $cleaned = clean_text($raw);
    if ($cleaned === '') {
        return ['value' => '', 'wasUpperNormalized' => false];
    }
    if (!xlsx_is_all_uppercase_name($cleaned)) {
        return ['value' => $cleaned, 'wasUpperNormalized' => false];
    }

    $words = explode(' ', $cleaned);
    $normalizedWords = [];
    foreach ($words as $word) {
        $parts = explode('-', $word);
        $normParts = [];
        foreach ($parts as $part) {
            if ($part === '') {
                $normParts[] = $part;
                continue;
            }
            $first = mb_upper(mb_sub($part, 0, 1));
            $rest = mb_lower(mb_sub($part, 1));
            $normParts[] = $first . $rest;
        }
        $normalizedWords[] = implode('-', $normParts);
    }

    $normalized = implode(' ', $normalizedWords);
    return [
        'value' => $normalized,
        'wasUpperNormalized' => $normalized !== $cleaned,
    ];
}

/**
 * @param array|null $cellData ['v' => string, 'isNum' => bool, 'isDate' => bool]
 * @param bool $date1904
 * @return array ['value' => string, 'rawValue' => string, 'wasDateAutoFixed' => bool]
 */
function xlsx_extract_registration_cell(?array $cellData, bool $date1904): array
{
    if ($cellData === null || !isset($cellData['v']) || $cellData['v'] === '') {
        return ['value' => '', 'rawValue' => '', 'wasDateAutoFixed' => false];
    }

    $rawVal = (string)$cellData['v'];
    $rawText = clean_text($rawVal);

    if (!empty($cellData['isNum']) && is_numeric($rawVal)) {
        $num = (float)$rawVal;
        $looksLikeExcelDate = !empty($cellData['isDate']) && $num >= 36526 && $num <= 73050;
        if ($looksLikeExcelDate) {
            $d = xlsx_serial_to_date($num, $date1904);
            if ($d !== null && $d[0] >= 2000 && $d[0] <= 2100 && $d[1] >= 1 && $d[1] <= 12) {
                $fullDate = sprintf('%02d.%02d.%04d', $d[2], $d[1], $d[0]);
                if ($d[2] === 1) {
                    $fixed = sprintf('%02d-%04d', $d[1], $d[0]);
                    return [
                        'value' => $fixed,
                        'rawValue' => $fullDate,
                        'wasDateAutoFixed' => true,
                    ];
                }
                return [
                    'value' => $fullDate,
                    'rawValue' => $fullDate,
                    'wasDateAutoFixed' => false,
                ];
            }
        }
    }

    if (preg_match('/^(\d{4})-(\d{2})-01(?:T.*)?$/', $rawText, $m)) {
        $fixed = $m[2] . '-' . $m[1];
        return [
            'value' => $fixed,
            'rawValue' => $rawText,
            'wasDateAutoFixed' => true,
        ];
    }

    return [
        'value' => $rawText,
        'rawValue' => $rawText,
        'wasDateAutoFixed' => false,
    ];
}

/**
 * @param array|null $cellData
 * @param bool $date1904
 * @return string
 */
function xlsx_extract_date_or_period_cell(?array $cellData, bool $date1904): string
{
    if ($cellData === null || !isset($cellData['v']) || $cellData['v'] === '') {
        return '';
    }
    $rawVal = (string)$cellData['v'];
    if (!empty($cellData['isNum']) && !empty($cellData['isDate']) && is_numeric($rawVal)) {
        $num = (float)$rawVal;
        if ($num >= 30000 && $num <= 80000) {
            $d = xlsx_serial_to_date($num, $date1904);
            if ($d !== null && $d[0] >= 1990 && $d[0] <= 2100) {
                return sprintf('%02d.%02d.%04d', $d[2], $d[1], $d[0]);
            }
        }
    }
    return clean_text($rawVal);
}

/**
 * @param array|null $cellData
 * @param bool $date1904
 * @return string
 */
function xlsx_extract_cell_string(?array $cellData, bool $date1904): string
{
    if ($cellData === null || !isset($cellData['v']) || $cellData['v'] === '') {
        return '';
    }
    $rawVal = (string)$cellData['v'];
    if (!empty($cellData['isNum']) && !empty($cellData['isDate']) && is_numeric($rawVal)) {
        $num = (float)$rawVal;
        if ($num >= 30000 && $num <= 80000) {
            $d = xlsx_serial_to_date($num, $date1904);
            if ($d !== null && $d[0] >= 1990 && $d[0] <= 2100) {
                return sprintf('%02d.%02d.%04d', $d[2], $d[1], $d[0]);
            }
        }
    }
    return clean_text($rawVal);
}

/**
 * @param string $rawVolume
 * @param string $regNumber
 * @param string $programTitle
 * @param string $notes
 * @return array
 */
function xlsx_parse_volume_and_doc_type(
    string $rawVolume,
    string $regNumber,
    string $programTitle,
    string $notes
): array {
    $cleanVol = clean_text($rawVolume);
    $regLower = mb_lower($regNumber);
    $combinedLower = mb_lower($programTitle . ' ' . $notes . ' ' . $regNumber);

    if ($regLower === 'подяка' || str_starts_with_compat($regLower, 'подяк')) {
        return [
            'documentType' => 'acknowledgement',
            'hours' => null,
            'ects' => null,
            'volumeDisplay' => 'Відзнака / Подяка',
        ];
    }

    $documentType = str_contains_compat($combinedLower, 'стажуван') ? 'internship' : 'certificate';

    if ($cleanVol === '' || $cleanVol === '-' || $cleanVol === '—') {
        return [
            'documentType' => $documentType,
            'hours' => null,
            'ects' => null,
            'volumeDisplay' => '',
        ];
    }

    if (preg_match('/^\d+(?:[.,]\d+)?$/', $cleanVol)) {
        $num = (float)str_replace(',', '.', $cleanVol);
        if (!is_finite($num) || $num <= 0) {
            return [
                'documentType' => $documentType,
                'hours' => null,
                'ects' => null,
                'volumeDisplay' => '',
            ];
        }
        $numDisplay = (floor($num) == $num) ? (string)(int)$num : (string)$num;
        return [
            'documentType' => $documentType,
            'hours' => $num,
            'ects' => null,
            'volumeDisplay' => $numDisplay . ' год.',
        ];
    }

    $hours = null;
    if (preg_match('/(\d+(?:[.,]\d+)?)\s*(?:акад\.?\s*)?(?:год|годин|h\b)/iu', $cleanVol, $hm)) {
        $hVal = (float)str_replace(',', '.', $hm[1]);
        if (is_finite($hVal)) {
            $hours = $hVal;
        }
    }

    $ects = null;
    if (preg_match('/(\d+(?:[.,]\d+)?)\s*(?:кред|ects|єктс)/iu', $cleanVol, $em)) {
        $eVal = (float)str_replace(',', '.', $em[1]);
        if (is_finite($eVal)) {
            $ects = $eVal;
        }
    }

    return [
        'documentType' => $documentType,
        'hours' => $hours,
        'ects' => $ects,
        'volumeDisplay' => $cleanVol,
    ];
}

/**
 * @param array $candidates
 * @return string
 */
function xlsx_extract_year_from_strings(array $candidates): string
{
    $found = [];
    foreach ($candidates as $text) {
        if ($text === '') {
            continue;
        }
        if (preg_match_all('/\b20\d{2}\b/', (string)$text, $matches)) {
            foreach ($matches[0] as $y) {
                $found[$y] = true;
            }
        }
    }
    if (empty($found)) {
        return '';
    }
    $years = array_keys($found);
    sort($years, SORT_STRING);
    return implode(' - ', $years);
}

function xlsx_classify_header(string $rawHeader): string
{
    $h = mb_lower(clean_text($rawHeader));
    if ($h === '' || str_starts_with_compat($h, '__empty')) {
        return 'ignore';
    }

    if ($h === '№' || str_contains_compat($h, '№ з/п') || $h === 'з/п') {
        return 'index';
    }
    if (str_contains_compat($h, 'приміт')) {
        return 'notes';
    }
    if (str_contains_compat($h, 'цільов') || str_contains_compat($h, 'аудитор')) {
        return 'targetAudience';
    }
    if (str_contains_compat($h, 'форма реаліз') || str_contains_compat($h, 'форма навчан')) {
        return 'deliveryForm';
    }
    if (str_contains_compat($h, 'дата видачі') || $h === 'дата') {
        return 'issueDate';
    }
    if (
        str_contains_compat($h, 'яка підписала') ||
        str_contains_compat($h, 'що підписала') ||
        str_contains_compat($h, 'посадова особа') ||
        str_contains_compat($h, 'посада') ||
        str_contains_compat($h, 'підпис') ||
        str_contains_compat($h, 'проректор')
    ) {
        return 'signedBy';
    }
    if (
        str_contains_compat($h, 'прізвище') ||
        str_contains_compat($h, 'піб') ||
        str_contains_compat($h, 'слухач') ||
        str_contains_compat($h, 'здобувач')
    ) {
        return 'fullName';
    }
    if (
        str_contains_compat($h, 'реєстраційний номер') ||
        str_contains_compat($h, 'серія та реєстр') ||
        str_contains_compat($h, 'серія') ||
        str_contains_compat($h, 'номер документа') ||
        str_contains_compat($h, 'номер сертифіката') ||
        str_contains_compat($h, 'номер свідоцтва')
    ) {
        return 'registrationNumber';
    }
    if (
        str_contains_compat($h, 'найменування структурного') ||
        str_contains_compat($h, 'структурного підрозділу') ||
        str_contains_compat($h, 'структурний підрозділ') ||
        str_contains_compat($h, 'підрозділ') ||
        str_contains_compat($h, 'факультет')
    ) {
        return 'department';
    }
    if (str_contains_compat($h, 'строки') || str_contains_compat($h, 'терміни') || str_contains_compat($h, 'період')) {
        return 'period';
    }
    if (
        str_contains_compat($h, 'назва теми') ||
        str_contains_compat($h, 'підсумков') ||
        str_contains_compat($h, 'випускної роботи') ||
        str_contains_compat($h, 'тема')
    ) {
        return 'topic';
    }
    if (
        str_contains_compat($h, 'назва програми') ||
        str_contains_compat($h, 'назва освітньої програми') ||
        str_contains_compat($h, 'назва відповідної робочої') ||
        str_contains_compat($h, 'назва робочої програми') ||
        str_contains_compat($h, 'назва кафедри') ||
        str_contains_compat($h, 'програма')
    ) {
        return 'programTitle';
    }
    if (
        str_contains_compat($h, 'програмних результатів') ||
        str_contains_compat($h, 'обсяг') ||
        str_contains_compat($h, 'кредит') ||
        str_contains_compat($h, 'годин') ||
        str_contains_compat($h, 'год.')
    ) {
        return 'volume';
    }

    return 'notes';
}

/**
 * @param array $values
 * @return bool
 */
function xlsx_is_header_row_values(array $values): bool
{
    $nonEmpty = [];
    foreach ($values as $v) {
        if ($v !== '') {
            $nonEmpty[] = $v;
        }
    }
    if (count($nonEmpty) < 3) {
        return false;
    }
    $joined = mb_lower(implode(' ', $nonEmpty));
    if (str_contains_compat($joined, 'таблиця обліку') && !str_contains_compat($joined, 'прізвище')) {
        return false;
    }
    return (
        str_contains_compat($joined, 'прізвище') ||
        str_contains_compat($joined, 'піб') ||
        str_contains_compat($joined, 'слухач') ||
        str_contains_compat($joined, 'реєстраційний номер') ||
        str_contains_compat($joined, 'назва програми') ||
        str_contains_compat($joined, 'назва освітньої програми') ||
        str_contains_compat($joined, 'структурного підрозділу')
    );
}

/**
 * Перевіряє масив рядків на дублікати в базі MariaDB/MySQL і всередині пакета.
 *
 * @param DbConnection $db
 * @param array $rows
 * @param array $warnings
 * @return array ['rows' => array, 'warnings' => array, 'duplicatesCount' => int]
 */
function apply_db_duplicate_checks(DbConnection $db, array $rows, array $warnings = []): array
{
    $existingByRegName = [];
    $existingByRegOnly = [];
    $existingByNameProgramYear = [];

    $existingRows = $db->queryAll(
        'SELECT `id`, `registration_number`, `full_name`, `program_title`, `year`
         FROM `certificates`
         WHERE `deleted_at` IS NULL'
    );

    foreach ($existingRows as $er) {
        $nameL = mb_lower(clean_text($er['full_name']));
        $regL = mb_lower(clean_text($er['registration_number']));
        $progL = mb_lower(clean_text($er['program_title']));
        $yearL = clean_text($er['year']);

        if ($regL !== '' && $regL !== 'подяка' && $regL !== 'б/н' && $regL !== '-' && $regL !== '—') {
            $existingByRegOnly[$regL] = (string)$er['id'];
            if ($nameL !== '') {
                $existingByRegName[$regL . '|' . $nameL] = (string)$er['id'];
            }
        }
        if ($nameL !== '' && $progL !== '') {
            $existingByNameProgramYear[$nameL . '|' . $progL . '|' . $yearL] = (string)$er['id'];
        }
    }

    $seenInBatch = [];
    $duplicatesCount = 0;

    foreach ($rows as $idx => $row) {
        $rowWarnings = isset($row['warnings']) && is_array($row['warnings']) ? $row['warnings'] : [];
        $fullName = isset($row['fullName']) ? clean_text($row['fullName']) : '';
        $regNumber = isset($row['registrationNumber']) ? clean_text($row['registrationNumber']) : '';
        $programTitle = isset($row['programTitle']) ? clean_text($row['programTitle']) : '';
        $period = isset($row['period']) ? clean_text($row['period']) : '';
        $year = isset($row['year']) ? clean_text($row['year']) : '';
        $rowNumber = isset($row['rowNumber']) ? (int)$row['rowNumber'] : ($idx + 1);
        $sheetName = isset($row['sheetName']) ? (string)$row['sheetName'] : 'Sheet1';

        $isDuplicate = false;
        $duplicateOfId = null;
        $nameL = mb_lower($fullName);
        $regL = mb_lower($regNumber);
        $progL = mb_lower($programTitle);

        if ($regL !== '' && $regL !== 'подяка' && $regL !== 'б/н' && $regL !== '-' && $regL !== '—') {
            $match = null;
            if (isset($existingByRegName[$regL . '|' . $nameL])) {
                $match = $existingByRegName[$regL . '|' . $nameL];
            } elseif (isset($existingByRegOnly[$regL])) {
                $match = $existingByRegOnly[$regL];
            }
            if ($match !== null) {
                $isDuplicate = true;
                $duplicateOfId = $match;
                $msg = 'Можливий дублікат у базі (співпадіння номера «' . $regNumber . '», ID: ' . $match . ')';
                $rowWarnings[] = $msg;
                $warnings[] = [
                    'rowNumber' => $rowNumber,
                    'sheetName' => $sheetName,
                    'level' => 'warning',
                    'code' => 'DB_DUPLICATE_REG',
                    'message' => 'Рядок ' . $rowNumber . ' (' . $fullName . '): ' . $msg,
                ];
            }
        }

        if (!$isDuplicate && $progL !== '') {
            $pk = $nameL . '|' . $progL . '|' . $year;
            if (isset($existingByNameProgramYear[$pk])) {
                $matchPerson = $existingByNameProgramYear[$pk];
                $isDuplicate = true;
                $duplicateOfId = $matchPerson;
                $msg = 'Можливий дублікат у базі за ПІБ, програмою та роком (ID: ' . $matchPerson . ')';
                $rowWarnings[] = $msg;
                $warnings[] = [
                    'rowNumber' => $rowNumber,
                    'sheetName' => $sheetName,
                    'level' => 'warning',
                    'code' => 'DB_DUPLICATE_PERSON',
                    'message' => 'Рядок ' . $rowNumber . ' (' . $fullName . '): ' . $msg,
                ];
            }
        }

        $inBatchKey = ($regL !== '' && $regL !== 'подяка' && $regL !== 'б/н')
            ? ('reg:' . $regL . '|' . $nameL)
            : ('person:' . $nameL . '|' . $progL . '|' . $period);

        if (isset($seenInBatch[$inBatchKey])) {
            $isDuplicate = true;
            $firstRow = $seenInBatch[$inBatchKey];
            $msg = 'Повторний запис усередині завантаженого файлу (збіг із рядком ' . $firstRow . ')';
            $rowWarnings[] = $msg;
            $warnings[] = [
                'rowNumber' => $rowNumber,
                'sheetName' => $sheetName,
                'level' => 'warning',
                'code' => 'BATCH_DUPLICATE',
                'message' => 'Рядок ' . $rowNumber . ' (' . $fullName . '): ' . $msg,
            ];
        } else {
            $seenInBatch[$inBatchKey] = (string)$rowNumber;
        }

        if ($isDuplicate) {
            $duplicatesCount++;
        }

        $rows[$idx]['isDuplicate'] = $isDuplicate;
        $rows[$idx]['duplicateOfId'] = $duplicateOfId;
        $rows[$idx]['warnings'] = $rowWarnings;
    }

    return [
        'rows' => $rows,
        'warnings' => $warnings,
        'duplicatesCount' => $duplicatesCount,
    ];
}

/**
 * Основна функція парсингу файлу .xlsx.
 *
 * @param string $filePath
 * @param array $options
 * @param DbConnection|null $db
 * @return array
 */
function parse_xlsx_file(string $filePath, array $options, ?DbConnection $db = null): array
{
    if (!class_exists('ZipArchive') || !extension_loaded('simplexml')) {
        throw new RuntimeException('ZIP_EXTENSION_MISSING');
    }

    $zip = new ZipArchive();
    $openRes = $zip->open($filePath);
    if ($openRes !== true) {
        throw new RuntimeException('Не вдалося відкрити .xlsx файл як ZIP-архів (код помилки: ' . $openRes . ').');
    }

    try {
        $sharedStrings = xlsx_read_shared_strings($zip);
        $dateStyleMap = xlsx_read_date_style_map($zip);
        $wbInfo = xlsx_read_workbook_sheets($zip);
        $date1904 = !empty($wbInfo['date1904']);
        $sheets = $wbInfo['sheets'];

        $originalFilename = isset($options['originalFilename']) ? (string)$options['originalFilename'] : 'import.xlsx';
        $fallbackDepartment = isset($options['fallbackDepartment']) ? clean_text($options['fallbackDepartment']) : '';
        $fallbackYear = isset($options['fallbackYear']) ? clean_text($options['fallbackYear']) : '';
        $fallbackProgram = isset($options['fallbackProgram']) ? clean_text($options['fallbackProgram']) : '';

        $rows = [];
        $warnings = [];
        $departmentsSet = [];
        $yearsSet = [];
        $sheetsProcessed = 0;

        foreach ($sheets as $sheetInfo) {
            $sheetName = (string)$sheetInfo['name'];
            $sheetXml = xlsx_load_xml(xlsx_zip_get_string($zip, (string)$sheetInfo['path']));
            if ($sheetXml === null || !isset($sheetXml->sheetData)) {
                continue;
            }

            $grid = [];
            $maxRow = -1;
            $maxCol = -1;

            foreach ($sheetXml->sheetData->row as $rowNode) {
                $rIdxAttr = isset($rowNode['r']) ? ((int)$rowNode['r']) - 1 : ($maxRow + 1);
                if ($rIdxAttr > $maxRow) {
                    $maxRow = $rIdxAttr;
                }
                if (!isset($grid[$rIdxAttr])) {
                    $grid[$rIdxAttr] = [];
                }
                $nextColFallback = 0;

                foreach ($rowNode->c as $cNode) {
                    $ref = isset($cNode['r']) ? (string)$cNode['r'] : '';
                    $parsedRef = $ref !== '' ? xlsx_parse_cell_ref($ref) : null;
                    if ($parsedRef !== null) {
                        $r = $parsedRef[0];
                        $c = $parsedRef[1];
                        $nextColFallback = $c + 1;
                    } else {
                        $r = $rIdxAttr;
                        $c = $nextColFallback;
                        $nextColFallback++;
                    }

                    if ($r > $maxRow) {
                        $maxRow = $r;
                    }
                    if ($c > $maxCol) {
                        $maxCol = $c;
                    }

                    $t = isset($cNode['t']) ? (string)$cNode['t'] : '';
                    $sIdx = isset($cNode['s']) ? (int)$cNode['s'] : 0;
                    $isDate = isset($dateStyleMap[$sIdx]) && $dateStyleMap[$sIdx];
                    $isNum = false;
                    $valStr = '';

                    if ($t === 's') {
                        $idx = isset($cNode->v) ? (int)$cNode->v : -1;
                        $valStr = isset($sharedStrings[$idx]) ? $sharedStrings[$idx] : '';
                    } elseif ($t === 'inlineStr') {
                        if (isset($cNode->is->t)) {
                            $valStr = (string)$cNode->is->t;
                        } elseif (isset($cNode->is->r)) {
                            $parts = [];
                            foreach ($cNode->is->r as $run) {
                                if (isset($run->t)) {
                                    $parts[] = (string)$run->t;
                                }
                            }
                            $valStr = implode('', $parts);
                        }
                    } elseif ($t === 'b') {
                        $valStr = ((string)$cNode->v === '1') ? 'TRUE' : 'FALSE';
                    } elseif ($t === 'e') {
                        $valStr = '';
                    } elseif ($t === 'str') {
                        $valStr = isset($cNode->v) ? (string)$cNode->v : '';
                    } else {
                        // Число або загальне значення
                        if (isset($cNode->v)) {
                            $valStr = (string)$cNode->v;
                            $isNum = true;
                        }
                    }

                    $grid[$r][$c] = [
                        'v' => $valStr,
                        'isNum' => $isNum,
                        'isDate' => $isDate,
                    ];
                }
            }

            if ($maxRow < 0 || $maxCol < 0) {
                continue;
            }

            // Заповнення вертикальних об'єднань комірок
            if (isset($sheetXml->mergeCells) && isset($sheetXml->mergeCells->mergeCell)) {
                foreach ($sheetXml->mergeCells->mergeCell as $mc) {
                    $rangeRef = (string)$mc['ref'];
                    $pair = explode(':', $rangeRef);
                    if (count($pair) !== 2) {
                        continue;
                    }
                    $start = xlsx_parse_cell_ref($pair[0]);
                    $end = xlsx_parse_cell_ref($pair[1]);
                    if ($start === null || $end === null) {
                        continue;
                    }
                    if ($start[1] === $end[1] && $end[0] > $start[0]) {
                        $col = $start[1];
                        $topCell = isset($grid[$start[0]][$col]) ? $grid[$start[0]][$col] : null;
                        if ($topCell === null || $topCell['v'] === '') {
                            continue;
                        }
                        for ($r = $start[0] + 1; $r <= $end[0]; $r++) {
                            if (!isset($grid[$r][$col]) || $grid[$r][$col]['v'] === '') {
                                $grid[$r][$col] = $topCell;
                            }
                        }
                    }
                }
            }

            // Пошук заголовка в перших 15 рядках
            $scanEnd = min($maxRow, 14);
            $headerRowIdx = -1;
            for ($r = 0; $r <= $scanEnd; $r++) {
                $rowVals = [];
                for ($c = 0; $c <= $maxCol; $c++) {
                    $cell = isset($grid[$r][$c]) ? $grid[$r][$c] : null;
                    $rowVals[] = xlsx_extract_cell_string($cell, $date1904);
                }
                if (xlsx_is_header_row_values($rowVals)) {
                    $headerRowIdx = $r;
                    break;
                }
            }

            if ($headerRowIdx === -1) {
                for ($r = 0; $r <= $scanEnd; $r++) {
                    $rowVals = [];
                    $nonEmpty = 0;
                    for ($c = 0; $c <= $maxCol; $c++) {
                        $cell = isset($grid[$r][$c]) ? $grid[$r][$c] : null;
                        $s = xlsx_extract_cell_string($cell, $date1904);
                        $rowVals[] = $s;
                        if ($s !== '') {
                            $nonEmpty++;
                        }
                    }
                    $joined = mb_lower(implode(' ', $rowVals));
                    if ($nonEmpty >= 3 && !str_contains_compat($joined, 'таблиця обліку')) {
                        $headerRowIdx = $r;
                        break;
                    }
                }
            }

            if ($headerRowIdx === -1) {
                continue;
            }
            $sheetsProcessed++;

            $columnRoles = [];
            $rawHeaders = [];
            for ($c = 0; $c <= $maxCol; $c++) {
                $cell = isset($grid[$headerRowIdx][$c]) ? $grid[$headerRowIdx][$c] : null;
                $text = xlsx_extract_cell_string($cell, $date1904);
                $rawHeaders[$c] = $text;
                $columnRoles[$c] = xlsx_classify_header($text);
            }

            for ($r = $headerRowIdx + 1; $r <= $maxRow; $r++) {
                if (!isset($grid[$r])) {
                    continue;
                }

                $fullNameRaw = '';
                $regNumber = '';
                $rawRegNumber = '';
                $wasDateAutoFixed = false;
                $programTitle = '';
                $department = '';
                $period = '';
                $issueDate = '';
                $volumeRaw = '';
                $targetAudience = '';
                $deliveryForm = '';
                $signedBy = '';
                $topic = '';
                $notesParts = [];
                $nonEmptyCount = 0;
                $allCellStrings = [];

                for ($c = 0; $c <= $maxCol; $c++) {
                    $cell = isset($grid[$r][$c]) ? $grid[$r][$c] : null;
                    if ($cell === null) {
                        continue;
                    }
                    $role = isset($columnRoles[$c]) ? $columnRoles[$c] : 'ignore';

                    if ($role === 'registrationNumber') {
                        $reg = xlsx_extract_registration_cell($cell, $date1904);
                        if ($reg['value'] !== '') {
                            $nonEmptyCount++;
                            $allCellStrings[] = $reg['value'];
                            if ($regNumber === '') {
                                $regNumber = $reg['value'];
                                $rawRegNumber = $reg['rawValue'];
                                $wasDateAutoFixed = $reg['wasDateAutoFixed'];
                            }
                        }
                        continue;
                    }

                    if ($role === 'issueDate') {
                        $dVal = xlsx_extract_date_or_period_cell($cell, $date1904);
                        if ($dVal !== '') {
                            $nonEmptyCount++;
                            $allCellStrings[] = $dVal;
                            if ($issueDate === '') {
                                $issueDate = $dVal;
                            }
                        }
                        continue;
                    }

                    $val = xlsx_extract_cell_string($cell, $date1904);
                    if ($val === '') {
                        continue;
                    }
                    $nonEmptyCount++;
                    $allCellStrings[] = $val;

                    switch ($role) {
                        case 'fullName':
                            if ($fullNameRaw === '') {
                                $fullNameRaw = $val;
                            }
                            break;
                        case 'programTitle':
                            if ($programTitle === '') {
                                $programTitle = $val;
                            }
                            break;
                        case 'department':
                            if ($department === '') {
                                $department = $val;
                            }
                            break;
                        case 'period':
                            if ($period === '') {
                                $period = $val;
                            }
                            break;
                        case 'volume':
                            if ($volumeRaw === '') {
                                $volumeRaw = $val;
                            }
                            break;
                        case 'targetAudience':
                            if ($targetAudience === '') {
                                $targetAudience = $val;
                            }
                            break;
                        case 'deliveryForm':
                            if ($deliveryForm === '') {
                                $deliveryForm = $val;
                            }
                            break;
                        case 'signedBy':
                            if ($signedBy === '') {
                                $signedBy = $val;
                            }
                            break;
                        case 'topic':
                            if ($topic === '') {
                                $topic = $val;
                            }
                            break;
                        case 'notes':
                            $label = isset($rawHeaders[$c]) ? $rawHeaders[$c] : '';
                            $notesParts[] = ($label !== '' && !str_starts_with_compat($label, '__EMPTY'))
                                ? ($label . ': ' . $val)
                                : $val;
                            break;
                        default:
                            break;
                    }
                }

                if ($nonEmptyCount === 0) {
                    continue;
                }

                $joinedRow = mb_lower(implode(' ', $allCellStrings));
                if ($nonEmptyCount === 1 && preg_match('/^\d+\.?$/', $allCellStrings[0])) {
                    continue;
                }
                if (
                    (str_contains_compat($joinedRow, 'таблиця обліку') &&
                        (str_contains_compat($joinedRow, 'сертифікат') ||
                            str_contains_compat($joinedRow, 'свідоцтв') ||
                            str_contains_compat($joinedRow, 'документ'))) ||
                    (str_contains_compat($joinedRow, 'прізвище') &&
                        str_contains_compat($joinedRow, 'структурного підрозділу'))
                ) {
                    continue;
                }

                $nameNorm = xlsx_normalize_full_name($fullNameRaw);
                $fullName = $nameNorm['value'];
                $wasUpperNormalized = $nameNorm['wasUpperNormalized'];
                if ($fullName === '') {
                    continue;
                }

                if ($department === '' && $fallbackDepartment !== '') {
                    $department = $fallbackDepartment;
                }
                if ($programTitle === '' && $fallbackProgram !== '') {
                    $programTitle = $fallbackProgram;
                }
                if ($topic !== '' && $topic !== '-' && $topic !== '—') {
                    array_unshift($notesParts, 'Тема роботи: ' . $topic);
                }
                $notes = implode(' | ', $notesParts);

                if ($issueDate === '' && $regNumber !== '') {
                    if (preg_match('/^(?:№\s*)?(.+?)\s+від\s+(\d{2}\.\d{2}\.\d{4})$/iu', $regNumber, $rm)) {
                        $rawRegNumber = $rawRegNumber !== '' ? $rawRegNumber : $regNumber;
                        $regNumber = clean_text($rm[1]);
                        $issueDate = $rm[2];
                    }
                }

                if ($issueDate === '' && preg_match('/^\d{2}\.\d{2}\.\d{4}$/', $period)) {
                    $issueDate = $period;
                }

                $year = xlsx_extract_year_from_strings([$issueDate, $period, $fallbackYear, $originalFilename]);
                if ($year === '') {
                    $year = 'Не вказано';
                }

                $parsedVolume = xlsx_parse_volume_and_doc_type($volumeRaw, $regNumber, $programTitle, $notes);
                $rowWarnings = [];
                $displayRowNum = $r + 1;

                if ($wasDateAutoFixed) {
                    $msg = 'Виправлено автоформат дати Excel у реєстраційному номері («' . $rawRegNumber . '» → «' . $regNumber . '»)';
                    $rowWarnings[] = $msg;
                    $warnings[] = [
                        'rowNumber' => $displayRowNum,
                        'sheetName' => $sheetName,
                        'level' => 'info',
                        'code' => 'EXCEL_DATE_REG_FIXED',
                        'message' => 'Рядок ' . $displayRowNum . ': ' . $msg,
                    ];
                }

                if ($wasUpperNormalized) {
                    $msg = 'Нормалізовано регістр ПІБ («' . $fullNameRaw . '» → «' . $fullName . '»)';
                    $rowWarnings[] = $msg;
                    $warnings[] = [
                        'rowNumber' => $displayRowNum,
                        'sheetName' => $sheetName,
                        'level' => 'info',
                        'code' => 'NAME_CASE_NORMALIZED',
                        'message' => 'Рядок ' . $displayRowNum . ': ' . $msg,
                    ];
                }

                if ($regNumber === '') {
                    $msg = 'Відсутній реєстраційний номер документа';
                    $rowWarnings[] = $msg;
                    $warnings[] = [
                        'rowNumber' => $displayRowNum,
                        'sheetName' => $sheetName,
                        'level' => 'warning',
                        'code' => 'MISSING_REG_NUMBER',
                        'message' => 'Рядок ' . $displayRowNum . ' (' . $fullName . '): ' . $msg,
                    ];
                }

                if ($department !== '') {
                    $departmentsSet[$department] = true;
                }
                if ($year !== '' && $year !== 'Не вказано') {
                    $yearsSet[$year] = true;
                }

                $rows[] = [
                    'tempKey' => uuid_v4(),
                    'rowNumber' => $displayRowNum,
                    'sheetName' => $sheetName,
                    'documentType' => $parsedVolume['documentType'],
                    'registrationNumber' => $regNumber,
                    'rawRegistrationNumber' => $rawRegNumber !== '' ? $rawRegNumber : $regNumber,
                    'fullName' => $fullName,
                    'programTitle' => $programTitle,
                    'department' => $department,
                    'facultyGroup' => $department,
                    'targetAudience' => $targetAudience,
                    'hours' => $parsedVolume['hours'],
                    'ects' => $parsedVolume['ects'],
                    'volumeDisplay' => $parsedVolume['volumeDisplay'],
                    'deliveryForm' => $deliveryForm,
                    'issueDate' => $issueDate,
                    'period' => $period,
                    'year' => $year,
                    'signedBy' => $signedBy,
                    'notes' => $notes,
                    'isDuplicate' => false,
                    'duplicateOfId' => null,
                    'warnings' => $rowWarnings,
                ];
            }
        }
    } finally {
        $zip->close();
    }

    $duplicatesCount = 0;
    if ($db !== null && !empty($options['checkDbDuplicates'])) {
        $checked = apply_db_duplicate_checks($db, $rows, $warnings);
        $rows = $checked['rows'];
        $warnings = $checked['warnings'];
        $duplicatesCount = (int)$checked['duplicatesCount'];
    }

    $deptKeys = array_keys($departmentsSet);
    $detectedDepartment = count($deptKeys) === 1
        ? $deptKeys[0]
        : ($fallbackDepartment !== '' ? $fallbackDepartment : (isset($deptKeys[0]) ? $deptKeys[0] : ''));

    $yearKeys = array_keys($yearsSet);
    $detectedYear = count($yearKeys) === 1
        ? $yearKeys[0]
        : ($fallbackYear !== '' ? $fallbackYear : xlsx_extract_year_from_strings([$originalFilename]));
    if ($detectedYear === '') {
        $detectedYear = 'Не вказано';
    }

    return [
        'rows' => $rows,
        'warnings' => $warnings,
        'detectedDepartment' => $detectedDepartment,
        'detectedYear' => $detectedYear,
        'sheetsProcessed' => $sheetsProcessed,
        'duplicatesCount' => $duplicatesCount,
    ];
}
