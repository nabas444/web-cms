-- =====================================================================
-- 03_DATABASE_SCHEMA.sql   AAU Configurable Student Clearance System
-- MySQL 8.0.16 or later (CHECK constraints and generated columns needed).
-- Run with the mysql client (triggers use DELIMITER):
--     mysql -u root -p < docs/03_DATABASE_SCHEMA.sql
-- All timestamps are stored in UTC (DATETIME(3)); the API sets
-- time_zone = '+00:00' on every connection and the UI shows Africa/Addis_Ababa.
-- Vocabulary (statuses, role ids, payment codes, scope types) matches
-- 00_OVERVIEW.md section 3 exactly.
--
-- NOT EXECUTED where it was written (no MySQL available). Phase 1 acceptance
-- check 2 runs it on a real MySQL 8 and any syntax fix is made there and
-- recorded in PROGRESS.md.
--
-- DEVIATIONS FROM ERD Figure 3.16 (each is required by a design screen
-- or a decision; the Corrections Register in 07 cites them):
--  D1  workflow_stage points to office_type, not to a fixed office,
--      because offices belong to colleges. The office is resolved per
--      request and stored on clearance_task.office_id (DC-12, DC-13).
--  D2  Added: department, campus attribute on college, form_field_definition,
--      document_requirement, payment_type, checklist_item, return_reason_category,
--      correctable_item, request_version, request_history, task_escalation,
--      system_configuration, import_batch, record_view_log, role_title,
--      permission, role_permission, workflow_transition, delegation (post-pilot),
--      record_transfer / record_transfer_item / central_archive (post-pilot).
--  D3  payment_record gained amount, receipt number, dates, station (DC-10).
--  D4  record_transfer has an items table because one transfer carries many records.
--  D5  announcement has audience, schedule, pin and per-language text rows.
-- =====================================================================

DROP DATABASE IF EXISTS aau_clearance;
CREATE DATABASE aau_clearance CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE aau_clearance;
SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- =====================================================================
-- 1. ROLES AND PERMISSIONS
-- =====================================================================
CREATE TABLE role (
  role_id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  role_code           VARCHAR(60)  NOT NULL,                -- stable id, never shown to users
  default_title       VARCHAR(120) NOT NULL,                -- display label (BR-004)
  is_approving        TINYINT(1)   NOT NULL DEFAULT 0,      -- may approve or return tasks
  is_pilot            TINYINT(1)   NOT NULL DEFAULT 1,
  permissions_version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at          DATETIME(3)  NULL,
  PRIMARY KEY (role_id),
  UNIQUE KEY uq_role_code (role_code)
) ENGINE=InnoDB;

CREATE TABLE permission (
  permission_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  permission_code VARCHAR(60)  NOT NULL,
  description     VARCHAR(255) NOT NULL,
  is_pilot        TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (permission_id),
  UNIQUE KEY uq_permission_code (permission_code)
) ENGINE=InnoDB;

CREATE TABLE role_permission (
  role_id       BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES role (role_id),
  CONSTRAINT fk_rp_permission FOREIGN KEY (permission_id) REFERENCES permission (permission_id)
) ENGINE=InnoDB;

-- =====================================================================
-- 2. ORGANISATION
-- =====================================================================
CREATE TABLE college (
  college_id  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code        VARCHAR(10)  NOT NULL,
  name_en     VARCHAR(160) NOT NULL,
  name_am     VARCHAR(160) NULL,
  name_om     VARCHAR(160) NULL,
  campus      VARCHAR(60)  NOT NULL,                  -- e.g. 'Arat Kilo', '6 Kilo' (campus drives Kennedy local scope)
  status      ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (college_id),
  UNIQUE KEY uq_college_code (code)
) ENGINE=InnoDB;

CREATE TABLE department (
  department_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id    BIGINT UNSIGNED NOT NULL,
  name_en       VARCHAR(160) NOT NULL,
  status        ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  PRIMARY KEY (department_id),
  UNIQUE KEY uq_department (college_id, name_en),
  CONSTRAINT fk_department_college FOREIGN KEY (college_id) REFERENCES college (college_id)
) ENGINE=InnoDB;

CREATE TABLE program (
  program_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id    BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NULL,
  name_en       VARCHAR(160) NOT NULL,
  level         ENUM('UNDERGRADUATE','GRADUATE') NOT NULL,
  modality      ENUM('REGULAR','EVENING') NOT NULL,
  track         VARCHAR(40) NULL,                      -- e.g. 'Thesis'
  status        ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  PRIMARY KEY (program_id),
  UNIQUE KEY uq_program (college_id, name_en, level, modality),
  CONSTRAINT fk_program_college FOREIGN KEY (college_id) REFERENCES college (college_id),
  CONSTRAINT fk_program_department FOREIGN KEY (department_id) REFERENCES department (department_id)
) ENGINE=InnoDB;

CREATE TABLE office_type (
  office_type_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  type_code             VARCHAR(40)  NOT NULL,
  default_title_en      VARCHAR(160) NOT NULL,
  default_role_id       BIGINT UNSIGNED NOT NULL,
  is_department_scoped  TINYINT(1) NOT NULL DEFAULT 0,  -- one office per department
  PRIMARY KEY (office_type_id),
  UNIQUE KEY uq_office_type_code (type_code),
  CONSTRAINT fk_ot_role FOREIGN KEY (default_role_id) REFERENCES role (role_id)
) ENGINE=InnoDB;

CREATE TABLE office (
  office_id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id      BIGINT UNSIGNED NULL,                 -- NULL only for a cross-college office
  office_type_id  BIGINT UNSIGNED NOT NULL,
  department_id   BIGINT UNSIGNED NULL,                 -- only for department-scoped types
  scope_type      ENUM('COLLEGE','CROSS_COLLEGE') NOT NULL DEFAULT 'COLLEGE',
  title_en        VARCHAR(160) NOT NULL,                -- display titles (DC-08)
  title_am        VARCHAR(160) NULL,
  title_om        VARCHAR(160) NULL,
  status            ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  is_locked_by_admin TINYINT(1) NOT NULL DEFAULT 0,
  deactivated_by    BIGINT UNSIGNED NULL,
  deactivated_reason VARCHAR(255) NULL,
  effective_from  DATE NOT NULL,
  created_by      BIGINT UNSIGNED NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (office_id),
  KEY ix_office_college_type (college_id, office_type_id, status),
  CONSTRAINT fk_office_college FOREIGN KEY (college_id) REFERENCES college (college_id),
  CONSTRAINT fk_office_type FOREIGN KEY (office_type_id) REFERENCES office_type (office_type_id),
  CONSTRAINT fk_office_department FOREIGN KEY (department_id) REFERENCES department (department_id),
  CONSTRAINT ck_office_scope CHECK (
    (scope_type = 'CROSS_COLLEGE' AND college_id IS NULL) OR
    (scope_type = 'COLLEGE' AND college_id IS NOT NULL))
) ENGINE=InnoDB;

-- =====================================================================
-- 3. USERS, STUDENTS, ASSIGNMENTS
-- =====================================================================
CREATE TABLE user_account (
  user_id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  university_email  VARCHAR(160) NOT NULL,              -- lower case, @aau.edu.et only (BR-001)
  full_name         VARCHAR(160) NOT NULL,
  phone             VARCHAR(30)  NULL,
  photo_file_id     BIGINT UNSIGNED NULL,               -- optional; placeholder when NULL (FK added below)
  status            ENUM('INVITED','ACTIVE','SUSPENDED','INACTIVE','REMOVED') NOT NULL DEFAULT 'INVITED',
  google_subject    VARCHAR(64) NULL,                   -- set at first Google sign-in
  language          CHAR(2) NOT NULL DEFAULT 'en',
  notify_in_app     TINYINT(1) NOT NULL DEFAULT 1,
  notify_email      TINYINT(1) NOT NULL DEFAULT 1,
  email_delivery_status     ENUM('DELIVERABLE','FLAGGED_FAKE','BOUNCED','COMPLAINED') NOT NULL DEFAULT 'DELIVERABLE',
  email_delivery_note       VARCHAR(255) NULL,
  email_delivery_updated_at DATETIME(3) NULL,
  digest_mode       ENUM('NONE','DAILY') NOT NULL DEFAULT 'NONE',
  digest_time       TIME NULL,
  last_sign_in_at       DATETIME(3) NULL,
  welcome_email_sent_at   DATETIME(3) NULL,               -- set atomically on first successful sign-in
  sessions_revoked_before DATETIME(3) NULL,               -- tokens issued before this timestamp are rejected
  deactivated_at          DATETIME(3) NULL,
  deactivated_reason      VARCHAR(500) NULL,
  removed_at              DATETIME(3) NULL,               -- soft-delete timestamp (email & student ID stay reserved)
  removed_by              BIGINT UNSIGNED NULL,
  removed_reason          VARCHAR(500) NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_user_email (university_email),
  UNIQUE KEY uq_user_google (google_subject),
  CONSTRAINT ck_user_email CHECK (university_email = LOWER(university_email) AND university_email LIKE '%@aau.edu.et'),
  CONSTRAINT ck_user_language CHECK (language IN ('en','am','om'))
) ENGINE=InnoDB;

CREATE TABLE role_title (
  role_title_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  role_id       BIGINT UNSIGNED NOT NULL,
  college_id    BIGINT UNSIGNED NULL,                   -- NULL = global template; set = college override (FR-118)
  language      CHAR(2) NOT NULL DEFAULT 'en',
  title         VARCHAR(160) NOT NULL,
  updated_by    BIGINT UNSIGNED NULL,
  updated_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  scope_key     VARCHAR(40) GENERATED ALWAYS AS (CONCAT(role_id, ':', IFNULL(college_id, 0), ':', language)) STORED,
  PRIMARY KEY (role_title_id),
  UNIQUE KEY uq_role_title (scope_key),
  CONSTRAINT fk_rt_role FOREIGN KEY (role_id) REFERENCES role (role_id),
  CONSTRAINT fk_rt_college FOREIGN KEY (college_id) REFERENCES college (college_id),
  CONSTRAINT ck_rt_language CHECK (language IN ('en','am','om'))
) ENGINE=InnoDB;

