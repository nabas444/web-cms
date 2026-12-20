import { getPool } from './pool.js';
import { runReferenceDataMigrations } from './referenceSchemaMigrations.js';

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
  if (userStatusCol && !String(userStatusCol.colType || '').includes("'SUSPENDED'")) {
    await db.query(
      "ALTER TABLE user_account MODIFY COLUMN status ENUM('INVITED','ACTIVE','SUSPENDED','INACTIVE') NOT NULL DEFAULT 'INVITED'"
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

  // Fix 5: additive storage_driver and deleted_at columns on uploaded_file
  // so local volume files and S3-compatible bucket objects coexist cleanly.
  const storageCols = [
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
  ];
  for (const col of storageCols) {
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

  if (includeReferenceSchema) {
    await runReferenceDataMigrations(db);
  }
}
