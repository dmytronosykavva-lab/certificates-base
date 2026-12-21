import type { WorkSheet, CellObject } from 'xlsx';
import type { DocumentType } from '../../types';
import type { ExcelPreviewResponse, ParsedPreviewRow, ParserWarning } from '../types';

export interface ClientParseOptions {
  fallbackDepartment?: string;
  fallbackYear?: string;
  fallbackProgram?: string;
}

type ColumnRole =
  | 'index'
  | 'fullName'
  | 'registrationNumber'
  | 'programTitle'
  | 'department'
  | 'period'
  | 'issueDate'
  | 'volume'
  | 'targetAudience'
  | 'deliveryForm'
  | 'signedBy'
  | 'topic'
  | 'notes'
  | 'ignore';

function cleanText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function makeTempKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isAllUpperCaseName(text: string): boolean {
  const letters = text.match(/[A-Za-zА-ЯІЇЄҐа-яіїєґ]/g);
  if (!letters || letters.length < 4) return false;
  const hasLower = /[a-zа-яіїєґ]/.test(text);
  const hasUpper = /[A-ZА-ЯІЇЄҐ]/.test(text);
  return hasUpper && !hasLower;
}

function normalizeFullName(raw: string): { value: string; wasUpperNormalized: boolean } {
  const cleaned = cleanText(raw);
  if (!cleaned) return { value: '', wasUpperNormalized: false };
  if (!isAllUpperCaseName(cleaned)) {
    return { value: cleaned, wasUpperNormalized: false };
  }

  const normalized = cleaned
    .split(' ')
    .map((word) =>
      word
        .split('-')
        .map((part) => {
          if (!part) return part;
          return (
            part.charAt(0).toLocaleUpperCase('uk-UA') +
            part.slice(1).toLocaleLowerCase('uk-UA')
          );
        })
        .join('-')
    )
    .join(' ');

  return { value: normalized, wasUpperNormalized: normalized !== cleaned };
}

function extractCellString(cell: CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (cell.t === 'd' && cell.v instanceof Date) {
    const y = cell.v.getUTCFullYear();
    const m = String(cell.v.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cell.v.getUTCDate()).padStart(2, '0');
    return `${d}.${m}.${y}`;
  }
  return cleanText(cell.w ?? cell.v);
}

function parseVolumeAndDocType(
  rawVolume: string,
  regNumber: string,
  programTitle: string,
  notes: string
): {
  documentType: DocumentType;
  hours: number | null;
  ects: number | null;
  volumeDisplay: string;
} {
  const cleanVol = cleanText(rawVolume);
  const regLower = regNumber.toLocaleLowerCase('uk-UA');
  const combinedLower = `${programTitle} ${notes} ${regNumber}`.toLocaleLowerCase('uk-UA');

  if (regLower === 'подяка' || regLower.startsWith('подяк')) {
    return {
      documentType: 'acknowledgement',
      hours: null,
      ects: null,
      volumeDisplay: 'Відзнака / Подяка',
    };
  }

  const documentType: DocumentType = combinedLower.includes('стажуван')
    ? 'internship'
    : 'certificate';

  if (!cleanVol || cleanVol === '-' || cleanVol === '—') {
    return { documentType, hours: null, ects: null, volumeDisplay: '' };
  }

  if (/^\d+(?:[.,]\d+)?$/.test(cleanVol)) {
    const num = Number(cleanVol.replace(',', '.'));
    if (!Number.isFinite(num) || num <= 0) {
      return { documentType, hours: null, ects: null, volumeDisplay: '' };
    }
    return { documentType, hours: num, ects: null, volumeDisplay: `${num} год.` };
  }

  const hoursMatch = /(\d+(?:[.,]\d+)?)\s*(?:акад\.?\s*)?(?:год|годин|h\b)/i.exec(cleanVol);
  const ectsMatch = /(\d+(?:[.,]\d+)?)\s*(?:кред|ects|єктс)/i.exec(cleanVol);
  const hours = hoursMatch ? Number(hoursMatch[1].replace(',', '.')) : null;
  const ects = ectsMatch ? Number(ectsMatch[1].replace(',', '.')) : null;

  return {
    documentType,
    hours: hours !== null && Number.isFinite(hours) ? hours : null,
    ects: ects !== null && Number.isFinite(ects) ? ects : null,
    volumeDisplay: cleanVol,
  };
}

