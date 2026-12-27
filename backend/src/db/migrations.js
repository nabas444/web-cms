import { getPool } from './pool.js';
import { runReferenceDataMigrations } from './referenceSchemaMigrations.js';
import { ensureCoreFormWorkflowCatalog } from './coreFormCatalogMigration.js';
import { runPermissionFoundationMigration } from './permissionMigrations.js';
import {
  ensureDeanOfStudentsCatalog,
  migrateLostIdWorkflowToDeanOfStudents,
} from './deanOfStudentsMigration.js';

/**
 * Idempotent additive schema migrations:
 * - Adds 'SUSPENDED' to user_account.status
 * - Adds 'USERS' to import_batch.dataset
 * - Adds welcome_email_sent_at to user_account and backfills existing accounts so
 *   pre-existing users never receive retroactive welcome emails.
 * - Adds AAU academic reference-data tables, academic_unit hierarchy, and program_offering.
 * Safe to run repeatedly on both existing and fresh databases.
 */
export async function runIdempotentMigrations(db = getPool(), { includeReferenceSchema = true } = {}) {
  const [[userStatusCol]] = await db.query(
    `SELECT COLUMN_TYPE AS colType
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'user_account'
        AND COLUMN_NAME = 'status'
      LIMIT 1`
  );
  if (
    userStatusCol &&
    (!String(userStatusCol.colType || '').includes("'SUSPENDED'") ||
      !String(userStatusCol.colType || '').includes("'REMOVED'"))
  ) {
    await db.query(
      "ALTER TABLE user_account MODIFY COLUMN status ENUM('INVITED','ACTIVE','SUSPENDED','INACTIVE','REMOVED') NOT NULL DEFAULT 'INVITED'"
    );
  }

  const [[importDatasetCol]] = await db.query(
    `SELECT COLUMN_TYPE AS colType
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'import_batch'
        AND COLUMN_NAME = 'dataset'
      LIMIT 1`
  );
  if (importDatasetCol && !String(importDatasetCol.colType || '').includes("'USERS'")) {
    await db.query(
      "ALTER TABLE import_batch MODIFY COLUMN dataset ENUM('COLLEGES','PROGRAMS','DEPARTMENTS','STUDENTS','USERS') NOT NULL"
    );
  }

  const [[welcomeCol]] = await db.query(
    `SELECT COLUMN_NAME AS colName
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'user_account'
        AND COLUMN_NAME = 'welcome_email_sent_at'
      LIMIT 1`
  );
  if (!welcomeCol) {
    await db.query(
      'ALTER TABLE user_account ADD COLUMN welcome_email_sent_at DATETIME(3) NULL AFTER last_sign_in_at'
    );
    // Backfill all pre-existing accounts once so they never receive retroactive welcome emails.
    await db.query(
      `UPDATE user_account
          SET welcome_email_sent_at = COALESCE(last_sign_in_at, created_at)
        WHERE welcome_email_sent_at IS NULL`
    );
  }

  // Ensure composite index on audit_log(actor_id, occurred_at) exists for per-user activity queries.
  // Fresh schemas already define ix_audit_actor(actor_id, occurred_at); create idx_audit_actor_occurred if absent.
  const [auditActorIdx] = await db.query(
    `SELECT INDEX_NAME AS idxName
       FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'audit_log'
        AND INDEX_NAME IN ('ix_audit_actor', 'idx_audit_actor_occurred')
      LIMIT 1`
  );
  if (!auditActorIdx || auditActorIdx.length === 0) {
    await db.query(
      'CREATE INDEX idx_audit_actor_occurred ON audit_log (actor_id, occurred_at)'
    );
  }

  // Fix 2: additive timestamp/status indexes for fast DB-driven dashboard analytics
  const analyticsIndexes = [
    {
      table: 'clearance_request',
      name: 'idx_req_status_completed',
      ddl: 'CREATE INDEX idx_req_status_completed ON clearance_request (status, completed_at)',
    },
    {
      table: 'clearance_request',
      name: 'idx_req_submitted_college',
      ddl: 'CREATE INDEX idx_req_submitted_college ON clearance_request (submitted_at, college_id)',
    },
    {
      table: 'clearance_task',
      name: 'idx_task_office_decided',
      ddl: 'CREATE INDEX idx_task_office_decided ON clearance_task (office_id, decided_at)',
    },
    {
      table: 'chat_usage_log',
      name: 'idx_cul_requested_at',
      ddl: 'CREATE INDEX idx_cul_requested_at ON chat_usage_log (requested_at)',
    },
  ];

  for (const idx of analyticsIndexes) {
    const [existing] = await db.query(
      `SELECT INDEX_NAME AS idxName
         FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = ?
          AND INDEX_NAME = ?
        LIMIT 1`,
      [idx.table, idx.name]
    );
    if (!existing || existing.length === 0) {
      await db.query(idx.ddl);
    }
  }

  // Fix 4 & Fix 5: additive email deliverability columns on user_account/notification
  // and storage_driver/deleted_at columns on uploaded_file.
  const additiveCols = [
    {
      table: 'user_account',
      column: 'email_delivery_status',
      ddl: "ALTER TABLE user_account ADD COLUMN email_delivery_status ENUM('DELIVERABLE','FLAGGED_FAKE','BOUNCED','COMPLAINED') NOT NULL DEFAULT 'DELIVERABLE' AFTER notify_email",
    },
    {
      table: 'user_account',
      column: 'email_delivery_note',
      ddl: 'ALTER TABLE user_account ADD COLUMN email_delivery_note VARCHAR(255) NULL AFTER email_delivery_status',
    },
    {
      table: 'user_account',
      column: 'email_delivery_updated_at',
      ddl: 'ALTER TABLE user_account ADD COLUMN email_delivery_updated_at DATETIME(3) NULL AFTER email_delivery_note',
    },
    {
      table: 'notification',
      column: 'provider_message_id',
      ddl: 'ALTER TABLE notification ADD COLUMN provider_message_id VARCHAR(128) NULL AFTER sent_at',
    },
    {
      table: 'notification',
      column: 'last_error',
      ddl: 'ALTER TABLE notification ADD COLUMN last_error VARCHAR(255) NULL AFTER provider_message_id',
    },
    {
      table: 'uploaded_file',
      column: 'storage_driver',
      ddl: "ALTER TABLE uploaded_file ADD COLUMN storage_driver VARCHAR(16) NOT NULL DEFAULT 'local' AFTER stored_path",
    },
    {
      table: 'uploaded_file',
      column: 'deleted_at',
      ddl: 'ALTER TABLE uploaded_file ADD COLUMN deleted_at DATETIME(3) NULL AFTER is_current',
    },
    {
      table: 'announcement',
      column: 'edited_at',
      ddl: 'ALTER TABLE announcement ADD COLUMN edited_at DATETIME(3) NULL AFTER publish_at',
    },
    {
      table: 'office',
      column: 'is_locked_by_admin',
      ddl: 'ALTER TABLE office ADD COLUMN is_locked_by_admin TINYINT(1) NOT NULL DEFAULT 0 AFTER status',
    },
    {
      table: 'office',
      column: 'deactivated_by',
      ddl: 'ALTER TABLE office ADD COLUMN deactivated_by BIGINT UNSIGNED NULL AFTER is_locked_by_admin',
    },
    {
      table: 'office',
      column: 'deactivated_reason',
      ddl: 'ALTER TABLE office ADD COLUMN deactivated_reason VARCHAR(255) NULL AFTER deactivated_by',
    },
    {
      table: 'user_account',
      column: 'sessions_revoked_before',
      ddl: 'ALTER TABLE user_account ADD COLUMN sessions_revoked_before DATETIME(3) NULL AFTER welcome_email_sent_at',
    },
    {
      table: 'user_account',
      column: 'removed_at',
      ddl: 'ALTER TABLE user_account ADD COLUMN removed_at DATETIME(3) NULL AFTER deactivated_reason',
    },
    {
      table: 'user_account',
      column: 'removed_by',
      ddl: 'ALTER TABLE user_account ADD COLUMN removed_by BIGINT UNSIGNED NULL AFTER removed_at',
    },
    {
      table: 'user_account',
      column: 'removed_reason',
      ddl: 'ALTER TABLE user_account ADD COLUMN removed_reason VARCHAR(500) NULL AFTER removed_by',
    },
    {
      table: 'completion_document',
      column: 'storage_driver',
      ddl: "ALTER TABLE completion_document ADD COLUMN storage_driver VARCHAR(16) NOT NULL DEFAULT 'local' AFTER pdf_path",
    },
    {
      table: 'import_batch',
      column: 'staged_payload',
      ddl: 'ALTER TABLE import_batch ADD COLUMN staged_payload LONGTEXT NULL AFTER error_rows',
    },
  ];
  for (const col of additiveCols) {
    const [foundRows] = await db.query(
      `SELECT COLUMN_NAME AS colName
         FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = ?
          AND COLUMN_NAME = ?
        LIMIT 1`,
      [col.table, col.column]
    );
    const found = Array.isArray(foundRows) ? foundRows[0] : null;
    if (!found) {
      await db.query(col.ddl);
    }
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS email_delivery_log (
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
    ) ENGINE=InnoDB
  `);

  const [edlStatusRows] = await db.query(
    `SELECT COLUMN_TYPE AS colType
       FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'email_delivery_log'
        AND COLUMN_NAME = 'status'
      LIMIT 1`
  );
  const edlStatusCol = Array.isArray(edlStatusRows) ? edlStatusRows[0] : null;
  if (edlStatusCol && !String(edlStatusCol.colType || '').includes("'QUEUED_LIMIT'")) {
    await db.query(
      "ALTER TABLE email_delivery_log MODIFY COLUMN status ENUM('SENT','FAILED','SKIPPED_SUPPRESSED','QUEUED_LIMIT') NOT NULL"
    );
  }

  await db.query(`
    CREATE TABLE IF NOT EXISTS resend_webhook_event (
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
    ) ENGINE=InnoDB
  `);

  await db.query(`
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
    ) ENGINE=InnoDB
  `);

  // Ensure token_hash index is non-unique (two devices for the same user can hit the same JWT second)
  const [usUniqueIdx] = await db.query(
    `SELECT INDEX_NAME AS idxName
       FROM INFORMATION_SCHEMA.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'user_session'
        AND INDEX_NAME = 'uq_us_token_hash'
      LIMIT 1`
  );
  if (usUniqueIdx && usUniqueIdx.length > 0) {
    await db.query('ALTER TABLE user_session DROP INDEX uq_us_token_hash, ADD INDEX ix_us_token_hash (token_hash)');
  }

  await db.query(`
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
    ) ENGINE=InnoDB
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS audit_counter (
      ref_year    SMALLINT UNSIGNED NOT NULL,
      last_serial INT UNSIGNED      NOT NULL DEFAULT 0,
      PRIMARY KEY (ref_year)
    ) ENGINE=InnoDB
  `);

  // Idempotently seed/advance audit_counter from existing audit_log rows (never lowers counter)
  await db.query(`
    INSERT INTO audit_counter (ref_year, last_serial)
    SELECT CAST(SUBSTRING(audit_ref, 5, 4) AS UNSIGNED) AS ref_year,
           MAX(CAST(SUBSTRING(audit_ref, 10) AS UNSIGNED)) AS last_serial
      FROM audit_log
     WHERE audit_ref REGEXP '^AUD-[0-9]{4}-[0-9]+$'
     GROUP BY CAST(SUBSTRING(audit_ref, 5, 4) AS UNSIGNED)
    ON DUPLICATE KEY UPDATE last_serial = GREATEST(audit_counter.last_serial, VALUES(last_serial))
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS rate_limit_bucket (
      bucket_key   VARCHAR(180)    NOT NULL,
      window_start BIGINT UNSIGNED NOT NULL,
      hit_count    INT UNSIGNED    NOT NULL DEFAULT 1,
      expires_at   DATETIME(3)     NOT NULL,
      PRIMARY KEY (bucket_key, window_start),
      KEY ix_rlb_expires (expires_at)
    ) ENGINE=InnoDB
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS stored_object_blob (
      object_key VARCHAR(300) NOT NULL,
      content    LONGBLOB     NOT NULL,
      created_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (object_key)
    ) ENGINE=InnoDB
  `);

  await ensureDeanOfStudentsCatalog(db);
  await runPermissionFoundationMigration(db);
  await ensureCoreFormWorkflowCatalog(db);
  await migrateLostIdWorkflowToDeanOfStudents(db);

  if (includeReferenceSchema) {
    await runReferenceDataMigrations(db);
  }
}

const MIGRATION_LOCK_NAME = 'aau_migrations';

/**
 * Runs idempotent boot migrations (and one-time verified AAU reference data seeding)
 * under a MySQL advisory lock so concurrent container starts never race DDL.
 * Throws on failure or lock timeout so callers can abort server startup.
 */
export async function runStartupMigrationsWithLock({
  db = getPool(),
  migrateFn = runIdempotentMigrations,
  seedRefFn = null,
  lockName = MIGRATION_LOCK_NAME,
  timeoutSeconds = 60,
} = {}) {
  const conn = await db.getConnection();
  let lockAcquired = false;
  try {
    const [[lockRow]] = await conn.query('SELECT GET_LOCK(?, ?) AS acquired', [
      lockName,
      Number(timeoutSeconds),
    ]);
    lockAcquired = Number(lockRow?.acquired ?? 0) === 1;
    if (!lockAcquired) {
      throw new Error(`Failed to acquire MySQL migration advisory lock "${lockName}" within ${timeoutSeconds}s.`);
    }

    await migrateFn(db);

    if (typeof seedRefFn === 'function') {
      const [[marker]] = await db.query(
        "SELECT COUNT(*) AS cnt FROM schema_migration WHERE version = '002'"
      );
      if (Number(marker?.cnt ?? 0) === 0) {
        const res = await seedRefFn(db);
        return { seededReferenceData: true, counts: res?.counts ?? null };
      }
    }
    return { seededReferenceData: false };
  } finally {
    if (lockAcquired) {
      try {
        await conn.query('SELECT RELEASE_LOCK(?)', [lockName]);
      } catch {
        // Lock releases automatically when connection closes
      }
    }
    conn.release();
  }
}
