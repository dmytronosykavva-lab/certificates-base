import type { CertificateRecord, DocumentType } from '../types';

export type AdminRole = 'superadmin' | 'moderator';

export type PublishStatus = 'published' | 'draft' | 'archived';

export type SourceType = 'structured' | 'excel' | 'manual';

export type AdminSection =
  | 'dashboard'
  | 'records'
  | 'files'
  | 'audit'
  | 'users'
  | 'settings';

export type AuditAction =
  | 'login_success'
  | 'login_failed'
  | 'logout'
  | 'password_change'
  | 'file_import'
  | 'file_update'
  | 'file_delete'
  | 'record_create'
  | 'record_update'
  | 'record_delete'
  | 'record_restore'
  | 'bulk_action'
  | 'backup_download'
  | 'admin_manage';

export interface AuthenticatedAdmin {
  id: number;
  username: string;
  fullName: string;
  role: AdminRole;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminCertificateItem extends CertificateRecord {
  batchId: number | null;
  sourceType: SourceType;
  status: PublishStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  isDuplicate?: boolean;
}

export interface ImportBatchItem {
  id: number;
  original_filename: string;
  stored_filename: string;
  department: string;
  year: string;
  records_count: number;
  active_records_count?: number;
  status: PublishStatus;
  uploaded_by: number | null;
  uploaded_by_username?: string | null;
  notes: string;
  source_key?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminStatsResponse {
  counts: {
    totalActive: number;
    published: number;
    draft: number;
    archived: number;
    trash: number;
    totalBatches: number;
    publishedBatches: number;
    draftBatches: number;
    archivedBatches: number;
    potentialDuplicates: number;
  };
  byYear: Array<{ year: string; count: number }>;
  byDepartment: Array<{ department: string; count: number }>;
  recentImports: ImportBatchItem[];
}

export interface ParserWarning {
  rowNumber: number;
  sheetName: string;
  level: 'info' | 'warning';
  code: string;
  message: string;
}

export interface ParsedPreviewRow {
  tempKey: string;
  rowNumber: number;
  sheetName: string;
  documentType: DocumentType;
  registrationNumber: string;
  rawRegistrationNumber: string;
  fullName: string;
  programTitle: string;
  department: string;
  facultyGroup: string;
  targetAudience: string;
  hours: number | null;
  ects: number | null;
  volumeDisplay: string;
  deliveryForm: string;
  issueDate: string;
  period: string;
  year: string;
  signedBy: string;
  notes: string;
  isDuplicate: boolean;
  duplicateOfId: string | null;
  warnings: string[];
}

export interface ExcelPreviewResponse {
  originalFilename: string;
  fileSizeBytes: number;
  sheetsProcessed: number;
  detectedDepartment: string;
  detectedYear: string;
  totalRows: number;
  duplicatesCount: number;
  warnings: ParserWarning[];
  rows: ParsedPreviewRow[];
}

export interface AuditLogItem {
  id: number;
  adminId: number | null;
  adminUsername: string;
  action: AuditAction;
  entityType: string;
  entityId: string | null;
  details: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AdminUserItem {
  id: number;
  username: string;
  fullName: string;
  role: AdminRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface HealthResponse {
  status: string;
  database: string;
  driver: string;
  publishedCertificates: number;
  publishedBatches: number;
  timestamp: string;
}

export interface RecordPayload {
  documentType: DocumentType;
  registrationNumber: string;
  rawRegistrationNumber?: string;
  fullName: string;
  programTitle: string;
  department: string;
  facultyGroup?: string;
  targetAudience?: string;
  hours: number | null;
  ects: number | null;
  volumeDisplay: string;
  deliveryForm?: string;
  issueDate: string;
  period: string;
  year: string;
  signedBy: string;
  notes?: string;
  status: PublishStatus;
}

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  login_success: 'Успішний вхід',
  login_failed: 'Невдала спроба входу',
  logout: 'Вихід із системи',
  password_change: 'Зміна пароля',
  file_import: 'Імпорт Excel-реєстру',
  file_update: 'Оновлення пакета файлу',
  file_delete: 'Видалення / відкат файлу',
  record_create: 'Створення запису',
  record_update: 'Редагування запису',
  record_delete: 'Видалення запису',
  record_restore: 'Відновлення запису',
  bulk_action: 'Масова операція',
  backup_download: 'Завантаження бекапу БД',
  admin_manage: 'Керування адміністраторами',
};

export const STATUS_LABELS: Record<PublishStatus, string> = {
  published: 'Опубліковано',
  draft: 'Чернетка',
  archived: 'Архів',
};

export const DOC_TYPE_LABELS: Record<DocumentType, string> = {
  certificate: 'Сертифікат / Свідоцтво ПК',
  internship: 'Стажування',
  acknowledgement: 'Подяка',
  other: 'Інший документ',
};