function extractYearFromStrings(candidates: string[]): string {
  const found = new Set<string>();
  for (const text of candidates) {
    if (!text) continue;
    const matches = text.match(/\b20\d{2}\b/g);
    if (matches) {
      for (const y of matches) found.add(y);
    }
  }
  if (found.size === 0) return '';
  return [...found].sort().join(' - ');
}

function classifyHeader(rawHeader: string): ColumnRole {
  const h = cleanText(rawHeader).toLocaleLowerCase('uk-UA');
  if (!h || h.startsWith('__empty')) return 'ignore';

  if (h === '№' || h.includes('№ з/п') || h === 'з/п') return 'index';
  if (h.includes('приміт')) return 'notes';
  if (h.includes('цільов') || h.includes('аудитор')) return 'targetAudience';
  if (h.includes('форма реаліз') || h.includes('форма навчан')) return 'deliveryForm';
  if (h.includes('дата видачі') || h === 'дата') return 'issueDate';

  if (
    h.includes('яка підписала') ||
    h.includes('що підписала') ||
    h.includes('посадова особа') ||
    h.includes('посада') ||
    h.includes('підпис') ||
    h.includes('проректор')
  ) {
    return 'signedBy';
  }

  if (
    h.includes('прізвище') ||
    h.includes('піб') ||
    h.includes('слухач') ||
    h.includes('здобувач')
  ) {
    return 'fullName';
  }

  if (
    h.includes('реєстраційний номер') ||
    h.includes('серія та реєстр') ||
    h.includes('серія') ||
    h.includes('номер документа') ||
    h.includes('номер сертифіката') ||
    h.includes('номер свідоцтва')
  ) {
    return 'registrationNumber';
  }

  if (
    h.includes('найменування структурного') ||
    h.includes('структурного підрозділу') ||
    h.includes('структурний підрозділ') ||
    h.includes('підрозділ') ||
    h.includes('факультет')
  ) {
    return 'department';
  }

  if (h.includes('строки') || h.includes('терміни') || h.includes('період')) {
    return 'period';
  }

  if (
    h.includes('назва теми') ||
    h.includes('підсумков') ||
    h.includes('випускної роботи') ||
    h.includes('тема')
  ) {
    return 'topic';
  }

  if (
    h.includes('назва програми') ||
    h.includes('назва освітньої програми') ||
    h.includes('назва відповідної робочої') ||
    h.includes('назва робочої програми') ||
    h.includes('назва кафедри') ||
    h.includes('програма')
  ) {
    return 'programTitle';
  }

  if (
    h.includes('програмних результатів') ||
    h.includes('обсяг') ||
    h.includes('кредит') ||
    h.includes('годин') ||
    h.includes('год.')
  ) {
    return 'volume';
  }

  return 'notes';
}

function isHeaderRowValues(values: string[]): boolean {
  const nonEmpty = values.filter(Boolean);
  if (nonEmpty.length < 3) return false;
  const joined = nonEmpty.join(' ').toLocaleLowerCase('uk-UA');
  if (joined.includes('таблиця обліку') && !joined.includes('прізвище')) {
    return false;
  }
  return (
    joined.includes('прізвище') ||
    joined.includes('піб') ||
    joined.includes('слухач') ||
    joined.includes('реєстраційний номер') ||
    joined.includes('назва програми') ||
    joined.includes('назва освітньої програми') ||
    joined.includes('структурного підрозділу')
  );
}

/**
 * Клієнтський fallback-парсер Excel (.xlsx / .xls) через динамічно імпортований SheetJS (xlsx).
 * Викликається автоматично, якщо PHP-хостинг не має ZipArchive або завантажено старий .xls.
 */
