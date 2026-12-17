export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('superadmin', 'moderator')),
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS import_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  original_filename TEXT NOT NULL,
  stored_filename TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  year TEXT NOT NULL DEFAULT '',
  records_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'draft', 'archived')),
  uploaded_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  source_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS certificates (
  id TEXT PRIMARY KEY,
  batch_id INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('structured', 'excel', 'manual')),
  document_type TEXT NOT NULL CHECK (document_type IN ('certificate', 'internship', 'acknowledgement', 'other')),
  registration_number TEXT NOT NULL DEFAULT '',
  raw_registration_number TEXT NOT NULL DEFAULT '',
  full_name TEXT NOT NULL,
  program_title TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  faculty_group TEXT NOT NULL DEFAULT '',
  target_audience TEXT NOT NULL DEFAULT '',
  hours REAL,
  ects REAL,
  volume_display TEXT NOT NULL DEFAULT '',
  delivery_form TEXT NOT NULL DEFAULT '',
  issue_date TEXT NOT NULL DEFAULT '',
  period TEXT NOT NULL DEFAULT '',
  year TEXT NOT NULL DEFAULT '',
  signed_by TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'draft', 'archived')),
  search_text TEXT NOT NULL DEFAULT '',
  dup_key TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  admin_username TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL CHECK (action IN (
    'login_success',
    'login_failed',
    'logout',
    'password_change',
    'file_import',
    'file_update',
    'file_delete',
    'record_create',
    'record_update',
    'record_delete',
    'record_restore',
    'bulk_action',
    'backup_download',
    'admin_manage'
  )),
  entity_type TEXT NOT NULL DEFAULT '',
  entity_id TEXT,
  details_json TEXT,
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_certificates_full_name ON certificates(full_name);
CREATE INDEX IF NOT EXISTS idx_certificates_reg_num ON certificates(registration_number);
CREATE INDEX IF NOT EXISTS idx_certificates_department ON certificates(department);
CREATE INDEX IF NOT EXISTS idx_certificates_year ON certificates(year);
CREATE INDEX IF NOT EXISTS idx_certificates_status ON certificates(status);
CREATE INDEX IF NOT EXISTS idx_certificates_batch_id ON certificates(batch_id);
CREATE INDEX IF NOT EXISTS idx_certificates_deleted_at ON certificates(deleted_at);
CREATE INDEX IF NOT EXISTS idx_certificates_pub_filter ON certificates(status, deleted_at, year, department);
CREATE INDEX IF NOT EXISTS idx_import_batches_status ON import_batches(status);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_admin_id ON audit_logs(admin_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
`;
