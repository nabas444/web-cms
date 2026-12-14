const VERIFICATION_ENUM =
  "ENUM('OFFICIALLY_VERIFIED','OFFICIAL_SOURCE_NEEDS_CONFIRMATION','PARTIALLY_VERIFIED','RESEARCH_LEAD')";

async function columnExists(db, tableName, columnName) {
  const [[row]] = await db.query(
    `SELECT COLUMN_NAME AS colName
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?
      LIMIT 1`,
    [tableName, columnName]
  );
  return Boolean(row);
}

async function addColumnIfMissing(db, tableName, columnName, definitionSql) {
  if (!(await columnExists(db, tableName, columnName))) {
    await db.query(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definitionSql}`);
  }
}

/**
 * Idempotent additive migrations for AAU Academic Reference Data:
 * - Source provenance register & 9 separated academic classification lookup tables
 * - Flexible parent-child academic_unit hierarchy (University -> College/Institute/School -> School/Center -> Department)
 * - Multi-modality program_offering junction table
 * - Additive metadata/FK columns on college, department, program, and student_profile
 *
 * Safe to run repeatedly on existing production/local databases and fresh databases.
 * Never drops or overwrites existing user or transactional data.
 */
export async function runReferenceDataMigrations(db) {
  // 1. Reference source provenance register
  await db.query(`
    CREATE TABLE IF NOT EXISTS ref_source_register (
      source_code         VARCHAR(40) NOT NULL,
      title               VARCHAR(200) NOT NULL,
      url                 VARCHAR(500) NOT NULL,
      authority_level     VARCHAR(80) NOT NULL,
      access_status       ENUM('ACCESSIBLE','PARTIAL','INACCESSIBLE') NOT NULL DEFAULT 'ACCESSIBLE',
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      notes               VARCHAR(600) NULL,
      checked_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (source_code)
    ) ENGINE=InnoDB
  `);

  // 2. Study Levels (Undergraduate / Graduate — separate from delivery modality)
  await db.query(`
    CREATE TABLE IF NOT EXISTS ref_study_level (
      code                VARCHAR(40) NOT NULL,
      label_en            VARCHAR(120) NOT NULL,
      description         VARCHAR(400) NULL,
      source_ref          VARCHAR(160) NULL,
      source_url          VARCHAR(500) NULL,
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      sort_order          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      is_active           TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (code)
    ) ENGINE=InnoDB
  `);

  // 3. Qualification / Award Types (Bachelor's, Master's, PhD, Diploma, PGDT, Specialty, Subspecialty, MD/DVM)
  await db.query(`
    CREATE TABLE IF NOT EXISTS ref_qualification_type (
      code                VARCHAR(40) NOT NULL,
      study_level_code    VARCHAR(40) NULL,
      label_en            VARCHAR(140) NOT NULL,
      description         VARCHAR(400) NULL,
      source_ref          VARCHAR(160) NULL,
      source_url          VARCHAR(500) NULL,
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      sort_order          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      is_active           TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (code),
      KEY ix_rqt_level (study_level_code),
      CONSTRAINT fk_rqt_level FOREIGN KEY (study_level_code) REFERENCES ref_study_level (code)
    ) ENGINE=InnoDB
  `);

  // 4. Delivery Modalities (Regular, Extension, Distance, Online/e-Learning, Daytime Extension, Continuing Education umbrella)
  await db.query(`
    CREATE TABLE IF NOT EXISTS ref_delivery_modality (
      code                VARCHAR(40) NOT NULL,
      label_en            VARCHAR(140) NOT NULL,
      is_umbrella         TINYINT(1) NOT NULL DEFAULT 0,
      is_selectable       TINYINT(1) NOT NULL DEFAULT 1,
      legacy_modality     ENUM('REGULAR','EVENING') NOT NULL DEFAULT 'REGULAR',
      description         VARCHAR(400) NULL,
      source_ref          VARCHAR(160) NULL,
      source_url          VARCHAR(500) NULL,
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      sort_order          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      is_active           TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (code)
    ) ENGINE=InnoDB
  `);

  // 5. Study Schedules (Daytime, Evening, Weekend, Evening/Weekend, Flexible/Self-Paced)
  await db.query(`
    CREATE TABLE IF NOT EXISTS ref_study_schedule (
      code                VARCHAR(40) NOT NULL,
      label_en            VARCHAR(140) NOT NULL,
      description         VARCHAR(400) NULL,
      source_ref          VARCHAR(160) NULL,
      source_url          VARCHAR(500) NULL,
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      sort_order          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      is_active           TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (code)
    ) ENGINE=InnoDB
  `);

  // 6. Academic Term / Intake / Calendar Categories (Regular Semester, Summer-In-Service, Kiremt Summer Term, Annual Clinical, Modular ECTS)
  await db.query(`
    CREATE TABLE IF NOT EXISTS ref_academic_term_category (
      code                VARCHAR(40) NOT NULL,
      label_en            VARCHAR(140) NOT NULL,
      calendar_kind       ENUM('INTAKE_CATEGORY','CALENDAR_TERM','CALENDAR_STRUCTURE','COURSE_STRUCTURE') NOT NULL DEFAULT 'INTAKE_CATEGORY',
      description         VARCHAR(400) NULL,
      source_ref          VARCHAR(160) NULL,
      source_url          VARCHAR(500) NULL,
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      sort_order          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      is_active           TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (code)
    ) ENGINE=InnoDB
  `);

  // 7. Student Population Categories (Local/Domestic, International, Continuing/e-Learning, Summer-In-Service, Distance, Online, Extension, Evening/Weekend)
  await db.query(`
    CREATE TABLE IF NOT EXISTS ref_student_population (
      code                VARCHAR(40) NOT NULL,
      label_en            VARCHAR(140) NOT NULL,
      dimension_group     VARCHAR(60) NOT NULL DEFAULT 'POPULATION',
      description         VARCHAR(400) NULL,
      source_ref          VARCHAR(160) NULL,
      source_url          VARCHAR(500) NULL,
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      sort_order          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      is_active           TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (code)
    ) ENGINE=InnoDB
  `);

  // 8. Admission Pathways (Standard, Special Admission, Concurrent Honors, Transfer, Readmission)
  await db.query(`
    CREATE TABLE IF NOT EXISTS ref_admission_pathway (
      code                VARCHAR(40) NOT NULL,
      label_en            VARCHAR(140) NOT NULL,
      description         VARCHAR(400) NULL,
      source_ref          VARCHAR(160) NULL,
      source_url          VARCHAR(500) NULL,
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      sort_order          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      is_active           TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (code)
    ) ENGINE=InnoDB
  `);

  // 9. Program Arrangements (Single Major, Double Major, Dual Major, Dual Degree, Double Degree, Joint Degree)
  await db.query(`
    CREATE TABLE IF NOT EXISTS ref_program_arrangement (
      code                VARCHAR(40) NOT NULL,
      label_en            VARCHAR(140) NOT NULL,
      description         VARCHAR(400) NULL,
      source_ref          VARCHAR(160) NULL,
      source_url          VARCHAR(500) NULL,
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      sort_order          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      is_active           TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (code)
    ) ENGINE=InnoDB
  `);

  // 10. Academic Statuses (ACTIVE, DROPPED, WITHDRAWN, GRADUATED, LEFT)
  await db.query(`
    CREATE TABLE IF NOT EXISTS ref_academic_status (
      code                VARCHAR(40) NOT NULL,
      label_en            VARCHAR(140) NOT NULL,
      description         VARCHAR(400) NULL,
      source_ref          VARCHAR(160) NULL,
      source_url          VARCHAR(500) NULL,
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      sort_order          SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      is_active           TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (code)
    ) ENGINE=InnoDB
  `);

  // 11. Flexible Parent-Child Organizational Hierarchy (academic_unit)
  await db.query(`
    CREATE TABLE IF NOT EXISTS academic_unit (
      unit_id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      parent_unit_id      BIGINT UNSIGNED NULL,
      college_id          BIGINT UNSIGNED NULL,
      code                VARCHAR(40) NULL,
      name_en             VARCHAR(200) NOT NULL,
      unit_type           ENUM('UNIVERSITY','COLLEGE','INSTITUTE','SCHOOL','FACULTY','DEPARTMENT','CENTER','HOSPITAL') NOT NULL,
      campus              VARCHAR(80) NULL,
      is_academic         TINYINT(1) NOT NULL DEFAULT 1,
      source_url          VARCHAR(500) NULL,
      verification_status ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      research_notes      VARCHAR(500) NULL,
      status              ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
      created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      parent_key          BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(parent_unit_id, 0)) STORED,
      PRIMARY KEY (unit_id),
      UNIQUE KEY uq_au_parent_type_name (parent_key, unit_type, name_en),
      KEY ix_au_parent (parent_unit_id),
      KEY ix_au_college_type (college_id, unit_type, status),
      CONSTRAINT fk_au_parent FOREIGN KEY (parent_unit_id) REFERENCES academic_unit (unit_id),
      CONSTRAINT fk_au_college FOREIGN KEY (college_id) REFERENCES college (college_id)
    ) ENGINE=InnoDB
  `);

  // 12. Additive extensions on existing college, department, program, and student_profile tables
  await addColumnIfMissing(
    db,
    'college',
    'unit_type',
    "ENUM('COLLEGE','INSTITUTE','SCHOOL') NOT NULL DEFAULT 'COLLEGE' AFTER campus"
  );
  await addColumnIfMissing(db, 'college', 'source_url', 'VARCHAR(500) NULL');
  await addColumnIfMissing(
    db,
    'college',
    'verification_status',
    `${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED'`
  );
  await addColumnIfMissing(db, 'college', 'research_notes', 'VARCHAR(500) NULL');

  await addColumnIfMissing(db, 'department', 'school_unit_id', 'BIGINT UNSIGNED NULL AFTER college_id');
  await addColumnIfMissing(
    db,
    'department',
    'unit_type',
    "ENUM('DEPARTMENT','CENTER','SCHOOL') NOT NULL DEFAULT 'DEPARTMENT' AFTER name_en"
  );
  await addColumnIfMissing(db, 'department', 'source_url', 'VARCHAR(500) NULL');
  await addColumnIfMissing(
    db,
    'department',
    'verification_status',
    `${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED'`
  );

  // Widen program.name_en to VARCHAR(255) to accommodate long official AAU clinical program titles
  const [[progNameCol]] = await db.query(
    `SELECT CHARACTER_MAXIMUM_LENGTH AS maxLen
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'program'
        AND COLUMN_NAME = 'name_en'
      LIMIT 1`
  );
  if (progNameCol && Number(progNameCol.maxLen || 0) < 255) {
    await db.query('ALTER TABLE program MODIFY COLUMN name_en VARCHAR(255) NOT NULL');
  }

  await addColumnIfMissing(db, 'program', 'school_unit_id', 'BIGINT UNSIGNED NULL AFTER college_id');
  await addColumnIfMissing(db, 'program', 'program_code', 'VARCHAR(40) NULL AFTER name_en');
  await addColumnIfMissing(db, 'program', 'moe_code', 'VARCHAR(40) NULL AFTER program_code');
  await addColumnIfMissing(db, 'program', 'name_am', 'VARCHAR(255) NULL AFTER moe_code');
  await addColumnIfMissing(db, 'program', 'qualification_code', 'VARCHAR(40) NULL AFTER level');
  await addColumnIfMissing(db, 'program', 'duration_years', 'DECIMAL(3,1) NULL AFTER track');
  await addColumnIfMissing(db, 'program', 'calendar_category_code', 'VARCHAR(40) NULL AFTER duration_years');
  await addColumnIfMissing(db, 'program', 'academic_year_tag', 'VARCHAR(20) NULL AFTER calendar_category_code');
  await addColumnIfMissing(db, 'program', 'source_url', 'VARCHAR(500) NULL');
  await addColumnIfMissing(
    db,
    'program',
    'verification_status',
    `${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED'`
  );
  await addColumnIfMissing(db, 'program', 'research_notes', 'VARCHAR(500) NULL');

  // 13. Multi-modality program offerings junction table
  await db.query(`
    CREATE TABLE IF NOT EXISTS program_offering (
      offering_id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      program_id             BIGINT UNSIGNED NOT NULL,
      delivery_modality_code VARCHAR(40) NOT NULL,
      schedule_code          VARCHAR(40) NOT NULL DEFAULT 'DAYTIME',
      term_category_code     VARCHAR(40) NOT NULL DEFAULT 'REGULAR_SEMESTER',
      duration_years         DECIMAL(3,1) NULL,
      academic_year_tag      VARCHAR(20) NULL,
      source_url             VARCHAR(500) NULL,
      verification_status    ${VERIFICATION_ENUM} NOT NULL DEFAULT 'OFFICIALLY_VERIFIED',
      is_active              TINYINT(1) NOT NULL DEFAULT 1,
      PRIMARY KEY (offering_id),
      UNIQUE KEY uq_program_offering (program_id, delivery_modality_code, schedule_code, term_category_code),
      KEY ix_po_program (program_id, is_active),
      KEY ix_po_modality (delivery_modality_code),
      CONSTRAINT fk_po_program FOREIGN KEY (program_id) REFERENCES program (program_id),
      CONSTRAINT fk_po_modality FOREIGN KEY (delivery_modality_code) REFERENCES ref_delivery_modality (code),
      CONSTRAINT fk_po_schedule FOREIGN KEY (schedule_code) REFERENCES ref_study_schedule (code),
      CONSTRAINT fk_po_term FOREIGN KEY (term_category_code) REFERENCES ref_academic_term_category (code)
    ) ENGINE=InnoDB
  `);

  // 14. Additive classification columns on student_profile (preserving existing level/modality ENUMs)
  await addColumnIfMissing(db, 'student_profile', 'school_unit_id', 'BIGINT UNSIGNED NULL AFTER college_id');
  await addColumnIfMissing(db, 'student_profile', 'qualification_code', 'VARCHAR(40) NULL AFTER level');
  await addColumnIfMissing(db, 'student_profile', 'delivery_modality_code', 'VARCHAR(40) NULL AFTER modality');
  await addColumnIfMissing(db, 'student_profile', 'schedule_code', 'VARCHAR(40) NULL AFTER delivery_modality_code');
  await addColumnIfMissing(db, 'student_profile', 'term_category_code', 'VARCHAR(40) NULL AFTER schedule_code');
  await addColumnIfMissing(db, 'student_profile', 'student_population_code', 'VARCHAR(40) NULL AFTER sponsorship_status');
  await addColumnIfMissing(db, 'student_profile', 'admission_pathway_code', 'VARCHAR(40) NULL AFTER student_population_code');
  await addColumnIfMissing(db, 'student_profile', 'program_arrangement_code', 'VARCHAR(40) NULL AFTER admission_pathway_code');
}
