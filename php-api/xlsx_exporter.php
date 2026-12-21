<?php
if (!defined('APP_API_ENTRYPOINT')) {
    http_response_code(403);
    exit('Forbidden');
}

/**
 * Компактний генератор OpenXML (.xlsx) на ZipArchive із fallback на CSV UTF-8 з BOM.
 * 19 колонок — 1-в-1 із server/src/services/excelExporter.ts.
 */

function xlsx_export_col_letter(int $colIndexZeroBased): string
{
    $n = $colIndexZeroBased + 1;
    $out = '';
    while ($n > 0) {
        $mod = ($n - 1) % 26;
        $out = chr(65 + $mod) . $out;
        $n = (int)(($n - $mod) / 26);
    }
    return $out;
}

function xlsx_export_escape_xml(string $str): string
{
    // Видаляємо недопустимі керуючі символи XML 1.0
    $clean = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', $str);
    return htmlspecialchars((string)$clean, ENT_QUOTES | ENT_XML1, 'UTF-8');
}

/**
 * @param array $records
 * @return array
 */
function export_get_headers(): array
{
    return [
        '№ з/п',
        'ID верифікації',
        'Тип документа',
        'Реєстраційний номер',
        'ПІБ слухача',
        'Назва освітньої програми',
        'Структурний підрозділ',
        'Група / Факультет',
        'Цільова аудиторія',
        'Обсяг (відображення)',
        'Години',
        'Кредити ЄКТС',
        'Форма реалізації',
        'Дата видачі',
        'Період навчання',
        'Рік',
        'Підписант / Видавець',
        'Примітки',
        'Статус',
    ];
}

/**
 * @param array $rec
 * @param int $index
 * @return array
 */
function export_record_to_row(array $rec, int $index): array
{
    $statusLabels = [
        'published' => 'Опубліковано',
        'draft' => 'Чернетка',
        'archived' => 'Архів',
    ];
    $docTypeLabels = [
        'certificate' => 'Сертифікат / Свідоцтво',
        'internship' => 'Стажування',
        'acknowledgement' => 'Подяка',
        'other' => 'Інший документ',
    ];

    $docType = isset($rec['document_type']) ? (string)$rec['document_type'] : '';
    $status = isset($rec['status']) ? (string)$rec['status'] : '';

    return [
        $index + 1,
        isset($rec['id']) ? (string)$rec['id'] : '',
        isset($docTypeLabels[$docType]) ? $docTypeLabels[$docType] : $docType,
        isset($rec['registration_number']) ? (string)$rec['registration_number'] : '',
        isset($rec['full_name']) ? (string)$rec['full_name'] : '',
        isset($rec['program_title']) ? (string)$rec['program_title'] : '',
        isset($rec['department']) ? (string)$rec['department'] : '',
        isset($rec['faculty_group']) ? (string)$rec['faculty_group'] : '',
        isset($rec['target_audience']) ? (string)$rec['target_audience'] : '',
        isset($rec['volume_display']) ? (string)$rec['volume_display'] : '',
        (isset($rec['hours']) && $rec['hours'] !== null && $rec['hours'] !== '') ? (float)$rec['hours'] : '',
        (isset($rec['ects']) && $rec['ects'] !== null && $rec['ects'] !== '') ? (float)$rec['ects'] : '',
        isset($rec['delivery_form']) ? (string)$rec['delivery_form'] : '',
        isset($rec['issue_date']) ? (string)$rec['issue_date'] : '',
        isset($rec['period']) ? (string)$rec['period'] : '',
        isset($rec['year']) ? (string)$rec['year'] : '',
        isset($rec['signed_by']) ? (string)$rec['signed_by'] : '',
        isset($rec['notes']) ? (string)$rec['notes'] : '',
        isset($statusLabels[$status]) ? $statusLabels[$status] : $status,
    ];
}

/**
 * Стрімить .xlsx (через ZipArchive) або CSV UTF-8 BOM (якщо zip недоступний).
 *
 * @param array $records
 * @param string $baseFilename Без розширення
 */
