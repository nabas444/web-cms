import { getPool } from './pool.js';

/**
 * Idempotent additive schema migrations for user management ENUM extensions:
 * - Adds 'SUSPENDED' to user_account.status
 * - Adds 'USERS' to import_batch.dataset
 * Safe to run repeatedly on both existing and fresh databases.
 */
export async function runIdempotentMigrations(db = getPool()) {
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
}