export async function parseExcelFileInBrowser(
  file: File,
  options: ClientParseOptions = {}
): Promise<ExcelPreviewResponse> {
  const XLSX = await import('xlsx');
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, {
    type: 'array',
    cellDates: false,
    cellNF: true,
  });

  const fillVerticalMerges = (sheet: WorkSheet): void => {
    const merges = sheet['!merges'];
    if (!Array.isArray(merges) || merges.length === 0) return;

    for (const merge of merges) {
      if (merge.s.c === merge.e.c && merge.e.r > merge.s.r) {
        const topAddr = XLSX.utils.encode_cell({ r: merge.s.r, c: merge.s.c });
        const topCell = sheet[topAddr] as CellObject | undefined;
        if (!topCell || topCell.v === undefined || topCell.v === null) continue;

        for (let r = merge.s.r + 1; r <= merge.e.r; r++) {
          const targetAddr = XLSX.utils.encode_cell({ r, c: merge.s.c });
          const targetCell = sheet[targetAddr] as CellObject | undefined;
          if (!targetCell || targetCell.v === undefined || targetCell.v === '') {
            sheet[targetAddr] = { ...topCell };
          }
        }
      }
    }
  };

  const extractRegistrationCell = (
    cell: CellObject | undefined
  ): { value: string; rawValue: string; wasDateAutoFixed: boolean } => {
    if (!cell || cell.v === undefined || cell.v === null) {
      return { value: '', rawValue: '', wasDateAutoFixed: false };
    }
    const rawText = cleanText(cell.w ?? cell.v);

    if (cell.t === 'n' && typeof cell.v === 'number') {
      const numFmt = typeof cell.z === 'string' ? cell.z : '';
      const looksLikeExcelDate =
        (numFmt && XLSX.SSF.is_date(numFmt)) ||
        (cell.v >= 36526 && cell.v <= 73050 && /[-/.]/.test(rawText));

      if (looksLikeExcelDate) {
        const parsed = XLSX.SSF.parse_date_code(cell.v);
        if (parsed && parsed.y >= 2000 && parsed.y <= 2100 && parsed.m >= 1 && parsed.m <= 12) {
          if (parsed.d === 1) {
            const fixed = `${String(parsed.m).padStart(2, '0')}-${parsed.y}`;
            return { value: fixed, rawValue: rawText || fixed, wasDateAutoFixed: true };
          }
          const fullDate = `${String(parsed.d).padStart(2, '0')}.${String(parsed.m).padStart(2, '0')}.${parsed.y}`;
          return { value: fullDate, rawValue: rawText || fullDate, wasDateAutoFixed: false };
        }
      }
    }

    const isoMatch = /^(\d{4})-(\d{2})-01(?:T.*)?$/.exec(rawText);
    if (isoMatch) {
      const fixed = `${isoMatch[2]}-${isoMatch[1]}`;
      return { value: fixed, rawValue: rawText, wasDateAutoFixed: true };
    }

    return { value: rawText, rawValue: rawText, wasDateAutoFixed: false };
  };

  const extractDateOrPeriodCell = (cell: CellObject | undefined): string => {
    if (!cell || cell.v === undefined || cell.v === null) return '';
    if (cell.t === 'n' && typeof cell.v === 'number') {
      const numFmt = typeof cell.z === 'string' ? cell.z : '';
      if (numFmt && XLSX.SSF.is_date(numFmt) && cell.v >= 30000 && cell.v <= 80000) {
        const parsed = XLSX.SSF.parse_date_code(cell.v);
        if (parsed && parsed.y >= 1990 && parsed.y <= 2100) {
          return `${String(parsed.d).padStart(2, '0')}.${String(parsed.m).padStart(2, '0')}.${parsed.y}`;
        }
      }
    }
    return extractCellString(cell);
  };

  const rows: ParsedPreviewRow[] = [];
  const warnings: ParserWarning[] = [];
  const departmentsSet = new Set<string>();
  const yearsSet = new Set<string>();
  let sheetsProcessed = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet || !sheet['!ref']) continue;

    fillVerticalMerges(sheet);
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const maxCol = range.e.c;

    let headerRowIdx = -1;
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 14); r++) {
      const rowValues: string[] = [];
      for (let c = range.s.c; c <= maxCol; c++) {
        rowValues.push(extractCellString(sheet[XLSX.utils.encode_cell({ r, c })] as CellObject | undefined));
      }
      if (isHeaderRowValues(rowValues)) {
        headerRowIdx = r;
        break;
      }
    }

    if (headerRowIdx === -1) {
      for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 14); r++) {
        const rowValues: string[] = [];
        for (let c = range.s.c; c <= maxCol; c++) {
          rowValues.push(extractCellString(sheet[XLSX.utils.encode_cell({ r, c })] as CellObject | undefined));
        }
        const nonEmpty = rowValues.filter(Boolean);
        const joined = nonEmpty.join(' ').toLocaleLowerCase('uk-UA');
        if (nonEmpty.length >= 3 && !joined.includes('таблиця обліку')) {
          headerRowIdx = r;
          break;
        }
      }
    }

    if (headerRowIdx === -1) continue;
    sheetsProcessed++;

    const columnRoles: ColumnRole[] = [];
    const rawHeaders: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      const text = extractCellString(sheet[XLSX.utils.encode_cell({ r: headerRowIdx, c })] as CellObject | undefined);
      rawHeaders[c] = text;
      columnRoles[c] = classifyHeader(text);
    }

    for (let r = headerRowIdx + 1; r <= range.e.r; r++) {
      let fullNameRaw = '';
      let regNumber = '';
      let rawRegNumber = '';
      let wasDateAutoFixed = false;
      let programTitle = '';
      let department = '';
      let period = '';
      let issueDate = '';
      let volumeRaw = '';
      let targetAudience = '';
      let deliveryForm = '';
      let signedBy = '';
      let topic = '';
      const notesParts: string[] = [];
      let nonEmptyCount = 0;
      const allCellStrings: string[] = [];

      for (let c = 0; c <= maxCol; c++) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })] as CellObject | undefined;
        const role = columnRoles[c] ?? 'ignore';

        if (role === 'registrationNumber') {
          const reg = extractRegistrationCell(cell);
          if (reg.value) {
            nonEmptyCount++;
            allCellStrings.push(reg.value);
            if (!regNumber) {
              regNumber = reg.value;
              rawRegNumber = reg.rawValue;
              wasDateAutoFixed = reg.wasDateAutoFixed;
            }
          }
          continue;
        }

        if (role === 'issueDate') {
          const dVal = extractDateOrPeriodCell(cell);
          if (dVal) {
            nonEmptyCount++;
            allCellStrings.push(dVal);
            if (!issueDate) issueDate = dVal;
          }
          continue;
        }

        const val = extractCellString(cell);
        if (!val) continue;
        nonEmptyCount++;
        allCellStrings.push(val);

        switch (role) {
          case 'fullName':
            if (!fullNameRaw) fullNameRaw = val;
            break;
          case 'programTitle':
            if (!programTitle) programTitle = val;
            break;
          case 'department':
            if (!department) department = val;
            break;
          case 'period':
            if (!period) period = val;
            break;
          case 'volume':
            if (!volumeRaw) volumeRaw = val;
            break;
          case 'targetAudience':
            if (!targetAudience) targetAudience = val;
            break;
          case 'deliveryForm':
            if (!deliveryForm) deliveryForm = val;
            break;
          case 'signedBy':
            if (!signedBy) signedBy = val;
            break;
          case 'topic':
            if (!topic) topic = val;
            break;
          case 'notes': {
            const label = rawHeaders[c];
            notesParts.push(label && !label.startsWith('__EMPTY') ? `${label}: ${val}` : val);
            break;
          }
          case 'index':
          case 'ignore':
            break;
        }
      }

      if (nonEmptyCount === 0) continue;

      const joinedRow = allCellStrings.join(' ').toLocaleLowerCase('uk-UA');
      if (nonEmptyCount === 1 && /^\d+\.?$/.test(allCellStrings[0])) continue;
      if (
        (joinedRow.includes('таблиця обліку') &&
          (joinedRow.includes('сертифікат') ||
            joinedRow.includes('свідоцтв') ||
            joinedRow.includes('документ'))) ||
        (joinedRow.includes('прізвище') && joinedRow.includes('структурного підрозділу'))
      ) {
        continue;
      }

      const { value: fullName, wasUpperNormalized } = normalizeFullName(fullNameRaw);
      if (!fullName) continue;

      if (!department && options.fallbackDepartment) {
        department = cleanText(options.fallbackDepartment);
      }
      if (!programTitle && options.fallbackProgram) {
        programTitle = cleanText(options.fallbackProgram);
      }
      if (topic && topic !== '-' && topic !== '—') {
        notesParts.unshift(`Тема роботи: ${topic}`);
      }
      const notes = notesParts.join(' | ');

      if (!issueDate && regNumber) {
        const regWithDateMatch = /^(?:№\s*)?(.+?)\s+від\s+(\d{2}\.\d{2}\.\d{4})$/i.exec(regNumber);
        if (regWithDateMatch) {
          rawRegNumber = rawRegNumber || regNumber;
          regNumber = cleanText(regWithDateMatch[1]);
          issueDate = regWithDateMatch[2];
        }
      }

      if (!issueDate && period && /^\d{2}\.\d{2}\.\d{4}$/.test(period)) {
        issueDate = period;
      }

      const year =
        extractYearFromStrings([issueDate, period, options.fallbackYear ?? '', file.name]) ||
        'Не вказано';

      const parsedVolume = parseVolumeAndDocType(volumeRaw, regNumber, programTitle, notes);
      const rowWarnings: string[] = [];

      if (wasDateAutoFixed) {
        const msg = `Виправлено автоформат дати Excel у реєстраційному номері («${rawRegNumber}» → «${regNumber}»)`;
        rowWarnings.push(msg);
        warnings.push({
          rowNumber: r + 1,
          sheetName,
          level: 'info',
          code: 'EXCEL_DATE_REG_FIXED',
          message: `Рядок ${r + 1}: ${msg}`,
        });
      }

      if (wasUpperNormalized) {
        const msg = `Нормалізовано регістр ПІБ («${fullNameRaw}» → «${fullName}»)`;
        rowWarnings.push(msg);
        warnings.push({
          rowNumber: r + 1,
          sheetName,
          level: 'info',
          code: 'NAME_CASE_NORMALIZED',
          message: `Рядок ${r + 1}: ${msg}`,
        });
      }

      if (!regNumber) {
        const msg = 'Відсутній реєстраційний номер документа';
        rowWarnings.push(msg);
        warnings.push({
          rowNumber: r + 1,
          sheetName,
          level: 'warning',
          code: 'MISSING_REG_NUMBER',
          message: `Рядок ${r + 1} (${fullName}): ${msg}`,
        });
      }

      if (department) departmentsSet.add(department);
      if (year && year !== 'Не вказано') yearsSet.add(year);

      rows.push({
        tempKey: makeTempKey(),
        rowNumber: r + 1,
        sheetName,
        documentType: parsedVolume.documentType,
        registrationNumber: regNumber,
        rawRegistrationNumber: rawRegNumber || regNumber,
        fullName,
        programTitle,
        department,
        facultyGroup: department,
        targetAudience,
        hours: parsedVolume.hours,
        ects: parsedVolume.ects,
        volumeDisplay: parsedVolume.volumeDisplay,
        deliveryForm,
        issueDate,
        period,
        year,
        signedBy,
        notes,
        isDuplicate: false,
        duplicateOfId: null,
        warnings: rowWarnings,
      });
    }
  }

  const detectedDepartment =
    departmentsSet.size === 1
      ? [...departmentsSet][0]
      : cleanText(options.fallbackDepartment) || [...departmentsSet][0] || '';
  const detectedYear =
    yearsSet.size === 1
      ? [...yearsSet][0]
      : cleanText(options.fallbackYear) ||
        extractYearFromStrings([file.name]) ||
        'Не вказано';

  return {
    originalFilename: file.name,
    fileSizeBytes: file.size,
    sheetsProcessed,
    detectedDepartment,
    detectedYear,
    totalRows: rows.length,
    duplicatesCount: 0,
    warnings,
    rows,
  };
}
