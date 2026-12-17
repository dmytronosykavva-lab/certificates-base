import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import XLSX from 'xlsx';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const programsDir = path.join(__dirname, '../public/programs');
const outputDbPath = path.join(__dirname, '../public/files-index.json');

function extractMetadataFromWorkbook(filePath) {
  try {
    const wb = XLSX.readFile(filePath);
    for (const sheetName of wb.SheetNames) {
      const sheet = wb.Sheets[sheetName];
      if (!sheet) continue;
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
      if (!Array.isArray(rows) || rows.length < 2) continue;

      // Find header row
      let headerIdx = -1;
      for (let r = 0; r < Math.min(rows.length, 10); r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;
        const nonEmpty = row.filter((c) => c !== null && c !== undefined && String(c).trim() !== '');
        if (nonEmpty.length >= 3) {
          const joined = nonEmpty.join(' ').toLowerCase();
          if (
            joined.includes('прізвище') ||
            joined.includes('піб') ||
            joined.includes('строки') ||
            joined.includes('терміни') ||
            joined.includes('період') ||
            joined.includes('назва програми')
          ) {
            headerIdx = r;
            break;
          }
        }
      }
      if (headerIdx === -1) continue;

      const headers = rows[headerIdx].map((h) => (h !== null && h !== undefined ? String(h).toLowerCase().trim() : ''));
      const dataRows = rows.slice(headerIdx + 1).filter((r) => Array.isArray(r) && r.some((c) => c !== null && c !== undefined && String(c).trim() !== ''));
      if (dataRows.length === 0) continue;

      const periods = new Set();
      const programs = new Set();
      const departments = new Set();

      for (const dataRow of dataRows) {
        for (let c = 0; c < headers.length; c++) {
          const h = headers[c];
          const val = dataRow[c] !== null && dataRow[c] !== undefined ? String(dataRow[c]).replace(/\s+/g, ' ').trim() : '';
          if (!val) continue;

          if (h.includes('строки навчання') || h.includes('терміни') || h.includes('період')) {
            periods.add(val);
          }
          if (h.includes('назва програми') || h.includes('назва освітньої програми')) {
            programs.add(val);
          }
          if (h.includes('структурний підрозділ') || h.includes('найменування структурного')) {
            departments.add(val);
          }
        }
      }

      const periodList = [...periods];
      const programList = [...programs];
      const departmentList = [...departments];

      const combinedText = `${periodList.join(' ')} ${JSON.stringify(rows.slice(0, 6))}`;
      const yearMatches = combinedText.match(/\b20\d{2}\b/g) || [];
      const uniqueYears = [...new Set(yearMatches)];
      const yearLabel = uniqueYears.length > 0 ? uniqueYears.join(' - ') : '';

      const extractedPeriod =
        periodList.length === 1
          ? periodList[0]
          : periodList.length > 1
            ? yearLabel
              ? `Різні дати (${yearLabel})`
              : 'Різні дати'
            : '';
      const extractedProgram =
        programList.length === 1
          ? programList[0]
          : departmentList.length === 1
            ? departmentList[0]
            : programList[0] || '';

      return {
        year: yearLabel,
        date: extractedPeriod || '',
        program: extractedProgram || '',
      };
    }
  } catch (err) {
    console.warn(`Не вдалося зчитати метадані з книги ${path.basename(filePath)}:`, err.message);
  }
  return { year: '', date: '', program: '' };
}

function parseFilename(filename, fullPath) {
  const nameWithoutExt = filename.replace(/\.[^/.]+$/, '');

  // Extract year(s) from filename
  const years = nameWithoutExt.match(/\b20\d{2}\b/g) || [];
  const uniqueYears = [...new Set(years)];
  let year = uniqueYears.length > 0 ? uniqueYears.join(' - ') : 'Не вказано';

  // Pattern 1: dd-mm-yyyy or dd.mm.yyyy
  const dateNumPattern = /\b\d{2}[-.]\d{2}[-.]20\d{2}\b/g;
  const dates = nameWithoutExt.match(dateNumPattern) || [];

  // Pattern 2: textual dates (e.g., з 11 листопада 2024 року по 03 січня 2025 року)
  const textDatePattern = /(?:з\s+)?(\d{1,2}\s+[а-яіїєґ]+\s+20\d{2}\s+року\s*по\s*\d{1,2}\s+[а-яіїєґ]+\s+20\d{2}\s*року)/gi;
  const matchRange = textDatePattern.exec(nameWithoutExt);

  let date = 'Не вказано';
  if (matchRange) {
    date = matchRange[1].trim();
  } else if (dates.length > 0) {
    date = dates.join(' - ');
  } else {
    const roughDate = nameWithoutExt.match(/з\s+.*?(?:року|рок)/i);
    if (roughDate) {
      date = roughDate[0];
    }
  }

  let title = nameWithoutExt;

  // Якщо в назві файлу немає року/дати або це транслітерований файл reyestr-*, дістаємо метадані з самої таблиці
  if (year === 'Не вказано' || date === 'Не вказано' || /^reyestr-/i.test(filename)) {
    const wbMeta = extractMetadataFromWorkbook(fullPath);
    if (year === 'Не вказано' && wbMeta.year) {
      year = wbMeta.year;
    }
    if (date === 'Не вказано' && wbMeta.date) {
      date = wbMeta.date;
    }
    if (/^reyestr-/i.test(filename) && wbMeta.program) {
      title = `${wbMeta.program} (${nameWithoutExt})`;
    }
  }

  return {
    id: filename,
    fileName: filename,
    title,
    year,
    date,
    filePath: `/programs/${filename}`,
  };
}

function buildDatabase() {
  console.log(`Сканування директорії: ${programsDir}`);
  const allFiles = [];

  if (!fs.existsSync(programsDir)) {
    console.error(`Директорія ${programsDir} не знайдена.`);
    return;
  }

  // Файли, записи з яких вже інтегровано напряму у типізований модуль src/data/qualificationRegistry.ts
  const structuredRegistryFiles = new Set([
    'ФІМ Реєстр_виданих_документів_01_26.xlsx',
    'Реєстр_виданих_документів_РБЕКС.xlsx',
  ]);

  const files = fs.readdirSync(programsDir);
  const excelFiles = files.filter(
    (file) =>
      (file.endsWith('.xlsx') || file.endsWith('.xls')) &&
      !file.startsWith('~$') &&
      !structuredRegistryFiles.has(file)
  );

  console.log(`Знайдено Excel-файлів: ${excelFiles.length}`);

  for (const file of excelFiles) {
    try {
      const fullPath = path.join(programsDir, file);
      const fileData = parseFilename(file, fullPath);
      allFiles.push(fileData);
    } catch (error) {
      console.error(`❌ Помилка обробки файлу ${file}:`, error.message);
    }
  }

  try {
    fs.writeFileSync(outputDbPath, JSON.stringify(allFiles, null, 2));
    console.log(`✅ Успішно! Збережено ${allFiles.length} файлів у ${outputDbPath}`);
  } catch (error) {
    console.error('❌ Помилка запису files-index.json:', error.message);
  }
}

buildDatabase();
