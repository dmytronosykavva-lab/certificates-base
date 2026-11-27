import * as XLSX from 'xlsx';
import { QUALIFICATION_REGISTRY } from '../data/qualificationRegistry';
import type { CertificateRecord, FileEntry, RegistryFilterMode } from '../types';

export interface SearchResult {
  file: FileEntry;
  matchedName: string;
  matchedRowData?: Record<string, unknown>;
  qualificationRecord?: CertificateRecord;
}

interface CachedRow {
  raw: Record<string, unknown>;
  values: string[];
  searchStr: string;
}

interface IndexedQualification {
  record: CertificateRecord;
  virtualFile: FileEntry;
  searchStr: string;
}

const buildQualificationIndex = (): IndexedQualification[] =>
  QUALIFICATION_REGISTRY.map((record) => {
    const virtualFile: FileEntry = {
      id: `qualification-${record.facultyGroup}`,
      fileName:
        record.facultyGroup === 'Факультет РБЕКС'
          ? 'Реєстр_виданих_документів_РБЕКС.xlsx'
          : 'Реєстр_виданих_документів ННІ філософії, культурології, політології.xlsx',
      title: record.programTitle,
      year: record.year,
      date: record.period,
      filePath: '',
    };

    const searchStr = [
      record.fullName,
      record.registrationNumber,
      record.rawRegistrationNumber,
      record.programTitle,
      record.department,
      record.facultyGroup,
      record.targetAudience ?? '',
      record.volumeDisplay,
      record.deliveryForm ?? '',
      record.issueDate,
      record.period,
      record.signedBy,
      record.notes ?? '',
      record.documentType === 'internship'
        ? 'міжнародне стажування'
        : record.documentType === 'acknowledgement'
          ? 'подяка відзнака'
          : 'сертифікат підвищення кваліфікації',
    ]
      .join(' ')
      .toLowerCase();

    return { record, virtualFile, searchStr };
  });

const QUALIFICATION_INDEX: IndexedQualification[] = buildQualificationIndex();
const QUALIFICATION_BY_ID = new Map<string, CertificateRecord>(
  QUALIFICATION_REGISTRY.map((record) => [record.id, record])
);

/**
 * Заповнює вертикально об'єднані комірки (merges в межах однієї колонки),
 * щоб кожен рядок слухача отримував спільні значення (назву програми,
 * підрозділ, обсяг ЄКТС, період, підписанта).
 */
function fillVerticalMerges(sheet: XLSX.WorkSheet): void {
  const merges = sheet['!merges'];
  if (!Array.isArray(merges) || merges.length === 0) return;

  for (const merge of merges) {
    if (merge.s.c === merge.e.c && merge.e.r > merge.s.r) {
      const topCellAddr = XLSX.utils.encode_cell({ r: merge.s.r, c: merge.s.c });
      const topCell = sheet[topCellAddr];
      if (!topCell || topCell.v === undefined || topCell.v === null) continue;

      for (let r = merge.s.r + 1; r <= merge.e.r; r++) {
        const targetAddr = XLSX.utils.encode_cell({ r, c: merge.s.c });
        if (!sheet[targetAddr] || sheet[targetAddr].v === undefined || sheet[targetAddr].v === '') {
          sheet[targetAddr] = { ...topCell };
        }
      }
    }
  }
}

class DataEngine {
  private files: FileEntry[] = [];
  private fileCache: Map<string, CachedRow[]> = new Map();
  public isLoading = false;
  public isLoaded = false;
  private progressCallback?: (progress: number, total: number) => void;

  setFiles(files: FileEntry[]) {
    this.files = files;
  }

  onProgress(cb: (progress: number, total: number) => void) {
    this.progressCallback = cb;
  }

  getQualificationById(id: string): CertificateRecord | undefined {
    return QUALIFICATION_BY_ID.get(id);
  }

  getQualificationCount(): number {
    return QUALIFICATION_REGISTRY.length;
  }