CREATE TABLE import_batch (
  batch_id     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  dataset      ENUM('COLLEGES','PROGRAMS','DEPARTMENTS','STUDENTS','USERS') NOT NULL,
  file_name    VARCHAR(200) NOT NULL,
  status       ENUM('VALIDATED','IMPORTED','FAILED') NOT NULL,
  total_rows     INT NOT NULL DEFAULT 0,
  valid_rows     INT NOT NULL DEFAULT 0,
  error_rows     INT NOT NULL DEFAULT 0,
  staged_payload LONGTEXT NULL,
  imported_by    BIGINT UNSIGNED NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  imported_at  DATETIME(3) NULL,
  PRIMARY KEY (batch_id),
  CONSTRAINT fk_ib_user FOREIGN KEY (imported_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB;

CREATE TABLE import_row_error (
  error_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id   BIGINT UNSIGNED NOT NULL,
  row_no     INT NOT NULL,
  field_name VARCHAR(60) NULL,
  message    VARCHAR(255) NOT NULL,                     -- e.g. 'Domain not allowed', 'Duplicate ID'
  PRIMARY KEY (error_id),
  KEY ix_ire_batch (batch_id),
  CONSTRAINT fk_ire_batch FOREIGN KEY (batch_id) REFERENCES import_batch (batch_id)
) ENGINE=InnoDB;

-- Student data comes only from imports (DC-02). Read it through getStudent(studentId).
CREATE TABLE student_profile (
  user_id          BIGINT UNSIGNED NOT NULL,
  student_number   VARCHAR(30) NOT NULL,                -- as imported, prefix never hard-coded
  college_id       BIGINT UNSIGNED NOT NULL,
  program_id       BIGINT UNSIGNED NOT NULL,
  department_id    BIGINT UNSIGNED NULL,
  modality         ENUM('REGULAR','EVENING') NOT NULL,
  level            ENUM('UNDERGRADUATE','GRADUATE') NOT NULL,
  is_foreign         TINYINT(1) NOT NULL DEFAULT 0,
  sponsorship_status ENUM('GOVERNMENT_SPONSORED','SELF_SPONSORED','FOREIGN') NOT NULL DEFAULT 'GOVERNMENT_SPONSORED', -- FR-053: admin-set; FOREIGN keeps is_foreign=1
  academic_status    ENUM('ACTIVE','DROPPED','WITHDRAWN','GRADUATED','LEFT') NOT NULL DEFAULT 'ACTIVE', -- BR-052: College Admin reports, System Admin applies
  year_class         TINYINT UNSIGNED NULL,
  semester         TINYINT UNSIGNED NULL,
  graduation_date  DATE NULL,
  import_batch_id  BIGINT UNSIGNED NULL,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_student_number (student_number),
  KEY ix_sp_college (college_id),
  CONSTRAINT fk_sp_user FOREIGN KEY (user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_sp_college FOREIGN KEY (college_id) REFERENCES college (college_id),
  CONSTRAINT fk_sp_program FOREIGN KEY (program_id) REFERENCES program (program_id),
  CONSTRAINT fk_sp_department FOREIGN KEY (department_id) REFERENCES department (department_id),
  CONSTRAINT fk_sp_batch FOREIGN KEY (import_batch_id) REFERENCES import_batch (batch_id)
) ENGINE=InnoDB;

-- Every user, including students (ROLE_STUDENT, scope COLLEGE), has assignments.
CREATE TABLE role_assignment (
  assignment_id  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        BIGINT UNSIGNED NOT NULL,
  role_id        BIGINT UNSIGNED NOT NULL,
  scope_type     ENUM('GLOBAL','COLLEGE','OFFICE','CROSS_COLLEGE') NOT NULL,
  college_id     BIGINT UNSIGNED NULL,
  office_id      BIGINT UNSIGNED NULL,
  valid_from     DATE NOT NULL,
  valid_until    DATE NULL,
  status         ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  created_by     BIGINT UNSIGNED NULL,
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (assignment_id),
  KEY ix_ra_user (user_id, status),
  KEY ix_ra_office (office_id, status),
  CONSTRAINT fk_ra_user FOREIGN KEY (user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_ra_role FOREIGN KEY (role_id) REFERENCES role (role_id),
  CONSTRAINT fk_ra_college FOREIGN KEY (college_id) REFERENCES college (college_id),
  CONSTRAINT fk_ra_office FOREIGN KEY (office_id) REFERENCES office (office_id),
  CONSTRAINT ck_ra_scope CHECK (
    (scope_type = 'GLOBAL'        AND college_id IS NULL AND office_id IS NULL) OR
    (scope_type = 'COLLEGE'       AND college_id IS NOT NULL AND office_id IS NULL) OR
    (scope_type = 'OFFICE'        AND office_id IS NOT NULL) OR
    (scope_type = 'CROSS_COLLEGE' AND office_id IS NOT NULL AND college_id IS NULL)),
  CONSTRAINT ck_ra_dates CHECK (valid_until IS NULL OR valid_until >= valid_from)
) ENGINE=InnoDB;

-- =====================================================================
-- 4. WORKFLOW CONFIGURATION (everything a clearance type is made of)
-- =====================================================================
CREATE TABLE form_type (
  form_type_id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  type_code          VARCHAR(20) NOT NULL,              -- UNDERGRADUATE | EVENING | GRADUATE | LOST_ID
  ref_code           CHAR(2) NOT NULL,                  -- UG | EV | GR | LI (used in the reference number)
  name_en            VARCHAR(160) NOT NULL,
  name_am            VARCHAR(160) NULL,
  name_om            VARCHAR(160) NULL,
  official_form_no   VARCHAR(40) NULL,                  -- as printed on the paper form; never reused (FR-049)
  form_no_status     ENUM('CONFIRMED','TO_CONFIRM','NONE') NOT NULL DEFAULT 'NONE',  -- DC-06
  purpose_en         VARCHAR(400) NULL,
  record_note_en     VARCHAR(400) NULL,                 -- 'Where the record stays'
  suggest_level      ENUM('UNDERGRADUATE','GRADUATE') NULL,   -- form suggestion rule (BR-021)
  suggest_modality   ENUM('REGULAR','EVENING') NULL,
  return_limit_days  SMALLINT UNSIGNED NULL,            -- NULL = no return deadline (Lost ID)
  return_limit_field VARCHAR(60) NULL,                  -- field_key holding the base date, e.g. last_class_date
  status             ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  PRIMARY KEY (form_type_id),
  UNIQUE KEY uq_form_type_code (type_code),
  UNIQUE KEY uq_form_ref_code (ref_code),
  UNIQUE KEY uq_form_official_no (official_form_no),
  CONSTRAINT ck_form_no CHECK (
    (form_no_status = 'NONE' AND official_form_no IS NULL) OR
    (form_no_status IN ('CONFIRMED','TO_CONFIRM') AND official_form_no IS NOT NULL)),
  CONSTRAINT ck_form_limit CHECK (
    (return_limit_days IS NULL AND return_limit_field IS NULL) OR
    (return_limit_days IS NOT NULL AND return_limit_field IS NOT NULL))
) ENGINE=InnoDB;

CREATE TABLE workflow_definition (
  workflow_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_type_id   BIGINT UNSIGNED NOT NULL,
  version_no     INT UNSIGNED NOT NULL,
  status         ENUM('DRAFT','ACTIVE','RETIRED') NOT NULL DEFAULT 'DRAFT',
  effective_from DATE NULL,
  change_note    VARCHAR(500) NULL,
  created_by     BIGINT UNSIGNED NULL,
  published_by   BIGINT UNSIGNED NULL,
  published_at   DATETIME(3) NULL,
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (workflow_id),
  UNIQUE KEY uq_workflow_version (form_type_id, version_no),
  CONSTRAINT fk_wd_form FOREIGN KEY (form_type_id) REFERENCES form_type (form_type_id)
) ENGINE=InnoDB;

-- The last stage of every ACTIVE workflow must be the REGISTRAR office type
-- with is_locked_last = 1 (BR-015). The API checks this on publish.
CREATE TABLE workflow_stage (
  stage_id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  workflow_id         BIGINT UNSIGNED NOT NULL,
  sequence_no         SMALLINT UNSIGNED NOT NULL,
  office_type_id      BIGINT UNSIGNED NOT NULL,        -- deviation D1
  responsible_role_id BIGINT UNSIGNED NOT NULL,
  condition_type      ENUM('ALWAYS','STUDENT_FLAG') NOT NULL DEFAULT 'ALWAYS',
  condition_field     VARCHAR(40) NULL,                -- 'is_foreign'
  condition_value     VARCHAR(10) NULL,                -- 'true' | 'false'
  is_mandatory        TINYINT(1) NOT NULL DEFAULT 1,   -- mandatory when it applies
  is_locked_last      TINYINT(1) NOT NULL DEFAULT 0,
  title_en            VARCHAR(160) NULL,               -- optional route label override
  student_hint_en     VARCHAR(255) NULL,               -- 'Next step' text on the student screen
  visible_fields      JSON NULL,                       -- minimum request fields this office sees (FR-029)
  PRIMARY KEY (stage_id),
  UNIQUE KEY uq_stage_seq (workflow_id, sequence_no),
  CONSTRAINT fk_ws_workflow FOREIGN KEY (workflow_id) REFERENCES workflow_definition (workflow_id),
  CONSTRAINT fk_ws_office_type FOREIGN KEY (office_type_id) REFERENCES office_type (office_type_id),
  CONSTRAINT fk_ws_role FOREIGN KEY (responsible_role_id) REFERENCES role (role_id),
  CONSTRAINT ck_ws_condition CHECK (
    (condition_type = 'ALWAYS' AND condition_field IS NULL AND condition_value IS NULL) OR
    (condition_type = 'STUDENT_FLAG' AND condition_field IS NOT NULL AND condition_value IS NOT NULL))
) ENGINE=InnoDB;

-- Engine rules as data: which status changes are legal, by whom (BR-006, BR-032).
CREATE TABLE workflow_transition (
  transition_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  entity_type   ENUM('REQUEST','TASK','PAYMENT') NOT NULL,
  from_status   VARCHAR(30) NOT NULL,
  action        VARCHAR(30) NOT NULL,
  to_status     VARCHAR(30) NOT NULL,
  actor_kind    ENUM('STUDENT','OFFICER','SYSTEM') NOT NULL,
  PRIMARY KEY (transition_id),
  UNIQUE KEY uq_transition (entity_type, from_status, action)
) ENGINE=InnoDB;

-- Cross-college rules. In the pilot only Kennedy Library has rows (DC-12, DC-13).
-- Resolution of a stage's office: first an active row here matching
-- (stage.office_type, form_type, and college.campus when applies_to = 'CAMPUS');
-- otherwise the active office of that type in the student's own college
-- (and the student's department for department-scoped types).
CREATE TABLE cross_college_scope (
  scope_id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  office_id      BIGINT UNSIGNED NOT NULL,             -- the cross-college office (Kennedy Library)
  form_type_id   BIGINT UNSIGNED NOT NULL,
  office_type_id BIGINT UNSIGNED NOT NULL,
  applies_to     ENUM('ALL_COLLEGES','CAMPUS') NOT NULL,
  campus         VARCHAR(60) NULL,
  status         ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  PRIMARY KEY (scope_id),
  UNIQUE KEY uq_ccs (office_id, form_type_id, office_type_id, applies_to, campus),
  CONSTRAINT fk_ccs_office FOREIGN KEY (office_id) REFERENCES office (office_id),
  CONSTRAINT fk_ccs_form FOREIGN KEY (form_type_id) REFERENCES form_type (form_type_id),
  CONSTRAINT fk_ccs_ot FOREIGN KEY (office_type_id) REFERENCES office_type (office_type_id),
  CONSTRAINT ck_ccs_campus CHECK (
    (applies_to = 'CAMPUS' AND campus IS NOT NULL) OR (applies_to = 'ALL_COLLEGES' AND campus IS NULL))
) ENGINE=InnoDB;

-- Form fields drive the student form, the review page and officer views (DC-01, DC-11).
CREATE TABLE form_field_definition (
  field_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_type_id    BIGINT UNSIGNED NOT NULL,
  field_key       VARCHAR(60) NOT NULL,
  section         ENUM('PART_I','PART_II') NOT NULL DEFAULT 'PART_I',
  sort_order      SMALLINT UNSIGNED NOT NULL,
  label_en        VARCHAR(160) NOT NULL,
  label_am        VARCHAR(160) NULL,
  label_om        VARCHAR(160) NULL,
  input_type      ENUM('TEXT','TEXTAREA','DATE','SELECT','CHIPS','CHECKBOX','NUMBER') NOT NULL,
  source          ENUM('RECORD','INPUT') NOT NULL,     -- RECORD = read-only value from the student record
  record_attribute VARCHAR(40) NULL,                   -- full_name | student_number | college | program | department | modality | level | is_foreign | year_class | semester
  options         JSON NULL,                           -- for SELECT / CHIPS: [{"value":"OTHER","label":"Other"}]
  is_required     TINYINT(1) NOT NULL DEFAULT 0,
  required_when  JSON NULL,                            -- e.g. {"field":"withdrawal_reason","equals":"OTHER"}
  max_length      SMALLINT UNSIGNED NULL,
  show_in_review  TINYINT(1) NOT NULL DEFAULT 1,
  help_en         VARCHAR(255) NULL,
  PRIMARY KEY (field_id),
  UNIQUE KEY uq_field_key (form_type_id, field_key),
  CONSTRAINT fk_ffd_form FOREIGN KEY (form_type_id) REFERENCES form_type (form_type_id),
  CONSTRAINT ck_ffd_source CHECK (
    (source = 'RECORD' AND record_attribute IS NOT NULL) OR (source = 'INPUT' AND record_attribute IS NULL))
) ENGINE=InnoDB;

CREATE TABLE document_requirement (
  requirement_id  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_type_id    BIGINT UNSIGNED NOT NULL,
  requirement_key VARCHAR(60) NOT NULL,
  label_en        VARCHAR(160) NOT NULL,
  is_required     TINYINT(1) NOT NULL DEFAULT 0,
  sort_order      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (requirement_id),
  UNIQUE KEY uq_doc_req (form_type_id, requirement_key),
  CONSTRAINT fk_dr_form FOREIGN KEY (form_type_id) REFERENCES form_type (form_type_id)
) ENGINE=InnoDB;

CREATE TABLE payment_type (
  payment_type_id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_type_id               BIGINT UNSIGNED NOT NULL,
  payment_code               ENUM('WOREDA_POLICE','ID_REPLACEMENT') NOT NULL,
  label_en                   VARCHAR(160) NOT NULL,
  collect_when               ENUM('AT_SUBMISSION','WHEN_STAGE_REACHED') NOT NULL,
  collect_office_type_id     BIGINT UNSIGNED NULL,     -- stage that opens evidence collection
  verify_office_type_id      BIGINT UNSIGNED NOT NULL, -- WOREDA_POLICE -> CAMPUS_POLICE; ID_REPLACEMENT -> REGISTRAR
  evidence_fields            JSON NOT NULL,            -- field keys the student fills
  amount_config_key          VARCHAR(80) NULL,         -- system_configuration key for the expected fee
  is_required                TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (payment_type_id),
  UNIQUE KEY uq_payment_type (form_type_id, payment_code),
  CONSTRAINT fk_pt_form FOREIGN KEY (form_type_id) REFERENCES form_type (form_type_id),
  CONSTRAINT fk_pt_collect FOREIGN KEY (collect_office_type_id) REFERENCES office_type (office_type_id),
  CONSTRAINT fk_pt_verify FOREIGN KEY (verify_office_type_id) REFERENCES office_type (office_type_id)
) ENGINE=InnoDB;

CREATE TABLE return_reason_category (
  category_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_type_id   BIGINT UNSIGNED NULL,                 -- NULL = all forms
  office_type_id BIGINT UNSIGNED NULL,                 -- NULL = all offices
  code           VARCHAR(40) NOT NULL,
  label_en       VARCHAR(160) NOT NULL,
  is_active      TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (category_id),
  CONSTRAINT fk_rrc_form FOREIGN KEY (form_type_id) REFERENCES form_type (form_type_id),
  CONSTRAINT fk_rrc_ot FOREIGN KEY (office_type_id) REFERENCES office_type (office_type_id)
) ENGINE=InnoDB;

-- "What must the student correct?" (FR-076). Only ticked items become editable.
CREATE TABLE correctable_item (
  item_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_type_id   BIGINT UNSIGNED NULL,
  office_type_id BIGINT UNSIGNED NULL,
  item_key       VARCHAR(40) NOT NULL,
  label_en       VARCHAR(160) NOT NULL,
  target         ENUM('FIELD_GROUP','DOCUMENT','PAYMENT_FILE','PAYMENT_FIELDS','OBLIGATION') NOT NULL,
  field_keys     JSON NULL,                            -- fields unlocked when target = FIELD_GROUP
  payment_code   ENUM('WOREDA_POLICE','ID_REPLACEMENT') NULL,
  is_active      TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (item_id),
  CONSTRAINT fk_ci_form FOREIGN KEY (form_type_id) REFERENCES form_type (form_type_id),
  CONSTRAINT fk_ci_ot FOREIGN KEY (office_type_id) REFERENCES office_type (office_type_id)
) ENGINE=InnoDB;

-- Officer checklists (they help the officer; the decision is always human: BR-006).
CREATE TABLE checklist_item (
  checklist_item_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_type_id      BIGINT UNSIGNED NOT NULL,
  office_type_id    BIGINT UNSIGNED NOT NULL,
  label_en          VARCHAR(255) NOT NULL,
  is_optional       TINYINT(1) NOT NULL DEFAULT 0,
  sort_order        SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  is_active         TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (checklist_item_id),
  KEY ix_cl_form_office (form_type_id, office_type_id),
  CONSTRAINT fk_cl_form FOREIGN KEY (form_type_id) REFERENCES form_type (form_type_id),
  CONSTRAINT fk_cl_ot FOREIGN KEY (office_type_id) REFERENCES office_type (office_type_id)
) ENGINE=InnoDB;

CREATE TABLE reference_counter (
  form_type_id BIGINT UNSIGNED NOT NULL,
  ref_year     SMALLINT UNSIGNED NOT NULL,
  last_serial  INT UNSIGNED NOT NULL DEFAULT 0,        -- one sequence per type per year (DC-02, 00_OVERVIEW)
  PRIMARY KEY (form_type_id, ref_year),
  CONSTRAINT fk_rc_form FOREIGN KEY (form_type_id) REFERENCES form_type (form_type_id)
) ENGINE=InnoDB;

-- =====================================================================
-- 5. REQUESTS AND TASKS
-- =====================================================================
CREATE TABLE clearance_request (
  request_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  reference_no      VARCHAR(20) NULL,                  -- YYYY-TT-NNNNNN, NULL while DRAFT
  student_id        BIGINT UNSIGNED NOT NULL,
  form_type_id      BIGINT UNSIGNED NOT NULL,
  workflow_id       BIGINT UNSIGNED NOT NULL,          -- version in force when the request started
  college_id        BIGINT UNSIGNED NOT NULL,          -- owning college (BR-024)
  status            ENUM('DRAFT','IN_REVIEW','RETURNED','COMPLETED','CANCELLED') NOT NULL DEFAULT 'DRAFT',
  current_task_id   BIGINT UNSIGNED NULL,
  return_limit_date DATE NULL,
  submitted_at      DATETIME(3) NULL,
  completed_at      DATETIME(3) NULL,
  cancelled_at      DATETIME(3) NULL,
  cancel_reason     VARCHAR(500) NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  -- one open request or draft per type per student (decision on concurrency)
  open_key          VARCHAR(40) GENERATED ALWAYS AS
                    (IF(status IN ('DRAFT','IN_REVIEW','RETURNED'), CONCAT(student_id, ':', form_type_id), NULL)) STORED,
  PRIMARY KEY (request_id),
  UNIQUE KEY uq_request_reference (reference_no),
  UNIQUE KEY uq_request_open (open_key),
  KEY ix_req_student (student_id, status),
  KEY ix_req_college_status (college_id, status),
  KEY ix_req_form (form_type_id, status),
  KEY idx_req_status_completed (status, completed_at),
  KEY idx_req_submitted_college (submitted_at, college_id),
  CONSTRAINT fk_req_student FOREIGN KEY (student_id) REFERENCES student_profile (user_id),
  CONSTRAINT fk_req_form FOREIGN KEY (form_type_id) REFERENCES form_type (form_type_id),
  CONSTRAINT fk_req_workflow FOREIGN KEY (workflow_id) REFERENCES workflow_definition (workflow_id),
  CONSTRAINT fk_req_college FOREIGN KEY (college_id) REFERENCES college (college_id),
  CONSTRAINT ck_req_ref CHECK (status = 'DRAFT' OR reference_no IS NOT NULL OR status = 'CANCELLED')
) ENGINE=InnoDB;

-- version_no 0 is the mutable working draft (kind DRAFT). Submit creates version 1
-- (SUBMITTED); each resubmission adds the next number (RESUBMITTED). Non-draft rows are immutable.
CREATE TABLE request_version (
  version_id  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id  BIGINT UNSIGNED NOT NULL,
  version_no  INT UNSIGNED NOT NULL,
  kind        ENUM('DRAFT','SUBMITTED','RESUBMITTED') NOT NULL,
  field_data  JSON NOT NULL,                           -- values keyed by form_field_definition.field_key
  explanation VARCHAR(500) NULL,                       -- student note on resubmission
  created_by  BIGINT UNSIGNED NOT NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (version_id),
  UNIQUE KEY uq_request_version (request_id, version_no),
  CONSTRAINT fk_rv_request FOREIGN KEY (request_id) REFERENCES clearance_request (request_id),
  CONSTRAINT fk_rv_user FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB;

CREATE TABLE clearance_task (
  task_id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id       BIGINT UNSIGNED NOT NULL,
  stage_id         BIGINT UNSIGNED NOT NULL,
  sequence_no      SMALLINT UNSIGNED NOT NULL,
  office_id        BIGINT UNSIGNED NULL,               -- resolved at submit; NULL only when SKIPPED
  officer_id       BIGINT UNSIGNED NULL,               -- optional assignment inside the office
  task_status      ENUM('WAITING','PENDING','APPROVED','RETURNED','SKIPPED','CANCELLED') NOT NULL DEFAULT 'WAITING',
  skip_reason      VARCHAR(120) NULL,                  -- e.g. 'Not applicable: local student'
  round_no         INT UNSIGNED NOT NULL DEFAULT 1,    -- increases on each resubmission (display: Resubmitted)
  activated_at     DATETIME(3) NULL,
  reminder_due_at  DATETIME(3) NULL,
  overdue_due_at   DATETIME(3) NULL,
  reminder_sent_at DATETIME(3) NULL,
  overdue_at       DATETIME(3) NULL,                   -- set by the scheduler (display: Overdue)
  reminder_count   SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  decided_at       DATETIME(3) NULL,
  PRIMARY KEY (task_id),
  UNIQUE KEY uq_task_stage (request_id, stage_id),
  KEY ix_task_queue (office_id, task_status, activated_at),
  KEY ix_task_officer (officer_id, task_status),
  KEY ix_task_sched (task_status, reminder_due_at, overdue_due_at),
  KEY idx_task_office_decided (office_id, decided_at),
  CONSTRAINT fk_task_request FOREIGN KEY (request_id) REFERENCES clearance_request (request_id),
  CONSTRAINT fk_task_stage FOREIGN KEY (stage_id) REFERENCES workflow_stage (stage_id),
  CONSTRAINT fk_task_office FOREIGN KEY (office_id) REFERENCES office (office_id),
  CONSTRAINT fk_task_officer FOREIGN KEY (officer_id) REFERENCES user_account (user_id),
  CONSTRAINT ck_task_office CHECK (office_id IS NOT NULL OR task_status IN ('SKIPPED','CANCELLED'))
) ENGINE=InnoDB;

CREATE TABLE task_checklist_answer (
  task_id           BIGINT UNSIGNED NOT NULL,
  checklist_item_id BIGINT UNSIGNED NOT NULL,
  label_snapshot    VARCHAR(255) NOT NULL,
  is_checked        TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (task_id, checklist_item_id),
  CONSTRAINT fk_tca_task FOREIGN KEY (task_id) REFERENCES clearance_task (task_id),
  CONSTRAINT fk_tca_item FOREIGN KEY (checklist_item_id) REFERENCES checklist_item (checklist_item_id)
) ENGINE=InnoDB;

-- Append-only (BR-067). Return needs a written reason (BR-029, FR-031).
CREATE TABLE approval_decision (
  decision_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_id            BIGINT UNSIGNED NOT NULL,
  decided_by         BIGINT UNSIGNED NOT NULL,
  acting_for_user_id BIGINT UNSIGNED NULL,             -- substitute practice, post-pilot (FR-035)
  decision_type      ENUM('APPROVED','RETURNED') NOT NULL,
  reason_category_id BIGINT UNSIGNED NULL,
  reason             VARCHAR(500) NULL,                -- shown to the student exactly as written
  internal_note      VARCHAR(1000) NULL,               -- visible to the deciding office only (BR-030)
  correct_item_ids   JSON NULL,                        -- ids from correctable_item
  round_no           INT UNSIGNED NOT NULL,
  decided_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (decision_id),
  KEY ix_ad_task (task_id),
  KEY ix_ad_user (decided_by, decided_at),
  CONSTRAINT fk_ad_task FOREIGN KEY (task_id) REFERENCES clearance_task (task_id),
  CONSTRAINT fk_ad_user FOREIGN KEY (decided_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_ad_acting FOREIGN KEY (acting_for_user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_ad_reason FOREIGN KEY (reason_category_id) REFERENCES return_reason_category (category_id),
  CONSTRAINT ck_ad_reason CHECK (decision_type = 'APPROVED' OR (reason IS NOT NULL AND CHAR_LENGTH(TRIM(reason)) > 0))
) ENGINE=InnoDB;

-- Student-visible timeline of one request (append-only).
CREATE TABLE request_history (
  history_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id    BIGINT UNSIGNED NOT NULL,
  event_type    ENUM('SUBMITTED','TASK_ASSIGNED','APPROVED','RETURNED','RESUBMITTED','REMINDER_SENT',
                     'MARKED_OVERDUE','REASSIGNED','PAYMENT_SUBMITTED','PAYMENT_VERIFIED','PAYMENT_RETURNED',
                     'COMPLETED','FILED','CANCELLED') NOT NULL,
  actor_user_id BIGINT UNSIGNED NULL,                  -- NULL = system
  office_id     BIGINT UNSIGNED NULL,
  task_id       BIGINT UNSIGNED NULL,
  detail        JSON NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (history_id),
  KEY ix_rh_request (request_id, created_at),
  CONSTRAINT fk_rh_request FOREIGN KEY (request_id) REFERENCES clearance_request (request_id),
  CONSTRAINT fk_rh_actor FOREIGN KEY (actor_user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_rh_office FOREIGN KEY (office_id) REFERENCES office (office_id),
  CONSTRAINT fk_rh_task FOREIGN KEY (task_id) REFERENCES clearance_task (task_id)
) ENGINE=InnoDB;

-- Reminder and escalation log shown on the College Admin request page (append-only).
CREATE TABLE task_escalation (
  escalation_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  task_id          BIGINT UNSIGNED NOT NULL,
  kind             ENUM('REMINDER','MARKED_OVERDUE','ESCALATED','MANUAL_REMINDER','REASSIGNED') NOT NULL,
  sent_by          BIGINT UNSIGNED NULL,               -- NULL = system
  notified_user_id BIGINT UNSIGNED NULL,
  note             VARCHAR(500) NULL,
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (escalation_id),
  KEY ix_te_task (task_id, created_at),
  CONSTRAINT fk_te_task FOREIGN KEY (task_id) REFERENCES clearance_task (task_id),
  CONSTRAINT fk_te_sent FOREIGN KEY (sent_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_te_notified FOREIGN KEY (notified_user_id) REFERENCES user_account (user_id)
) ENGINE=InnoDB;

-- =====================================================================
-- 6. PAYMENTS AND FILES (Lost ID: max two rows per request)
-- =====================================================================
CREATE TABLE payment_record (
  payment_id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id          BIGINT UNSIGNED NOT NULL,
  payment_type_id     BIGINT UNSIGNED NOT NULL,
  payment_code        ENUM('WOREDA_POLICE','ID_REPLACEMENT') NOT NULL,
  verification_status ENUM('AWAITING_EVIDENCE','SUBMITTED','VERIFIED','RETURNED') NOT NULL,
  receipt_no          VARCHAR(60) NULL,                -- WOREDA_POLICE
  receipt_date        DATE NULL,
  station             VARCHAR(120) NULL,               -- WOREDA_POLICE (DC-10)
  transaction_id      VARCHAR(60) NULL,                -- ID_REPLACEMENT only
  payment_date        DATE NULL,                       -- ID_REPLACEMENT
  amount_entered      DECIMAL(10,2) NULL,
  expected_amount     DECIMAL(10,2) NULL,              -- snapshot of the configured fee when evidence opens
  expected_account    VARCHAR(160) NULL,               -- snapshot, e.g. bank and account
  round_no            INT UNSIGNED NOT NULL DEFAULT 1,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (payment_id),
  UNIQUE KEY uq_payment_request_code (request_id, payment_code),
  CONSTRAINT fk_pr_request FOREIGN KEY (request_id) REFERENCES clearance_request (request_id),
  CONSTRAINT fk_pr_type FOREIGN KEY (payment_type_id) REFERENCES payment_type (payment_type_id),
  CONSTRAINT ck_pr_txn CHECK (payment_code = 'ID_REPLACEMENT' OR transaction_id IS NULL),
  CONSTRAINT ck_pr_station CHECK (payment_code = 'WOREDA_POLICE' OR station IS NULL)
) ENGINE=InnoDB;

-- Append-only. WOREDA_POLICE is verified only by the Campus Police office type,
-- ID_REPLACEMENT only by the Registrar office type (BR-045); see trigger.
CREATE TABLE payment_verification (
  verification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_id      BIGINT UNSIGNED NOT NULL,
  office_id       BIGINT UNSIGNED NOT NULL,
  verified_by     BIGINT UNSIGNED NOT NULL,
  result          ENUM('VERIFIED','RETURNED') NOT NULL,
  reason          VARCHAR(500) NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (verification_id),
  KEY ix_pv_payment (payment_id),
  CONSTRAINT fk_pv_payment FOREIGN KEY (payment_id) REFERENCES payment_record (payment_id),
  CONSTRAINT fk_pv_office FOREIGN KEY (office_id) REFERENCES office (office_id),
  CONSTRAINT fk_pv_user FOREIGN KEY (verified_by) REFERENCES user_account (user_id),
  CONSTRAINT ck_pv_reason CHECK (result = 'VERIFIED' OR (reason IS NOT NULL AND CHAR_LENGTH(TRIM(reason)) > 0))
) ENGINE=InnoDB;

CREATE TABLE uploaded_file (
  file_id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purpose          ENUM('SUPPORTING_DOCUMENT','PAYMENT_EVIDENCE','USER_PHOTO','IMPORT_SOURCE','KNOWLEDGE_DOCUMENT') NOT NULL,
  request_id       BIGINT UNSIGNED NULL,
  payment_id       BIGINT UNSIGNED NULL,
  requirement_key  VARCHAR(60) NULL,
  uploaded_by      BIGINT UNSIGNED NOT NULL,
  original_name    VARCHAR(200) NOT NULL,
  stored_path      VARCHAR(300) NOT NULL,
  storage_driver   VARCHAR(16)  NOT NULL DEFAULT 'local',
  mime_type        VARCHAR(80)  NOT NULL,
  size_bytes       INT UNSIGNED NOT NULL,
  checksum_sha256  CHAR(64) NOT NULL,
  version_no       INT UNSIGNED NOT NULL DEFAULT 1,
  replaces_file_id BIGINT UNSIGNED NULL,               -- old file stays in the evidence history (FR-071)
  is_current       TINYINT(1) NOT NULL DEFAULT 1,
  deleted_at       DATETIME(3) NULL,
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (file_id),
  KEY ix_uf_request (request_id),
  KEY ix_uf_payment (payment_id),
  CONSTRAINT fk_uf_request FOREIGN KEY (request_id) REFERENCES clearance_request (request_id),
  CONSTRAINT fk_uf_payment FOREIGN KEY (payment_id) REFERENCES payment_record (payment_id),
  CONSTRAINT fk_uf_user FOREIGN KEY (uploaded_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_uf_replaces FOREIGN KEY (replaces_file_id) REFERENCES uploaded_file (file_id)
) ENGINE=InnoDB;

-- =====================================================================
-- 7. COMPLETION RECORD, COLLEGE RECORD, TRANSFER (post-pilot parts marked)
-- =====================================================================
CREATE TABLE completion_document (
  document_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id       BIGINT UNSIGNED NOT NULL,
  pdf_path         VARCHAR(300) NOT NULL,
  storage_driver   VARCHAR(16) NOT NULL DEFAULT 'local',
  pdf_hash         CHAR(64) NOT NULL,                  -- SHA-256 (BR-062)
  qr_token         VARCHAR(64) NOT NULL,               -- random, opens the public verify page
  template_version VARCHAR(20) NOT NULL,
  snapshot         JSON NOT NULL,                      -- reference, form no, student, approval marks (office, approver name, date)
  generated_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (document_id),
  UNIQUE KEY uq_cd_request (request_id),
  UNIQUE KEY uq_cd_qr (qr_token),
  CONSTRAINT fk_cd_request FOREIGN KEY (request_id) REFERENCES clearance_request (request_id)
) ENGINE=InnoDB;

CREATE TABLE college_record (
  record_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id   BIGINT UNSIGNED NOT NULL,
  college_id   BIGINT UNSIGNED NOT NULL,
  record_state ENUM('NEW','FILED','READY_FOR_TRANSFER','TRANSFER_PENDING','TRANSFERRED') NOT NULL DEFAULT 'NEW',
  filed_by     BIGINT UNSIGNED NULL,
  filed_at     DATETIME(3) NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (record_id),
  UNIQUE KEY uq_cr_request (request_id),
  KEY ix_cr_college_state (college_id, record_state),
  CONSTRAINT fk_cr_request FOREIGN KEY (request_id) REFERENCES clearance_request (request_id),
  CONSTRAINT fk_cr_college FOREIGN KEY (college_id) REFERENCES college (college_id),
  CONSTRAINT fk_cr_filed FOREIGN KEY (filed_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB;

-- POST-PILOT (tables exist, no pilot endpoint uses them): record transfer to central records.
-- Only UNDERGRADUATE records of graduated students may be transferred (BR-054, BR-058).
CREATE TABLE record_transfer (
  transfer_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  transfer_reference VARCHAR(20) NOT NULL,             -- TR-YYYY-NNNNNN
  from_college_id    BIGINT UNSIGNED NOT NULL,
  sender_id          BIGINT UNSIGNED NOT NULL,
  recipient_id       BIGINT UNSIGNED NULL,             -- 6 Kilo College Administrator, never the 6 Kilo Registrar Office (BR-056)
  status             ENUM('SENT','ACKNOWLEDGED','RETURNED') NOT NULL DEFAULT 'SENT',
  sent_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  acknowledged_at    DATETIME(3) NULL,
  return_reason      VARCHAR(500) NULL,                -- mandatory when status = RETURNED (BR-071)
  complaint_note     VARCHAR(1000) NULL,               -- complaint field for failures, errors or delays (BR-071)
  PRIMARY KEY (transfer_id),
  UNIQUE KEY uq_transfer_ref (transfer_reference),
  CONSTRAINT fk_rtr_college FOREIGN KEY (from_college_id) REFERENCES college (college_id),
  CONSTRAINT fk_rtr_sender FOREIGN KEY (sender_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_rtr_recipient FOREIGN KEY (recipient_id) REFERENCES user_account (user_id),
  CONSTRAINT ck_rtr_return_reason CHECK (status <> 'RETURNED' OR (return_reason IS NOT NULL AND CHAR_LENGTH(TRIM(return_reason)) > 0))
) ENGINE=InnoDB;

CREATE TABLE record_transfer_item (
  transfer_id BIGINT UNSIGNED NOT NULL,
  record_id   BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (transfer_id, record_id),
  CONSTRAINT fk_rti_transfer FOREIGN KEY (transfer_id) REFERENCES record_transfer (transfer_id),
  CONSTRAINT fk_rti_record FOREIGN KEY (record_id) REFERENCES college_record (record_id)
) ENGINE=InnoDB;

CREATE TABLE central_archive (
  archive_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  record_id       BIGINT UNSIGNED NOT NULL,
  transfer_id     BIGINT UNSIGNED NOT NULL,
  graduation_year SMALLINT UNSIGNED NULL,
  archived_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (archive_id),
  UNIQUE KEY uq_ca_record (record_id),
  CONSTRAINT fk_ca_record FOREIGN KEY (record_id) REFERENCES college_record (record_id),
  CONSTRAINT fk_ca_transfer FOREIGN KEY (transfer_id) REFERENCES record_transfer (transfer_id)
) ENGINE=InnoDB;

-- POST-PILOT: substitute practice (FR-035 is pending confirmation).
CREATE TABLE delegation (
  delegation_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  office_id          BIGINT UNSIGNED NOT NULL,
  absent_user_id     BIGINT UNSIGNED NOT NULL,
  substitute_user_id BIGINT UNSIGNED NOT NULL,
  valid_from         DATE NOT NULL,
  valid_until        DATE NOT NULL,
  status             ENUM('ACTIVE','ENDED') NOT NULL DEFAULT 'ACTIVE',
  created_by         BIGINT UNSIGNED NOT NULL,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (delegation_id),
  CONSTRAINT fk_dg_office FOREIGN KEY (office_id) REFERENCES office (office_id),
  CONSTRAINT fk_dg_absent FOREIGN KEY (absent_user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_dg_sub FOREIGN KEY (substitute_user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_dg_creator FOREIGN KEY (created_by) REFERENCES user_account (user_id),
  CONSTRAINT ck_dg_dates CHECK (valid_until >= valid_from AND absent_user_id <> substitute_user_id)
) ENGINE=InnoDB;

-- =====================================================================
-- 8. NOTIFICATIONS AND ANNOUNCEMENTS
-- =====================================================================
-- One row per channel per message. The in-app row is kept even when email fails (BR-066).
CREATE TABLE notification (
  notification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id         BIGINT UNSIGNED NOT NULL,
  request_id      BIGINT UNSIGNED NULL,
  task_id         BIGINT UNSIGNED NULL,
  type            ENUM('NEW_TASK','RESUBMITTED','REMINDER','OVERDUE_ESCALATION','DECISION','RETURNED',
                       'COMPLETED','PAYMENT_REQUIRED','PAYMENT_RESULT','ANNOUNCEMENT','ACCOUNT_EXPIRING','SYSTEM') NOT NULL,
  title           VARCHAR(200) NOT NULL,
  body            VARCHAR(500) NULL,
  link_path       VARCHAR(200) NULL,
  channel         ENUM('IN_APP','EMAIL') NOT NULL,
  delivery_status ENUM('PENDING','SENT','FAILED') NOT NULL DEFAULT 'PENDING',
  attempts        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  read_at         DATETIME(3) NULL,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  sent_at             DATETIME(3) NULL,
  provider_message_id VARCHAR(128) NULL,
  last_error          VARCHAR(255) NULL,
  PRIMARY KEY (notification_id),
  KEY ix_not_user (user_id, channel, read_at, created_at),
  KEY ix_not_delivery (channel, delivery_status, created_at),
  CONSTRAINT fk_not_user FOREIGN KEY (user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_not_request FOREIGN KEY (request_id) REFERENCES clearance_request (request_id),
  CONSTRAINT fk_not_task FOREIGN KEY (task_id) REFERENCES clearance_task (task_id)
) ENGINE=InnoDB;

CREATE TABLE email_delivery_log (
  email_log_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id             BIGINT UNSIGNED NULL,
  notification_id     BIGINT UNSIGNED NULL,
  email_type          VARCHAR(64)  NOT NULL,
  recipient_email     VARCHAR(160) NOT NULL,
  subject             VARCHAR(255) NOT NULL,
  status              ENUM('SENT','FAILED','SKIPPED_SUPPRESSED','QUEUED_LIMIT') NOT NULL,
  provider_message_id VARCHAR(128) NULL,
  error_code          VARCHAR(64)  NULL,
  error_message       VARCHAR(255) NULL,
  attempts            TINYINT UNSIGNED NOT NULL DEFAULT 1,
  idempotency_key     VARCHAR(128) NULL,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (email_log_id),
  KEY ix_edl_user_created (user_id, created_at),
  KEY ix_edl_status_created (status, created_at),
  KEY ix_edl_idempotency (idempotency_key),
  CONSTRAINT fk_edl_user FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE=InnoDB;

CREATE TABLE resend_webhook_event (
  webhook_event_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  svix_id             VARCHAR(128) NOT NULL,
  event_type          VARCHAR(64)  NOT NULL,
  provider_message_id VARCHAR(128) NULL,
  updated_users       INT UNSIGNED NOT NULL DEFAULT 0,
  unmatched_count     INT UNSIGNED NOT NULL DEFAULT 0,
  received_at         DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (webhook_event_id),
  UNIQUE KEY uq_rwe_svix_id (svix_id),
  KEY ix_rwe_received (received_at)
) ENGINE=InnoDB;

CREATE TABLE announcement (
  announcement_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  scope             ENUM('UNIVERSITY','COLLEGE') NOT NULL,
  college_id        BIGINT UNSIGNED NULL,
  category          ENUM('NOTICE','DEADLINE') NOT NULL DEFAULT 'NOTICE',
  audience_students TINYINT(1) NOT NULL DEFAULT 1,
  audience_staff    TINYINT(1) NOT NULL DEFAULT 1,
  status            ENUM('DRAFT','SCHEDULED','PUBLISHED','UNPUBLISHED') NOT NULL DEFAULT 'DRAFT',
  publish_at        DATETIME(3) NULL,
  edited_at         DATETIME(3) NULL,
  is_pinned         TINYINT(1) NOT NULL DEFAULT 0,
  published_by      BIGINT UNSIGNED NOT NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (announcement_id),
  KEY ix_ann_list (status, scope, college_id, publish_at),
  CONSTRAINT fk_ann_college FOREIGN KEY (college_id) REFERENCES college (college_id),
  CONSTRAINT fk_ann_user FOREIGN KEY (published_by) REFERENCES user_account (user_id),
  CONSTRAINT ck_ann_scope CHECK (
    (scope = 'UNIVERSITY' AND college_id IS NULL) OR (scope = 'COLLEGE' AND college_id IS NOT NULL))
) ENGINE=InnoDB;

CREATE TABLE announcement_text (
  announcement_id BIGINT UNSIGNED NOT NULL,
  language        CHAR(2) NOT NULL,                    -- pilot writes 'en' only; missing languages fall back to English
  title           VARCHAR(200) NOT NULL,
  body            TEXT NOT NULL,
  PRIMARY KEY (announcement_id, language),
  CONSTRAINT fk_at_ann FOREIGN KEY (announcement_id) REFERENCES announcement (announcement_id),
  CONSTRAINT ck_at_lang CHECK (language IN ('en','am','om'))
) ENGINE=InnoDB;

CREATE TABLE announcement_read (
  announcement_id BIGINT UNSIGNED NOT NULL,
  user_id         BIGINT UNSIGNED NOT NULL,
  read_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (announcement_id, user_id),
  CONSTRAINT fk_ar_ann FOREIGN KEY (announcement_id) REFERENCES announcement (announcement_id),
  CONSTRAINT fk_ar_user FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE=InnoDB;

-- =====================================================================
-- 9. AUDIT, VIEW LOG, CONFIGURATION
-- =====================================================================
-- Append-only (BR-067, BR-068, FR-112); triggers below refuse UPDATE and DELETE.
CREATE TABLE audit_log (
  audit_id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  audit_ref          VARCHAR(20) NOT NULL,             -- AUD-YYYY-NNNNNN
  occurred_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actor_id           BIGINT UNSIGNED NULL,             -- NULL = system
  actor_role_code    VARCHAR(60) NULL,                 -- role id in force at the time
  actor_title        VARCHAR(160) NULL,                -- display title in force at the time (FR-120)
  college_id         BIGINT UNSIGNED NULL,
  action             VARCHAR(60) NOT NULL,             -- e.g. TASK_APPROVED, ROLE_ASSIGNED, WORKFLOW_PUBLISHED
  entity_type        VARCHAR(40) NOT NULL,
  entity_id          BIGINT UNSIGNED NULL,
  request_id         BIGINT UNSIGNED NULL,
  detail             JSON NULL,
  PRIMARY KEY (audit_id),
  UNIQUE KEY uq_audit_ref (audit_ref),
  KEY ix_audit_time (occurred_at),
  KEY ix_audit_college (college_id, occurred_at),
  KEY ix_audit_request (request_id),
  KEY ix_audit_actor (actor_id, occurred_at),
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_audit_college FOREIGN KEY (college_id) REFERENCES college (college_id)
) ENGINE=InnoDB;

-- Atomic per-year audit_ref sequence counter (prevents MAX+1 collisions under concurrent writes)
CREATE TABLE audit_counter (
  ref_year    SMALLINT UNSIGNED NOT NULL,
  last_serial INT UNSIGNED      NOT NULL DEFAULT 0,
  PRIMARY KEY (ref_year)
) ENGINE=InnoDB;

-- Every view of a student photo, identity data or receipt (FR-113, BR-048). Append-only.
CREATE TABLE record_view_log (
  view_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  viewer_id  BIGINT UNSIGNED NOT NULL,
  request_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  item       ENUM('STUDENT_PHOTO','IDENTITY_DATA','POLICE_RECEIPT','PAYMENT_RECEIPT') NOT NULL,
  file_id    BIGINT UNSIGNED NULL,
  viewed_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (view_id),
  KEY ix_rvl_viewer (viewer_id, viewed_at),
  CONSTRAINT fk_rvl_viewer FOREIGN KEY (viewer_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_rvl_request FOREIGN KEY (request_id) REFERENCES clearance_request (request_id),
  CONSTRAINT fk_rvl_student FOREIGN KEY (student_id) REFERENCES student_profile (user_id),
  CONSTRAINT fk_rvl_file FOREIGN KEY (file_id) REFERENCES uploaded_file (file_id)
) ENGINE=InnoDB;

-- Settings as data. Keys documented in 05_PROJECT_STRUCTURE.md (config key table).
-- Resolution order for a key: OFFICE_TYPE or COLLEGE row, then PLATFORM row.
CREATE TABLE system_configuration (
  config_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  config_key     VARCHAR(80) NOT NULL,
  scope_type     ENUM('PLATFORM','COLLEGE','OFFICE_TYPE') NOT NULL DEFAULT 'PLATFORM',
  college_id     BIGINT UNSIGNED NULL,
  office_type_id BIGINT UNSIGNED NULL,
  value_json     JSON NOT NULL,
  updated_by     BIGINT UNSIGNED NULL,
  updated_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  scope_key      VARCHAR(120) GENERATED ALWAYS AS
                 (CONCAT(config_key, '|', scope_type, '|', IFNULL(college_id, 0), '|', IFNULL(office_type_id, 0))) STORED,
  PRIMARY KEY (config_id),
  UNIQUE KEY uq_config_scope (scope_key),
  CONSTRAINT fk_sc_college FOREIGN KEY (college_id) REFERENCES college (college_id),
  CONSTRAINT fk_sc_ot FOREIGN KEY (office_type_id) REFERENCES office_type (office_type_id),
  CONSTRAINT fk_sc_user FOREIGN KEY (updated_by) REFERENCES user_account (user_id),
  CONSTRAINT ck_sc_scope CHECK (
    (scope_type = 'PLATFORM' AND college_id IS NULL AND office_type_id IS NULL) OR
    (scope_type = 'COLLEGE' AND college_id IS NOT NULL AND office_type_id IS NULL) OR
    (scope_type = 'OFFICE_TYPE' AND office_type_id IS NOT NULL AND college_id IS NULL))
) ENGINE=InnoDB;

-- =====================================================================
-- 10. LATE FOREIGN KEYS (circular references)
-- =====================================================================
ALTER TABLE user_account
  ADD CONSTRAINT fk_user_photo FOREIGN KEY (photo_file_id) REFERENCES uploaded_file (file_id);
ALTER TABLE clearance_request
  ADD CONSTRAINT fk_req_current_task FOREIGN KEY (current_task_id) REFERENCES clearance_task (task_id);
ALTER TABLE office
  ADD CONSTRAINT fk_office_creator FOREIGN KEY (created_by) REFERENCES user_account (user_id);
ALTER TABLE role_assignment
  ADD CONSTRAINT fk_ra_creator FOREIGN KEY (created_by) REFERENCES user_account (user_id);
ALTER TABLE role_title
  ADD CONSTRAINT fk_rt_user FOREIGN KEY (updated_by) REFERENCES user_account (user_id);
ALTER TABLE workflow_definition
  ADD CONSTRAINT fk_wd_creator FOREIGN KEY (created_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_wd_publisher FOREIGN KEY (published_by) REFERENCES user_account (user_id);

-- =====================================================================
-- 11. TRIGGERS: rules the database refuses to break
-- =====================================================================
DELIMITER $$

-- 11.1 Append-only tables (BR-033, BR-067, BR-068, FR-112)
CREATE TRIGGER trg_audit_log_bu BEFORE UPDATE ON audit_log FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only'; END$$
CREATE TRIGGER trg_audit_log_bd BEFORE DELETE ON audit_log FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only'; END$$

CREATE TRIGGER trg_approval_decision_bu BEFORE UPDATE ON approval_decision FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'approval_decision is append-only'; END$$
CREATE TRIGGER trg_approval_decision_bd BEFORE DELETE ON approval_decision FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'approval_decision is append-only'; END$$

CREATE TRIGGER trg_request_history_bu BEFORE UPDATE ON request_history FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'request_history is append-only'; END$$
CREATE TRIGGER trg_request_history_bd BEFORE DELETE ON request_history FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'request_history is append-only'; END$$

CREATE TRIGGER trg_task_escalation_bu BEFORE UPDATE ON task_escalation FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'task_escalation is append-only'; END$$
CREATE TRIGGER trg_task_escalation_bd BEFORE DELETE ON task_escalation FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'task_escalation is append-only'; END$$

CREATE TRIGGER trg_payment_verification_bu BEFORE UPDATE ON payment_verification FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payment_verification is append-only'; END$$
CREATE TRIGGER trg_payment_verification_bd BEFORE DELETE ON payment_verification FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'payment_verification is append-only'; END$$

CREATE TRIGGER trg_record_view_log_bu BEFORE UPDATE ON record_view_log FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'record_view_log is append-only'; END$$
CREATE TRIGGER trg_record_view_log_bd BEFORE DELETE ON record_view_log FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'record_view_log is append-only'; END$$

-- Submitted versions are immutable; only the working draft (kind DRAFT) may change.
CREATE TRIGGER trg_request_version_bu BEFORE UPDATE ON request_version FOR EACH ROW
BEGIN
  IF OLD.kind <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'submitted request versions are immutable';
  END IF;
END$$
CREATE TRIGGER trg_request_version_bd BEFORE DELETE ON request_version FOR EACH ROW
BEGIN
  IF OLD.kind <> 'DRAFT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'submitted request versions are immutable';
  END IF;
END$$

-- 11.2 Supervisors never decide (BR-007, FR-017): the decider must hold an ACTIVE
--      approving role assigned to the task's own office (Kennedy staff are assigned to the Kennedy office).
CREATE TRIGGER trg_approval_decision_bi BEFORE INSERT ON approval_decision FOR EACH ROW
BEGIN
  DECLARE v_ok INT DEFAULT 0;
  SELECT COUNT(*) INTO v_ok
    FROM clearance_task t
    JOIN role_assignment ra ON ra.office_id = t.office_id
    JOIN role r ON r.role_id = ra.role_id
   WHERE t.task_id = NEW.task_id
     AND ra.user_id = NEW.decided_by
     AND ra.status = 'ACTIVE'
     AND r.is_approving = 1
     AND ra.valid_from <= CURDATE()
     AND (ra.valid_until IS NULL OR ra.valid_until >= CURDATE());
  IF v_ok = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'BR-007: only an active approving role of the task office may decide';
  END IF;
END$$

-- 11.3 Payment verification office rule (BR-045): police fee by Campus Police only,
--      ID replacement fee by the Registrar Office only.
CREATE TRIGGER trg_payment_verification_bi BEFORE INSERT ON payment_verification FOR EACH ROW
BEGIN
  DECLARE v_expected BIGINT UNSIGNED;
  DECLARE v_actual   BIGINT UNSIGNED;
  SELECT pt.verify_office_type_id INTO v_expected
    FROM payment_record p JOIN payment_type pt ON pt.payment_type_id = p.payment_type_id
   WHERE p.payment_id = NEW.payment_id;
  SELECT o.office_type_id INTO v_actual FROM office o WHERE o.office_id = NEW.office_id;
  IF v_expected IS NULL OR v_actual IS NULL OR v_expected <> v_actual THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'BR-045: this payment is verified by a different office type';
  END IF;
END$$

-- 11.4 Role combination rules: one active College Administrator per college (FR-010);
--      a College Administrator is never also a Registrar Officer (FR-042).
--      The API repeats these checks on UPDATE (status or dates changed).
CREATE TRIGGER trg_role_assignment_bi BEFORE INSERT ON role_assignment FOR EACH ROW
BEGIN
  DECLARE v_code VARCHAR(60);
  DECLARE v_n INT DEFAULT 0;
  SELECT role_code INTO v_code FROM role WHERE role_id = NEW.role_id;
  IF NEW.status = 'ACTIVE' THEN
    IF v_code = 'ROLE_COLLEGE_ADMIN' THEN
      SELECT COUNT(*) INTO v_n
        FROM role_assignment ra JOIN role r ON r.role_id = ra.role_id
       WHERE ra.user_id = NEW.user_id AND ra.status = 'ACTIVE' AND r.role_code = 'ROLE_REGISTRAR_OFFICER';
      IF v_n > 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FR-042: College Administrator and Registrar Officer cannot be combined';
      END IF;
      SELECT COUNT(*) INTO v_n
        FROM role_assignment ra JOIN role r ON r.role_id = ra.role_id
       WHERE ra.college_id = NEW.college_id AND ra.status = 'ACTIVE' AND r.role_code = 'ROLE_COLLEGE_ADMIN'
         AND (ra.valid_until IS NULL OR ra.valid_until >= CURDATE());
      IF v_n > 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FR-010: this college already has an active College Administrator';
      END IF;
    ELSEIF v_code = 'ROLE_REGISTRAR_OFFICER' THEN
      SELECT COUNT(*) INTO v_n
        FROM role_assignment ra JOIN role r ON r.role_id = ra.role_id
       WHERE ra.user_id = NEW.user_id AND ra.status = 'ACTIVE' AND r.role_code = 'ROLE_COLLEGE_ADMIN';
      IF v_n > 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'FR-042: College Administrator and Registrar Officer cannot be combined';
      END IF;
    END IF;
  END IF;
END$$

DELIMITER ;

-- =====================================================================
-- 12. VIEWS used by guards and queues
-- =====================================================================
CREATE VIEW v_active_role_assignment AS
SELECT ra.assignment_id, ra.user_id, r.role_code, r.is_approving, ra.scope_type,
       ra.college_id, ra.office_id, ra.valid_from, ra.valid_until
  FROM role_assignment ra
  JOIN role r ON r.role_id = ra.role_id
  JOIN user_account u ON u.user_id = ra.user_id
 WHERE ra.status = 'ACTIVE'
   AND u.status = 'ACTIVE'
   AND ra.valid_from <= CURDATE()
   AND (ra.valid_until IS NULL OR ra.valid_until >= CURDATE());

-- =====================================================================
-- 13. REFERENCE DATA (vocabulary the engine and guards need; not demo data)
--     Demo data lives in 08_SEED_DATA_AND_DEMO_SCRIPT.md.
-- =====================================================================
INSERT INTO role (role_code, default_title, is_approving, is_pilot) VALUES
 ('ROLE_STUDENT',                          'Student', 0, 1),
 ('ROLE_DEPARTMENT_OFFICER',               'Department Officer', 1, 1),
 ('ROLE_FACULTY_ADVISOR',                  'Faculty Advisor', 1, 1),
 ('ROLE_ASSOCIATE_DEAN',                   'Faculty Associate Dean (Graduate Studies and Research)', 1, 1),
 ('ROLE_LIBRARY_OFFICER',                  'Library Officer', 1, 1),
 ('ROLE_DEAN_OF_STUDENTS_OFFICER',         'Dean of Students Officer', 1, 1),
 ('ROLE_STUDENT_SERVICES_OFFICER',         'Student Services Officer', 1, 1),
 ('ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER', 'Student Business Affairs Officer', 1, 1),
 ('ROLE_FINANCE_OFFICER',                  'Finance Officer', 1, 1),
 ('ROLE_BOOKSTORE_OFFICER',                'Bookstore Officer', 1, 1),
 ('ROLE_PROPERTY_OFFICER',                 'Property and Stores Officer', 1, 1),
 ('ROLE_CAMPUS_POLICE_OFFICER',            'Campus Police Officer', 1, 1),
 ('ROLE_REGISTRAR_OFFICER',                'Registrar Officer', 1, 1),
 ('ROLE_COLLEGE_ADMIN',                    'College Administrator', 0, 1),
 ('ROLE_SYSTEM_ADMIN',                     'System Administrator', 0, 1),
 ('ROLE_KENNEDY_LIBRARY_ADMIN',            'Kennedy Library Administrator', 0, 0),
 ('ROLE_CENTRAL_RECORDS',                  '6 Kilo Main Registrar', 0, 0);

INSERT INTO office_type (type_code, default_title_en, default_role_id, is_department_scoped)
SELECT t.code, t.title, r.role_id, t.dept
  FROM (
    SELECT 'DEPARTMENT' code, 'Department Office' title, 'ROLE_DEPARTMENT_OFFICER' rc, 1 dept UNION ALL
    SELECT 'FACULTY_ADVISOR', 'Faculty Advisor', 'ROLE_FACULTY_ADVISOR', 0 UNION ALL
    SELECT 'ASSOCIATE_DEAN', 'Faculty Associate Dean (Graduate Studies and Research)', 'ROLE_ASSOCIATE_DEAN', 0 UNION ALL
    SELECT 'LIBRARY', 'Library Office', 'ROLE_LIBRARY_OFFICER', 0 UNION ALL
    SELECT 'DEAN_OF_STUDENTS', 'Dean of Students Office', 'ROLE_DEAN_OF_STUDENTS_OFFICER', 0 UNION ALL
    SELECT 'STUDENT_SERVICES', 'Student Services', 'ROLE_STUDENT_SERVICES_OFFICER', 0 UNION ALL
    SELECT 'STUDENT_BUSINESS_AFFAIRS', 'Student Business Affairs', 'ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER', 0 UNION ALL
    SELECT 'FINANCIAL_SERVICES', 'Financial Services', 'ROLE_FINANCE_OFFICER', 0 UNION ALL
    SELECT 'FINANCIAL_INFORMATION_CENTER', 'Financial Information Center', 'ROLE_FINANCE_OFFICER', 0 UNION ALL
    SELECT 'BOOKSTORE', 'University and College Bookstore', 'ROLE_BOOKSTORE_OFFICER', 0 UNION ALL
    SELECT 'PROPERTY_STORES', 'Property and Stores', 'ROLE_PROPERTY_OFFICER', 0 UNION ALL
    SELECT 'CAMPUS_POLICE', 'Campus Police', 'ROLE_CAMPUS_POLICE_OFFICER', 0 UNION ALL
    SELECT 'REGISTRAR', 'Registrar Office', 'ROLE_REGISTRAR_OFFICER', 0
  ) t JOIN role r ON r.role_code = t.rc;

INSERT INTO permission (permission_code, description, is_pilot) VALUES
 ('SUBMIT_REQUEST',                  'Create, save, submit, cancel and correct own clearance requests', 1),
 ('VIEW_OWN_REQUESTS',               'View own requests, status and Completion Record', 1),
 ('VIEW_TASK_QUEUE',                 'See the task queue of the assigned office', 1),
 ('APPROVE_RETURN_TASK',             'Approve or return an assigned office task', 1),
 ('VERIFY_PAYMENT_1',                'Verify the Woreda/Sub-city police receipt (Campus Police only)', 1),
 ('VERIFY_PAYMENT_2',                'Verify the ID replacement fee evidence (Registrar Office only)', 1),
 ('VIEW_STUDENT_PHOTO',              'Open a student photo or identity data (every view is logged)', 1),
 ('MONITOR_COLLEGE_REQUESTS',        'Monitor all requests of the own college', 1),
 ('REASSIGN_TASK',                   'Reassign a task to another officer of the same office', 1),
 ('SEND_REMINDER',                   'Send a reminder to an office', 1),
 ('MANAGE_OFFICES_OFFICERS',         'Create, edit and deactivate offices and officer accounts of the own college', 1),
 ('MANAGE_COLLEGE_SETTINGS',         'Edit permitted college labels and the Lost ID fee of the own college', 1),
 ('VIEW_COMPLETED_RECORDS',          'Search and open completed records of the own college', 1),
 ('MARK_RECORD_FILED',               'Mark a completed record as filed (no effect on status)', 1),
 ('READ_AUDIT_COLLEGE',              'Read the audit log of the own college', 1),
 ('READ_AUDIT_GLOBAL',               'Read the audit log of all colleges', 1),
 ('PUBLISH_ANNOUNCEMENT_COLLEGE',    'Publish announcements for the own college', 1),
 ('PUBLISH_ANNOUNCEMENT_UNIVERSITY', 'Publish university-wide announcements', 1),
 ('MANAGE_COLLEGES',                 'Register colleges and create College Administrators', 1),
 ('MANAGE_ROLE_ASSIGNMENTS',         'Assign roles, scopes and validity dates; deactivate accounts', 1),
 ('MANAGE_DISPLAY_TITLES',           'Edit global display-title templates', 1),
 ('MANAGE_WORKFLOWS',                'Edit and publish workflow versions and cross-college scope rules', 1),
 ('MANAGE_PLATFORM_SETTINGS',        'Edit platform settings, deadlines and reminder times', 1),
 ('IMPORT_DATA',                     'Import colleges, programs, departments and students', 1),
 ('MONITOR_AGGREGATES',              'Read platform aggregates (never request content)', 1),
 ('MANAGE_ROLES_PERMISSIONS',        'View and edit permissions assigned to each role', 1),
 ('MANAGE_ACADEMIC_STRUCTURE',       'Manage colleges, schools, departments, and programs', 1),
 ('MANAGE_PROPOSALS',                'Review and decide college proposals and student reports', 1),
 ('MANAGE_KNOWLEDGE_BASE',           'Upload, approve, and manage clearance assistant knowledge documents', 1),
 ('SUBMIT_PROPOSALS',                'Submit proposals and student reports to the System Administrator', 1),
 ('USE_AI_ASSISTANT',                'Ask questions using the Clearance Assistant', 1),
 ('TRANSFER_RECORDS',                'Transfer eligible undergraduate records to central records', 0),
 ('ACKNOWLEDGE_TRANSFER',            'Acknowledge or return an incoming transfer', 0),
 ('SEARCH_ARCHIVE',                  'Search and open the central archive', 0),
 ('MANAGE_KENNEDY_STAFF',            'Manage Kennedy Library staff and queue', 0);

-- Role to permission matrix defaults.
INSERT INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM role r JOIN permission p
 WHERE (r.role_code = 'ROLE_STUDENT' AND p.permission_code IN ('SUBMIT_REQUEST','VIEW_OWN_REQUESTS','USE_AI_ASSISTANT'))
    OR (r.is_approving = 1 AND p.permission_code IN ('VIEW_TASK_QUEUE','APPROVE_RETURN_TASK'))
    OR (r.role_code = 'ROLE_CAMPUS_POLICE_OFFICER' AND p.permission_code IN ('VERIFY_PAYMENT_1','VIEW_STUDENT_PHOTO'))
    OR (r.role_code = 'ROLE_REGISTRAR_OFFICER' AND p.permission_code IN ('VERIFY_PAYMENT_2','VIEW_COMPLETED_RECORDS'))
    OR (r.role_code = 'ROLE_COLLEGE_ADMIN' AND p.permission_code IN
        ('MONITOR_COLLEGE_REQUESTS','REASSIGN_TASK','SEND_REMINDER','MANAGE_OFFICES_OFFICERS','MANAGE_COLLEGE_SETTINGS',
         'VIEW_COMPLETED_RECORDS','MARK_RECORD_FILED','PUBLISH_ANNOUNCEMENT_COLLEGE','SUBMIT_PROPOSALS','TRANSFER_RECORDS'))
    OR (r.role_code = 'ROLE_SYSTEM_ADMIN' AND p.permission_code IN
        ('MANAGE_COLLEGES','MANAGE_ACADEMIC_STRUCTURE','MANAGE_ROLE_ASSIGNMENTS','MANAGE_ROLES_PERMISSIONS',
         'MANAGE_DISPLAY_TITLES','MANAGE_WORKFLOWS','MANAGE_PLATFORM_SETTINGS','IMPORT_DATA','MANAGE_PROPOSALS',
         'MANAGE_KNOWLEDGE_BASE','READ_AUDIT_GLOBAL','PUBLISH_ANNOUNCEMENT_UNIVERSITY','MONITOR_AGGREGATES'))
    OR (r.role_code = 'ROLE_KENNEDY_LIBRARY_ADMIN' AND p.permission_code = 'MANAGE_KENNEDY_STAFF')
    OR (r.role_code = 'ROLE_CENTRAL_RECORDS' AND p.permission_code IN ('ACKNOWLEDGE_TRANSFER','SEARCH_ARCHIVE'));

-- Legal status changes (engine reads these; anything not listed is refused).
INSERT INTO workflow_transition (entity_type, from_status, action, to_status, actor_kind) VALUES
 ('REQUEST','DRAFT',     'SUBMIT',   'IN_REVIEW', 'STUDENT'),
 ('REQUEST','DRAFT',     'CANCEL',   'CANCELLED', 'STUDENT'),
 ('REQUEST','IN_REVIEW', 'RETURN',   'RETURNED',  'SYSTEM'),
 ('REQUEST','RETURNED',  'RESUBMIT', 'IN_REVIEW', 'STUDENT'),
 ('REQUEST','IN_REVIEW', 'COMPLETE', 'COMPLETED', 'SYSTEM'),
 ('REQUEST','IN_REVIEW', 'CANCEL',   'CANCELLED', 'STUDENT'),   -- only while no office has decided
 ('TASK','WAITING',      'ACTIVATE', 'PENDING',   'SYSTEM'),
 ('TASK','WAITING',      'SKIP',     'SKIPPED',   'SYSTEM'),
 ('TASK','PENDING',      'APPROVE',  'APPROVED',  'OFFICER'),
 ('TASK','PENDING',      'RETURN',   'RETURNED',  'OFFICER'),
 ('TASK','RETURNED',     'RESUBMIT', 'PENDING',   'STUDENT'),
 ('TASK','WAITING',      'CANCEL',   'CANCELLED', 'STUDENT'),
 ('TASK','PENDING',      'CANCEL',   'CANCELLED', 'STUDENT'),
 ('PAYMENT','AWAITING_EVIDENCE','SUBMIT_EVIDENCE','SUBMITTED','STUDENT'),
 ('PAYMENT','SUBMITTED', 'VERIFY',   'VERIFIED',  'OFFICER'),
 ('PAYMENT','SUBMITTED', 'RETURN',   'RETURNED',  'OFFICER'),
 ('PAYMENT','RETURNED',  'SUBMIT_EVIDENCE','SUBMITTED','STUDENT');

-- Platform configuration defaults (values are editable; fees and accounts are NOT here, see 08).
INSERT INTO system_configuration (config_key, scope_type, value_json) VALUES
 ('session.inactivity_minutes',   'PLATFORM', JSON_OBJECT('value', 30)),                 -- BR-003
 ('upload.allowed_mime',          'PLATFORM', JSON_ARRAY('image/jpeg','image/png','application/pdf')),
 ('upload.max_mb',                'PLATFORM', JSON_OBJECT('value', 5)),                  -- BR-025, FR-099
 ('notify.email_target_minutes',  'PLATFORM', JSON_OBJECT('value', 5)),                  -- BR-065
 ('notify.email_retry_limit',     'PLATFORM', JSON_OBJECT('value', 3)),                  -- BR-066
 ('calendar.show_ethiopian_label','PLATFORM', JSON_OBJECT('value', false)),              -- FR-012
 ('pdf.template_version',         'PLATFORM', JSON_OBJECT('value', 'v1')),
 ('reminder.after_days',          'PLATFORM', JSON_OBJECT('value', 2)),
 ('reminder.overdue_after_days',  'PLATFORM', JSON_OBJECT('value', 3));

INSERT INTO system_configuration (config_key, scope_type, office_type_id, value_json)
SELECT 'reminder.after_days', 'OFFICE_TYPE', office_type_id, JSON_OBJECT('value', 3)
  FROM office_type WHERE type_code IN ('FINANCIAL_SERVICES','FINANCIAL_INFORMATION_CENTER');
INSERT INTO system_configuration (config_key, scope_type, office_type_id, value_json)
SELECT 'reminder.overdue_after_days', 'OFFICE_TYPE', office_type_id, JSON_OBJECT('value', 5)
  FROM office_type WHERE type_code IN ('FINANCIAL_SERVICES','FINANCIAL_INFORMATION_CENTER');

-- Config keys read later by the app (set in 08 seed or on the settings screens):
--   calendar.active_year                PLATFORM  {"value":2026}            (SA-16)
--   calendar.active_semester_label      PLATFORM  {"value":"Semester II"}   (display only; student semester comes from the record)
--   deadline.withdrawal_date            PLATFORM  {"value":"YYYY-MM-DD"}   (SA-16)
--   lost_id.fee_amount                  PLATFORM or COLLEGE {"value":200}   (Registrar ID replacement fee, digital, configurable; BR-047; DC-05)
--   lost_id.payment_account             PLATFORM or COLLEGE {"value":"Bank, account no."} (to confirm)
--   lost_id.payment_instructions_en     PLATFORM or COLLEGE {"value":"..."}
--   lost_id.police_fee_hint             PLATFORM {"value":"300 ETB (cash, configurable; BR-047)"}
--   label.college_admin_title / label.registrar_title: handled by role_title, not here

-- =====================================================================
-- 14. AI CLEARANCE ASSISTANT AND KNOWLEDGE BASE (FR-126 to FR-135, BR-072 to BR-077)
--     Mirrors docs/001_chatbot_knowledge_base.sql. No vector/chunk tables
--     (Gemini File Search owns chunking & retrieval); no student/clearance
--     data is ever sent to Gemini or uploaded to File Search (BR-074, BR-075).
-- =====================================================================
CREATE TABLE stored_file_blob (
  file_id     BIGINT UNSIGNED NOT NULL,
  content     LONGBLOB NOT NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (file_id),
  CONSTRAINT fk_sfb_file FOREIGN KEY (file_id) REFERENCES uploaded_file (file_id)
) ENGINE=InnoDB;

CREATE TABLE knowledge_document (
  document_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title              VARCHAR(200) NOT NULL,
  category           ENUM('POLICY','PROCEDURE','FORM_GUIDE','FAQ','DEPARTMENT_GUIDE','OTHER') NOT NULL,
  department_label   VARCHAR(120) NULL,
  description        VARCHAR(500) NULL,
  language           CHAR(2) NOT NULL DEFAULT 'en',
  status             ENUM('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
  current_version_id BIGINT UNSIGNED NULL,
  created_by         BIGINT UNSIGNED NOT NULL,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  archived_by        BIGINT UNSIGNED NULL,
  archived_at        DATETIME(3) NULL,
  active_title_key   VARCHAR(200) GENERATED ALWAYS AS (IF(status = 'ACTIVE', title, NULL)) STORED,
  PRIMARY KEY (document_id),
  UNIQUE KEY uq_kd_active_title (active_title_key),
  KEY ix_kd_status_category (status, category),
  CONSTRAINT fk_kd_creator  FOREIGN KEY (created_by)  REFERENCES user_account (user_id),
  CONSTRAINT fk_kd_archiver FOREIGN KEY (archived_by) REFERENCES user_account (user_id),
  CONSTRAINT ck_kd_language CHECK (language IN ('en','am','om'))
) ENGINE=InnoDB;

CREATE TABLE knowledge_document_version (
  version_id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  document_id           BIGINT UNSIGNED NOT NULL,
  version_no            INT UNSIGNED NOT NULL,
  original_file_id      BIGINT UNSIGNED NOT NULL,
  display_name          VARCHAR(200) NOT NULL,
  mime_type             VARCHAR(100) NOT NULL,
  size_bytes            INT UNSIGNED NOT NULL,
  checksum_sha256       CHAR(64) NOT NULL,
  change_note           VARCHAR(500) NULL,
  approval_status       ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  approval_reference    VARCHAR(200) NULL,
  approved_by           BIGINT UNSIGNED NULL,
  approved_at           DATETIME(3) NULL,
  rejected_reason       VARCHAR(500) NULL,
  indexing_status       ENUM('UPLOADED','PROCESSING','INDEXED','FAILED','ARCHIVED') NOT NULL DEFAULT 'UPLOADED',
  gemini_store_name     VARCHAR(200) NULL,
  gemini_document_name  VARCHAR(300) NULL,
  gemini_operation_name VARCHAR(300) NULL,
  indexing_attempts     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  indexing_error        VARCHAR(500) NULL,
  indexing_started_at   DATETIME(3) NULL,
  last_attempt_at       DATETIME(3) NULL,
  indexed_at            DATETIME(3) NULL,
  archived_at           DATETIME(3) NULL,
  created_by            BIGINT UNSIGNED NOT NULL,
  created_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (version_id),
  UNIQUE KEY uq_kdv_version  (document_id, version_no),
  UNIQUE KEY uq_kdv_checksum (document_id, checksum_sha256),
  KEY ix_kdv_queue (approval_status, indexing_status, last_attempt_at),
  KEY ix_kdv_gemini_doc (gemini_document_name),
  CONSTRAINT fk_kdv_document FOREIGN KEY (document_id)      REFERENCES knowledge_document (document_id),
  CONSTRAINT fk_kdv_file     FOREIGN KEY (original_file_id) REFERENCES uploaded_file (file_id),
  CONSTRAINT fk_kdv_approver FOREIGN KEY (approved_by)      REFERENCES user_account (user_id),
  CONSTRAINT fk_kdv_creator  FOREIGN KEY (created_by)       REFERENCES user_account (user_id),
  CONSTRAINT ck_kdv_approved CHECK (approval_status <> 'APPROVED' OR
      (approval_reference IS NOT NULL AND CHAR_LENGTH(TRIM(approval_reference)) >= 3 AND approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  CONSTRAINT ck_kdv_rejected CHECK (approval_status <> 'REJECTED' OR
      (rejected_reason IS NOT NULL AND CHAR_LENGTH(TRIM(rejected_reason)) > 0)),
  CONSTRAINT ck_kdv_indexed  CHECK (indexing_status <> 'INDEXED' OR
      (approval_status = 'APPROVED' AND gemini_document_name IS NOT NULL AND indexed_at IS NOT NULL))
) ENGINE=InnoDB;

ALTER TABLE knowledge_document
  ADD CONSTRAINT fk_kd_current_version FOREIGN KEY (current_version_id) REFERENCES knowledge_document_version (version_id);

CREATE TABLE chat_conversation (
  conversation_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id         BIGINT UNSIGNED NOT NULL,
  title           VARCHAR(160) NOT NULL,
  status          ENUM('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
  message_count   INT UNSIGNED NOT NULL DEFAULT 0,
  last_message_at DATETIME(3) NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  archived_at     DATETIME(3) NULL,
  PRIMARY KEY (conversation_id),
  KEY ix_cc_user (user_id, status, last_message_at),
  CONSTRAINT fk_cc_user FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE=InnoDB;

CREATE TABLE chat_usage_log (
  usage_id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id               BIGINT UNSIGNED NULL,
  kind                  ENUM('CHAT','INDEXING','STORE_ADMIN') NOT NULL,
  requested_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  request_date          DATE GENERATED ALWAYS AS (DATE(requested_at)) STORED,
  model                 VARCHAR(80) NULL,
  provider_calls        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  input_tokens          INT UNSIGNED NULL,
  output_tokens         INT UNSIGNED NULL,
  total_tokens          INT UNSIGNED NULL,
  latency_ms            INT UNSIGNED NULL,
  outcome               ENUM('OK','NO_SUPPORT','STATUS_REDIRECT','QUOTA_STUDENT','QUOTA_GLOBAL','RATE_LIMITED','PROVIDER_QUOTA',
                             'PROVIDER_ERROR','TIMEOUT','BLOCKED','INVALID_INPUT','DISABLED','ERROR') NOT NULL,
  error_category        VARCHAR(40) NULL,
  provider_status       SMALLINT UNSIGNED NULL,
  used_file_search      TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (usage_id),
  KEY ix_cul_date (request_date, kind),
  KEY ix_cul_user_date (user_id, request_date),
  KEY idx_cul_requested_at (requested_at),
  CONSTRAINT fk_cul_user FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE=InnoDB;

-- Append-only (retention job only may purge). Holds no clearance record data (BR-074).
CREATE TABLE chat_message (
  message_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id BIGINT UNSIGNED NOT NULL,
  seq_no          INT UNSIGNED NOT NULL,
  role            ENUM('USER','ASSISTANT') NOT NULL,
  content         TEXT NOT NULL,
  intent          ENUM('GENERAL','DOCUMENT','STATUS_REDIRECT') NULL,
  outcome         ENUM('ANSWERED','NO_SUPPORT','STATUS_REDIRECT','UNAVAILABLE','BLOCKED') NULL,
  citations       JSON NULL,                           -- [{documentId, versionId, title, sourceReference}]
  usage_id        BIGINT UNSIGNED NULL,
  model           VARCHAR(80) NULL,
  prompt_version  VARCHAR(20) NULL,
  was_redacted    TINYINT(1) NOT NULL DEFAULT 0,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (message_id),
  UNIQUE KEY uq_cm_seq (conversation_id, seq_no),
  KEY ix_cm_conversation (conversation_id, created_at),
  CONSTRAINT fk_cm_conversation FOREIGN KEY (conversation_id) REFERENCES chat_conversation (conversation_id),
  CONSTRAINT fk_cm_usage        FOREIGN KEY (usage_id)        REFERENCES chat_usage_log (usage_id),
  CONSTRAINT ck_cm_role_outcome CHECK (
    (role = 'USER' AND outcome IS NULL) OR (role = 'ASSISTANT' AND outcome IS NOT NULL)),
  CONSTRAINT ck_cm_length CHECK (CHAR_LENGTH(content) BETWEEN 1 AND 8000)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS schema_migration (
  version     VARCHAR(40) NOT NULL,
  description VARCHAR(200) NOT NULL,
  applied_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (version)
) ENGINE=InnoDB;

DELIMITER $$
CREATE TRIGGER trg_chat_message_bu BEFORE UPDATE ON chat_message FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'chat_message is append-only'; END$$
CREATE TRIGGER trg_chat_message_bd BEFORE DELETE ON chat_message FOR EACH ROW
BEGIN
  IF @aau_chat_purge IS NULL OR @aau_chat_purge <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'chat_message is append-only (retention job only)';
  END IF;
END$$
CREATE TRIGGER trg_chat_conversation_bd BEFORE DELETE ON chat_conversation FOR EACH ROW
BEGIN
  IF @aau_chat_purge IS NULL OR @aau_chat_purge <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'chat_conversation deletion is reserved for the retention job';
  END IF;
END$$
CREATE TRIGGER trg_chat_usage_log_bu BEFORE UPDATE ON chat_usage_log FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'chat_usage_log is append-only'; END$$
CREATE TRIGGER trg_chat_usage_log_bd BEFORE DELETE ON chat_usage_log FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'chat_usage_log is append-only'; END$$
CREATE TRIGGER trg_kdv_bu BEFORE UPDATE ON knowledge_document_version FOR EACH ROW
BEGIN
  IF NOT (OLD.document_id <=> NEW.document_id) OR NOT (OLD.version_no <=> NEW.version_no)
     OR NOT (OLD.original_file_id <=> NEW.original_file_id) OR NOT (OLD.checksum_sha256 <=> NEW.checksum_sha256)
     OR NOT (OLD.size_bytes <=> NEW.size_bytes) OR NOT (OLD.mime_type <=> NEW.mime_type)
     OR NOT (OLD.created_by <=> NEW.created_by) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'knowledge document version identity is immutable';
  END IF;
  IF OLD.approval_status = 'APPROVED' AND NEW.approval_status <> 'APPROVED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'an approved version cannot be un-approved; archive it';
  END IF;
  IF OLD.approval_status = 'REJECTED' AND NEW.approval_status <> 'REJECTED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a rejected version stays rejected; upload a new version';
  END IF;
END$$
CREATE TRIGGER trg_kdv_bd BEFORE DELETE ON knowledge_document_version FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'knowledge versions are never deleted; archive instead'; END$$
CREATE TRIGGER trg_kd_bd BEFORE DELETE ON knowledge_document FOR EACH ROW
BEGIN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'knowledge documents are never deleted; archive instead'; END$$
DELIMITER ;

INSERT INTO permission (permission_code, description, is_pilot) VALUES
 ('USE_CHATBOT',                  'Use the AAU Clearance Assistant (students)', 1),
 ('MANAGE_KNOWLEDGE_DOCUMENTS',   'Upload, approve, version, archive and re-index official knowledge documents', 1),
 ('VIEW_CHATBOT_USAGE',           'Read chatbot usage, limits and knowledge indexing status (aggregates only)', 1);

INSERT INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id FROM role r JOIN permission p
 WHERE (r.role_code = 'ROLE_STUDENT' AND p.permission_code = 'USE_CHATBOT')
    OR (r.role_code = 'ROLE_SYSTEM_ADMIN' AND p.permission_code IN ('MANAGE_KNOWLEDGE_DOCUMENTS','VIEW_CHATBOT_USAGE'));

INSERT INTO system_configuration (config_key, scope_type, value_json) VALUES
 ('chatbot.enabled',                'PLATFORM', JSON_OBJECT('value', true)),
 ('chatbot.per_student_per_minute', 'PLATFORM', JSON_OBJECT('value', 3)),                -- configurable (to confirm; BR-076)
 ('chatbot.per_student_per_day',    'PLATFORM', JSON_OBJECT('value', 30)),               -- configurable (to confirm; BR-076)
 ('chatbot.global_per_minute',      'PLATFORM', JSON_OBJECT('value', 10)),
 ('chatbot.global_per_day',         'PLATFORM', JSON_OBJECT('value', 400)),
 ('chatbot.max_message_chars',      'PLATFORM', JSON_OBJECT('value', 1000)),
 ('chatbot.history_messages',       'PLATFORM', JSON_OBJECT('value', 12)),
 ('chatbot.retention_days',         'PLATFORM', JSON_OBJECT('value', 180)),              -- configurable (to confirm; BR-076)
 ('chatbot.disclaimer_en',          'PLATFORM', JSON_OBJECT('value', 'The assistant explains clearance procedures from approved AAU documents. It cannot approve or return requests, and it can make mistakes. Check important answers with the responsible office.')),
 ('knowledge.max_file_mb',          'PLATFORM', JSON_OBJECT('value', 20)),
 ('knowledge.allowed_mime',         'PLATFORM', JSON_ARRAY('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain','text/markdown')),
 ('knowledge.index_retry_limit',    'PLATFORM', JSON_OBJECT('value', 3));

INSERT INTO schema_migration (version, description) VALUES ('001', 'Chatbot and knowledge base');
INSERT IGNORE INTO schema_migration (version, description) VALUES ('003', 'Role permissions foundation and additive defaults');
CREATE TABLE IF NOT EXISTS user_session (
  session_id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id                    BIGINT UNSIGNED NOT NULL,
  token_hash                 CHAR(64)        NOT NULL,
  previous_token_hash        CHAR(64)        NULL,
  previous_token_valid_until DATETIME(3)     NULL,
  browser                    VARCHAR(64)     NOT NULL DEFAULT 'Browser',
  os                         VARCHAR(64)     NOT NULL DEFAULT 'Unknown OS',
  device_type                VARCHAR(24)     NOT NULL DEFAULT 'Desktop',
  ip_address                 VARCHAR(64)     NULL,
  location_hint              VARCHAR(120)    NULL,
  signed_in_at               DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_active_at             DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at                 DATETIME(3)     NOT NULL,
  revoked_at                 DATETIME(3)     NULL,
  revoked_reason             VARCHAR(120)    NULL,
  PRIMARY KEY (session_id),
  KEY ix_us_token_hash (token_hash),
  KEY ix_us_prev_token_hash (previous_token_hash),
  KEY ix_us_user_active (user_id, revoked_at, expires_at),
  CONSTRAINT fk_us_user FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS governance_proposal (
  proposal_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  proposal_type      ENUM('USER_DEACTIVATION','OFFICE_DEACTIVATION','STUDENT_REPORT') NOT NULL,
  status             ENUM('PENDING','APPROVED','DECLINED','WITHDRAWN') NOT NULL DEFAULT 'PENDING',
  college_id         BIGINT UNSIGNED NOT NULL,
  target_user_id     BIGINT UNSIGNED NULL,
  target_office_id   BIGINT UNSIGNED NULL,
  category           VARCHAR(60)     NULL,
  reason             VARCHAR(1000)   NOT NULL,
  proposed_by        BIGINT UNSIGNED NOT NULL,
  decided_by         BIGINT UNSIGNED NULL,
  decision_note      VARCHAR(1000)   NULL,
  decided_at         DATETIME(3)     NULL,
  created_at         DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  pending_target_key VARCHAR(80)     GENERATED ALWAYS AS (
    CASE
      WHEN status = 'PENDING' AND target_user_id IS NOT NULL THEN CONCAT(proposal_type, ':U:', target_user_id)
      WHEN status = 'PENDING' AND target_office_id IS NOT NULL THEN CONCAT(proposal_type, ':O:', target_office_id)
      ELSE NULL
    END
  ) STORED,
  PRIMARY KEY (proposal_id),
  UNIQUE KEY uq_gp_pending_target (pending_target_key),
  KEY ix_gp_status_created (status, created_at),
  KEY ix_gp_college_status (college_id, status),
  KEY ix_gp_target_user (target_user_id, status),
  KEY ix_gp_target_office (target_office_id, status),
  CONSTRAINT fk_gp_college FOREIGN KEY (college_id) REFERENCES college (college_id),
  CONSTRAINT fk_gp_target_user FOREIGN KEY (target_user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_gp_target_office FOREIGN KEY (target_office_id) REFERENCES office (office_id),
  CONSTRAINT fk_gp_proposed_by FOREIGN KEY (proposed_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_gp_decided_by FOREIGN KEY (decided_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rate_limit_bucket (
  bucket_key   VARCHAR(180)    NOT NULL,
  window_start BIGINT UNSIGNED NOT NULL,
  hit_count    INT UNSIGNED    NOT NULL DEFAULT 1,
  expires_at   DATETIME(3)     NOT NULL,
  PRIMARY KEY (bucket_key, window_start),
  KEY ix_rlb_expires (expires_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stored_object_blob (
  object_key VARCHAR(300) NOT NULL,
  content    LONGBLOB     NOT NULL,
  created_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (object_key)
) ENGINE=InnoDB;

-- END OF SCHEMA
