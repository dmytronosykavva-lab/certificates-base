-- MariaDB 10.6 / MySQL 8.0 schema for certificates-base (ХНУ імені В. Н. Каразіна)
-- Charset: utf8mb4 / Collation: utf8mb4_unicode_ci
-- Engine: InnoDB (ROW_FORMAT=DYNAMIC)

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS `admins` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(100) NOT NULL,
  `full_name` VARCHAR(255) NOT NULL,
  `role` ENUM('superadmin', 'moderator') NOT NULL DEFAULT 'moderator',
  `password_hash` VARCHAR(255) NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `last_login_at` VARCHAR(40) NULL DEFAULT NULL,
  `created_at` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_admins_username` (`username`)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `import_batches` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `original_filename` VARCHAR(512) NOT NULL,
  `stored_filename` VARCHAR(255) NOT NULL DEFAULT '',
  `department` VARCHAR(255) NOT NULL DEFAULT '',
  `year` VARCHAR(32) NOT NULL DEFAULT '',
  `records_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `status` ENUM('published', 'draft', 'archived') NOT NULL DEFAULT 'published',
  `uploaded_by` INT UNSIGNED NULL DEFAULT NULL,
  `notes` TEXT NOT NULL,
  `source_key` VARCHAR(255) NULL DEFAULT NULL,
  `created_at` VARCHAR(40) NOT NULL,
  `updated_at` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_import_batches_source_key` (`source_key`),
  KEY `idx_import_batches_status` (`status`),
  KEY `idx_import_batches_created_at` (`created_at`),
  CONSTRAINT `fk_import_batches_uploaded_by`
    FOREIGN KEY (`uploaded_by`) REFERENCES `admins` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `certificates` (
  `id` VARCHAR(64) NOT NULL,
  `batch_id` INT UNSIGNED NULL DEFAULT NULL,
  `source_type` ENUM('structured', 'excel', 'manual') NOT NULL DEFAULT 'manual',
  `document_type` ENUM('certificate', 'internship', 'acknowledgement', 'other') NOT NULL DEFAULT 'certificate',
  `registration_number` VARCHAR(128) NOT NULL DEFAULT '',
  `raw_registration_number` VARCHAR(255) NOT NULL DEFAULT '',
  `full_name` VARCHAR(255) NOT NULL,
  `program_title` TEXT NOT NULL,
  `department` VARCHAR(255) NOT NULL DEFAULT '',
  `faculty_group` VARCHAR(255) NOT NULL DEFAULT '',
  `target_audience` VARCHAR(255) NOT NULL DEFAULT '',
  `hours` DOUBLE NULL DEFAULT NULL,
  `ects` DOUBLE NULL DEFAULT NULL,
  `volume_display` VARCHAR(255) NOT NULL DEFAULT '',
  `delivery_form` VARCHAR(100) NOT NULL DEFAULT '',
  `issue_date` VARCHAR(64) NOT NULL DEFAULT '',
  `period` VARCHAR(255) NOT NULL DEFAULT '',
  `year` VARCHAR(32) NOT NULL DEFAULT '',
  `signed_by` TEXT NOT NULL,
  `notes` TEXT NOT NULL,
  `status` ENUM('published', 'draft', 'archived') NOT NULL DEFAULT 'published',
  `search_text` MEDIUMTEXT NOT NULL,
  `dup_key` VARCHAR(255) NOT NULL DEFAULT '',
  `created_at` VARCHAR(40) NOT NULL,
  `updated_at` VARCHAR(40) NOT NULL,
  `deleted_at` VARCHAR(40) NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_certificates_full_name` (`full_name`),
  KEY `idx_certificates_reg_num` (`registration_number`),
  KEY `idx_certificates_department` (`department`),
  KEY `idx_certificates_year` (`year`),
  KEY `idx_certificates_status` (`status`),
  KEY `idx_certificates_batch_id` (`batch_id`),
  KEY `idx_certificates_deleted_at` (`deleted_at`),
  KEY `idx_certificates_dup_key` (`dup_key`),
  KEY `idx_certificates_updated_at` (`updated_at`),
  KEY `idx_certificates_pub_filter` (`status`, `deleted_at`, `year`, `department`),
  CONSTRAINT `fk_certificates_batch_id`
    FOREIGN KEY (`batch_id`) REFERENCES `import_batches` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `admin_id` INT UNSIGNED NULL DEFAULT NULL,
  `admin_username` VARCHAR(100) NOT NULL DEFAULT 'system',
  `action` VARCHAR(50) NOT NULL,
  `entity_type` VARCHAR(64) NOT NULL DEFAULT '',
  `entity_id` VARCHAR(128) NULL DEFAULT NULL,
  `details_json` MEDIUMTEXT NULL,
  `ip_address` VARCHAR(64) NULL DEFAULT NULL,
  `user_agent` VARCHAR(512) NULL DEFAULT NULL,
  `created_at` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_audit_logs_action` (`action`),
  KEY `idx_audit_logs_admin_id` (`admin_id`),
  KEY `idx_audit_logs_created_at` (`created_at`),
  CONSTRAINT `fk_audit_logs_admin_id`
    FOREIGN KEY (`admin_id`) REFERENCES `admins` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `login_attempts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `ip_address` VARCHAR(64) NOT NULL,
  `username` VARCHAR(100) NOT NULL DEFAULT '',
  `attempted_at` INT UNSIGNED NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_login_attempts_ip_time` (`ip_address`, `attempted_at`),
  KEY `idx_login_attempts_ip_user_time` (`ip_address`, `username`, `attempted_at`),
  KEY `idx_login_attempts_attempted_at` (`attempted_at`)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