  async loadAllFiles() {
    if (this.isLoading || this.isLoaded || this.files.length === 0) return;
    this.isLoading = true;
    let completed = 0;

    const chunkSize = 5;
    for (let i = 0; i < this.files.length; i += chunkSize) {
      const chunk = this.files.slice(i, i + chunkSize);
      await Promise.all(
        chunk.map(async (file) => {
          try {
            if (!this.fileCache.has(file.id)) {
              const res = await fetch(encodeURI(file.filePath));
              if (res.ok) {
                const buf = await res.arrayBuffer();
                const wb = XLSX.read(buf, { type: 'array' });
                const cachedRows: CachedRow[] = [];

                for (const sheetName of wb.SheetNames) {
                  const sheet = wb.Sheets[sheetName];
                  if (!sheet) continue;

                  fillVerticalMerges(sheet);

                  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
                    header: 1,
                    defval: '',
                  });
                  if (rawRows.length === 0) continue;

                  let headerIndex = -1;
                  for (let r = 0; r < Math.min(rawRows.length, 15); r++) {
                    const row = rawRows[r];
                    if (!Array.isArray(row)) continue;
                    const nonEmptyCells = row.filter(
                      (cell) => cell !== null && cell !== undefined && String(cell).trim() !== ''
                    );
                    if (nonEmptyCells.length < 3) continue;

                    const str = nonEmptyCells.join(' ').toLowerCase();
                    if (
                      str.includes('прізвище') ||
                      str.includes('піб') ||
                      str.includes('найменування структурного') ||
                      str.includes('структурний підрозділ') ||
                      str.includes('назва програми') ||
                      str.includes('назва освітньої програми') ||
                      str.includes('№ з/п') ||
                      str.includes('реєстраційний номер')
                    ) {
                      headerIndex = r;
                      break;
                    }
                  }

                  if (headerIndex === -1) {
                    for (let r = 0; r < Math.min(rawRows.length, 15); r++) {
                      const row = rawRows[r];
                      if (
                        Array.isArray(row) &&
                        row.filter((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '').length >= 3
                      ) {
                        headerIndex = r;
                        break;
                      }
                    }
                  }
                  if (headerIndex === -1) continue;

                  const headerRow = rawRows[headerIndex];
                  if (!Array.isArray(headerRow)) continue;

                  const headers = headerRow.map((h, idx) => {
                    const s = h !== null && h !== undefined ? String(h).trim() : '';
                    return s || `__EMPTY_${idx}`;
                  });

                  const nameColIdx = headers.findIndex((h) => {
                    const lh = h.toLowerCase();
                    return (
                      !lh.includes('посада') &&
                      !lh.includes('підпис') &&
                      !lh.includes('проректор') &&
                      (lh.includes('прізвище') || lh.includes('піб') || lh.includes('слухач') || lh.includes('здобувач'))
                    );
                  });

                  for (let r = headerIndex + 1; r < rawRows.length; r++) {
                    const rowArr = rawRows[r];
                    if (!Array.isArray(rowArr)) continue;

                    if (nameColIdx !== -1) {
                      const personName =
                        rowArr[nameColIdx] !== null && rowArr[nameColIdx] !== undefined
                          ? String(rowArr[nameColIdx]).trim()
                          : '';
                      if (!personName) continue;
                    }

                    const rowObj: Record<string, unknown> = {};
                    const values: string[] = [];

                    for (let c = 0; c < headers.length; c++) {
                      const rawCell = rowArr[c];
                      const val =
                        rawCell !== null && rawCell !== undefined
                          ? String(rawCell).replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim()
                          : '';
                      if (val) {
                        rowObj[headers[c]] = val;
                        values.push(val);
                      }
                    }

                    if (values.length === 0) continue;
                    if (values.length === 1 && /^\d+\.?$/.test(values[0])) continue;

                    const searchStr = values.join(' ').toLowerCase();
                    if (
                      searchStr.includes('таблиця обліку') &&
                      (searchStr.includes('сертифікат') ||
                        searchStr.includes('документ') ||
                        searchStr.includes('свідоцтв'))
                    ) {
                      continue;
                    }
                    if (searchStr.includes('прізвище, ім') && searchStr.includes('структурного')) {
                      continue;
                    }

                    cachedRows.push({
                      raw: rowObj,
                      values,
                      searchStr,
                    });
                  }
                }

                this.fileCache.set(file.id, cachedRows);
              }
            }
          } catch {
            console.error('Failed to parse', file.fileName);
          }
          completed++;
          if (this.progressCallback) {
            this.progressCallback(completed, this.files.length);
          }
        })
      );
    }

    this.isLoading = false;
    this.isLoaded = true;
  }

  search(
    query: string,
    selectedYear: string,
    selectedDate: string,
    selectedDepartment = '',
    registryFilter: RegistryFilterMode = 'all'
  ): SearchResult[] {
    const q = query.toLowerCase().trim();
    const deptFilterLower = selectedDepartment.toLowerCase().trim();
    const shouldBrowseQualification =
      registryFilter === 'qualification' || Boolean(deptFilterLower);

    if (!q && !shouldBrowseQualification) {
      return [];
    }

    const results: SearchResult[] = [];

    // 1. Пошук та фільтрація по типізованій кваліфікаційній базі (163 записи: ННІ філософії + РБЕКС)
    for (const item of QUALIFICATION_INDEX) {
      const rec = item.record;
      if (selectedYear && rec.year !== selectedYear) continue;
      if (selectedDate && rec.period !== selectedDate && rec.issueDate !== selectedDate) continue;
      if (
        deptFilterLower &&
        rec.facultyGroup.toLowerCase() !== deptFilterLower &&
        !rec.department.toLowerCase().includes(deptFilterLower)
      ) {
        continue;
      }
      if (q && !item.searchStr.includes(q)) continue;

      results.push({
        file: item.virtualFile,
        matchedName: rec.fullName,
        qualificationRecord: rec,
      });
    }

    // Якщо увімкнено режим «Тільки кваліфікаційний реєстр» або немає текстового запиту — повертаємо результати кваліфікаційної бази
    if (registryFilter === 'qualification' || !q) {
      return results;
    }

    // 2. Пошук по загальних Excel-таблицях із public/programs/
    for (const file of this.files) {
      if (selectedYear && file.year !== selectedYear) continue;
      if (selectedDate && file.date !== selectedDate) continue;

      const data = this.fileCache.get(file.id);
      if (data) {
        for (const cachedRow of data) {
          if (deptFilterLower && !cachedRow.searchStr.includes(deptFilterLower)) continue;
          if (cachedRow.searchStr.includes(q)) {
            const matchedCell =
              cachedRow.values.find((cell) => cell.toLowerCase().includes(q)) || q;
            results.push({
              file,
              matchedName: matchedCell,
              matchedRowData: cachedRow.raw,
            });
          }
        }
      }
    }

    return results;
  }
}

export const dataEngine = new DataEngine();
