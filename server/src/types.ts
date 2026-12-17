export type AdminRole = 'superadmin' | 'moderator';

export type PublishStatus = 'published' | 'draft' | 'archived';

export type SourceType = 'structured' | 'excel' | 'manual';

export type DocumentType = 'certificate' | 'internship' | 'acknowledgement' | 'other';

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

export interface AdminRow {
  id: number;
  username: string;
  full_name: string;
  role: AdminRole;
  password_hash: string;
  is_active: number;
  last_login_at: string | null;
  created_at: string;
}

export interface AdminUserDto {
  id: number;
  username: string;
  fullName: string;
  role: AdminRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AuthenticatedAdmin {
  id: number;
  username: string;
  fullName: string;
  role: AdminRole;
}

export interface ImportBatchRow {
  id: number;
  original_filename: string;
  stored_filename: string;
  department: string;
  year: string;
  records_count: number;
  status: PublishStatus;
  uploaded_by: number | null;
  notes: string;
  source_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface CertificateRow {
  id: string;
  batch_id: number | null;
  source_type: SourceType;
  document_type: DocumentType;
  registration_number: string;
  raw_registration_number: string;
  full_name: string;
  program_title: string;
  department: string;
  faculty_group: string;
  target_audience: string;
  hours: number | null;
  ects: number | null;
  volume_display: string;
  delivery_form: string;
  issue_date: string;
  period: string;
  year: string;
  signed_by: string;
  notes: string;
  status: PublishStatus;
  search_text: string;
  dup_key?: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface PublicCertificateDto {
  id: string;
  documentType: DocumentType;
  registrationNumber: string;
  rawRegistrationNumber: string;
  issueDate: string;
  period: string;
  year: string;
  fullName: string;
  programTitle: string;
  department: string;
  facultyGroup: string;
  targetAudience?: string;
  hours: number | null;
  ects: number | null;
  volumeDisplay: string;
  deliveryForm?: string;
  signedBy: string;
  notes?: string;
}

export interface AdminCertificateDto extends PublicCertificateDto {
  batchId: number | null;
  sourceType: SourceType;
  status: PublishStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  isDuplicate?: boolean;
}

export interface AuditLogRow {
  id: number;
  admin_id: number | null;
  admin_username: string;
  action: AuditAction;
  entity_type: string;
  entity_id: string | null;
  details_json: string | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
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

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      admin?: AuthenticatedAdmin;
    }
  }
}
