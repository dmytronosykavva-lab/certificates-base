import type { CertificateRow, PublicCertificateDto, AdminCertificateDto } from '../types.js';

export function cleanText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

const GENERIC_REG_NUMBERS = new Set(['подяка', 'б/н', '-', '—']);

export function buildDupKey(registrationNumber: string, fullName: string): string {
  const reg = cleanText(registrationNumber).toLocaleLowerCase('uk-UA');
  const name = cleanText(fullName).toLocaleLowerCase('uk-UA');
  if (!reg || !name || GENERIC_REG_NUMBERS.has(reg)) {
    return '';
  }
  return `${reg}|${name}`;
}

export function buildSearchText(input: {
  fullName?: string;
  registrationNumber?: string;
  rawRegistrationNumber?: string;
  programTitle?: string;
  department?: string;
  facultyGroup?: string;
  targetAudience?: string;
  volumeDisplay?: string;
  deliveryForm?: string;
  issueDate?: string;
  period?: string;
  year?: string;
  signedBy?: string;
  notes?: string;
  documentType?: string;
}): string {
  const docTag =
    input.documentType === 'acknowledgement'
      ? 'подяка відзнака'
      : input.documentType === 'internship'
        ? 'стажування міжнародне'
        : 'сертифікат свідоцтво підвищення кваліфікації';

  return [
    input.fullName ?? '',
    input.registrationNumber ?? '',
    input.rawRegistrationNumber ?? '',
    input.programTitle ?? '',
    input.department ?? '',
    input.facultyGroup ?? '',
    input.targetAudience ?? '',
    input.volumeDisplay ?? '',
    input.deliveryForm ?? '',
    input.issueDate ?? '',
    input.period ?? '',
    input.year ?? '',
    input.signedBy ?? '',
    input.notes ?? '',
    docTag,
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('uk-UA');
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function getParam(val: string | string[] | undefined): string {
  if (Array.isArray(val)) return val[0] ?? '';
  return val ?? '';
}

export function toPublicDto(row: CertificateRow): PublicCertificateDto {
  return {
    id: row.id,
    documentType: row.document_type,
    registrationNumber: row.registration_number,
    rawRegistrationNumber: row.raw_registration_number,
    issueDate: row.issue_date,
    period: row.period,
    year: row.year,
    fullName: row.full_name,
    programTitle: row.program_title,
    department: row.department,
    facultyGroup: row.faculty_group,
    targetAudience: row.target_audience || undefined,
    hours: row.hours ?? null,
    ects: row.ects ?? null,
    volumeDisplay: row.volume_display,
    deliveryForm: row.delivery_form || undefined,
    signedBy: row.signed_by,
    notes: row.notes || undefined,
  };
}

export function toAdminDto(row: CertificateRow, isDuplicate?: boolean): AdminCertificateDto {
  return {
    ...toPublicDto(row),
    batchId: row.batch_id ?? null,
    sourceType: row.source_type,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
    isDuplicate,
  };
}