function stream_certificates_export(array $records, string $baseFilename): void
{
    $safeAsciiBase = preg_replace('/[^a-zA-Z0-9._-]+/', '-', $baseFilename);
    $safeAsciiBase = trim((string)$safeAsciiBase, '-_.');
    if ($safeAsciiBase === '') {
        $safeAsciiBase = 'karazin-registry-export';
    }
    $safeUtfBase = sanitize_download_filename($baseFilename, 'karazin-registry-export');

    $headers = export_get_headers();

    if (!class_exists('ZipArchive')) {
        // Fallback: CSV UTF-8 з BOM і роздільником ';' для Excel
        send_security_headers(true);
        header('Content-Type: text/csv; charset=utf-8');
        header(sprintf(
            'Content-Disposition: attachment; filename="%s.csv"; filename*=UTF-8\'\'%s',
            $safeAsciiBase,
            rawurlencode($safeUtfBase . '.csv')
        ));
        $out = fopen('php://output', 'wb');
        if ($out !== false) {
            fwrite($out, "\xEF\xBB\xBF");
            fputcsv($out, $headers, ';');
            foreach ($records as $idx => $rec) {
                fputcsv($out, export_record_to_row($rec, $idx), ';');
            }
            fclose($out);
        }
        exit;
    }

    $colWidths = [7, 24, 24, 22, 34, 48, 42, 28, 24, 26, 10, 14, 16, 14, 26, 12, 34, 36, 14];
    $tmpSheetFile = tempnam(sys_get_temp_dir(), 'kzsheet_');
    $tmpZipFile = tempnam(sys_get_temp_dir(), 'kzxlsx_');

    if ($tmpSheetFile === false || $tmpZipFile === false) {
        send_error(500, 'Internal Server Error', 'Не вдалося створити тимчасовий файл експорту.');
    }

    try {
        $sf = fopen($tmpSheetFile, 'wb');
        if ($sf === false) {
            throw new RuntimeException('Не вдалося відкрити тимчасовий потік worksheet.');
        }

        fwrite($sf, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');
        fwrite($sf, '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">');
        fwrite($sf, '<cols>');
        foreach ($colWidths as $i => $w) {
            $colNum = $i + 1;
            fwrite($sf, '<col min="' . $colNum . '" max="' . $colNum . '" width="' . $w . '" customWidth="1"/>');
        }
        fwrite($sf, '</cols>');
        fwrite($sf, '<sheetData>');

        // Рядок заголовка
        fwrite($sf, '<row r="1">');
        foreach ($headers as $cIdx => $hText) {
            $ref = xlsx_export_col_letter($cIdx) . '1';
            fwrite($sf, '<c r="' . $ref . '" s="1" t="inlineStr"><is><t>' . xlsx_export_escape_xml($hText) . '</t></is></c>');
        }
        fwrite($sf, '</row>');

        // Рядки даних
        foreach ($records as $rIdx => $rec) {
            $excelRow = $rIdx + 2;
            $vals = export_record_to_row($rec, $rIdx);
            $chunk = '<row r="' . $excelRow . '">';
            foreach ($vals as $cIdx => $val) {
                if ($val === '' || $val === null) {
                    continue;
                }
                $ref = xlsx_export_col_letter($cIdx) . $excelRow;
                if (is_int($val) || is_float($val)) {
                    if (is_finite((float)$val)) {
                        $chunk .= '<c r="' . $ref . '"><v>' . $val . '</v></c>';
                    }
                } else {
                    $chunk .= '<c r="' . $ref . '" t="inlineStr"><is><t xml:space="preserve">' . xlsx_export_escape_xml((string)$val) . '</t></is></c>';
                }
            }
            $chunk .= '</row>';
            fwrite($sf, $chunk);
        }

        fwrite($sf, '</sheetData>');
        fwrite($sf, '</worksheet>');
        fclose($sf);

        $zip = new ZipArchive();
        if ($zip->open($tmpZipFile, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Не вдалося створити .xlsx архів.');
        }

        $zip->addFromString('[Content_Types].xml',
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' .
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' .
            '<Default Extension="xml" ContentType="application/xml"/>' .
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' .
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' .
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' .
            '</Types>'
        );

        $zip->addFromString('_rels/.rels',
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' .
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' .
            '</Relationships>'
        );

        $zip->addFromString('xl/workbook.xml',
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' .
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' .
            '<sheets><sheet name="Реєстр" sheetId="1" r:id="rId1"/></sheets>' .
            '</workbook>'
        );

        $zip->addFromString('xl/_rels/workbook.xml.rels',
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' .
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' .
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' .
            '</Relationships>'
        );

        $zip->addFromString('xl/styles.xml',
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' .
            '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' .
            '<fonts count="2">' .
            '<font><sz val="11"/><name val="Calibri"/></font>' .
            '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' .
            '</fonts>' .
            '<fills count="3">' .
            '<fill><patternFill patternType="none"/></fill>' .
            '<fill><patternFill patternType="gray125"/></fill>' .
            '<fill><patternFill patternType="solid"><fgColor rgb="FF002B5C"/></patternFill></fill>' .
            '</fills>' .
            '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' .
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' .
            '<cellXfs count="2">' .
            '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' .
            '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' .
            '</cellXfs>' .
            '</styleSheet>'
        );

        $zip->addFile($tmpSheetFile, 'xl/worksheets/sheet1.xml');
        $zip->close();

        $size = @filesize($tmpZipFile);
        send_security_headers(true);
        header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        header(sprintf(
            'Content-Disposition: attachment; filename="%s.xlsx"; filename*=UTF-8\'\'%s',
            $safeAsciiBase,
            rawurlencode($safeUtfBase . '.xlsx')
        ));
        if ($size !== false) {
            header('Content-Length: ' . $size);
        }
        readfile($tmpZipFile);
    } finally {
        if (is_file($tmpSheetFile)) {
            @unlink($tmpSheetFile);
        }
        if (is_file($tmpZipFile)) {
            @unlink($tmpZipFile);
        }
    }
    exit;
}
