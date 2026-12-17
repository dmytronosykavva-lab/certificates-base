import XLSX from 'xlsx';
import type { CertificateRow } from '../types.js';

const STATUS_LABELS: Record<string, string> = {
  published: 'Опубліковано',
  draft: 'Чернетка',
  archived: 'Архів',
};

const DOC_TYPE_LABELS: Record<string, string> = {
  certificate: 'Сертифікат / Свідоцтво',
  internship: 'Стажування',
  acknowledgement: 'Подяка',
  other: 'Інший документ',
};

export function buildCertificatesWorkbookBuffer(records: CertificateRow[]): Buffer {
  const rows = records.map((rec, index) => ({
    '№ з/п': index + 1,
    'ID верифікації': rec.id,
    'Тип документа': DOC_TYPE_LABELS[rec.document_type] ?? rec.document_type,
    'Реєстраційний номер': rec.registration_number,
    'ПІБ слухача': rec.full_name,
    'Назва освітньої програми': rec.program_title,
    'Структурний підрозділ': rec.department,
    'Група / Факультет': rec.faculty_group,
    'Цільова аудиторія': rec.target_audience,
    'Обсяг (відображення)': rec.volume_display,
    'Години': rec.hours ?? '',
    'Кредити ЄКТС': rec.ects ?? '',
    'Форма реалізації': rec.delivery_form,
    'Дата видачі': rec.issue_date,
    'Період навчання': rec.period,
    'Рік': rec.year,
    'Підписант / Видавець': rec.signed_by,
    'Примітки': rec.notes,
    'Статус': STATUS_LABELS[rec.status] ?? rec.status,
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 7 },
    { wch: 24 },
    { wch: 24 },
    { wch: 22 },
    { wch: 34 },
    { wch: 48 },
    { wch: 42 },
    { wch: 28 },
    { wch: 24 },
    { wch: 26 },
    { wch: 10 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 26 },
    { wch: 12 },
    { wch: 34 },
    { wch: 36 },
    { wch: 14 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Реєстр');

  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
