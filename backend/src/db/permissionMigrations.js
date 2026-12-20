import {
  ADDITIVE_DEFAULT_ROLE_LINKS,
  ADDITIVE_PERMISSIONS,
} from '../services/permissionCatalog.js';

export const PERMISSION_FOUNDATION_MIGRATION_VERSION = '003';

/**
 * Additive, idempotent migration for database-driven role permissions:
 * 1. Adds role.permissions_version and role.updated_at if absent.
 * 2. Seeds the 6 additive permission codes with INSERT IGNORE.
 * 3. Marks MONITOR_AGGREGATES active (is_pilot = 1) when still 0.
 * 4. Once (gated by schema_migration version '003' AND role.permissions_version = 1):
 *    - Links the 6 additive permissions to their default roles without overwriting admin edits.
 *    - Removes stale READ_AUDIT_COLLEGE from ROLE_COLLEGE_ADMIN without overwriting admin edits.
 */
export async function runPermissionFoundationMigration(db) {
  const roleCols = [
    {
      column: 'permissions_version',
      ddl: 'ALTER TABLE role ADD COLUMN permissions_version INT UNSIGNED NOT NULL DEFAULT 1 AFTER is_pilot',
    },
    {
      column: 'updated_at',
      ddl: 'ALTER TABLE role ADD COLUMN updated_at DATETIME(3) NULL AFTER permissions_version',
    },
  ];

  for (const col of roleCols) {
    const [rows] = await db.query(
      `SELECT COLUMN_NAME AS colName
         FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'role'
          AND COLUMN_NAME = ?
        LIMIT 1`,
      [col.column]
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      await db.query(col.ddl);
    }
  }

  for (const perm of ADDITIVE_PERMISSIONS) {
    await db.query(
      `INSERT IGNORE INTO permission (permission_code, description, is_pilot)
       VALUES (?, ?, 1)`,
      [perm.code, perm.description]
    );
  }

  await db.query(
    `UPDATE permission
        SET is_pilot = 1
      WHERE permission_code = 'MONITOR_AGGREGATES'
        AND is_pilot = 0`
  );

  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migration (
      version     VARCHAR(40) NOT NULL,
      description VARCHAR(200) NOT NULL,
      applied_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (version)
    ) ENGINE=InnoDB
  `);

  const [markerRows] = await db.query(
    `SELECT version
       FROM schema_migration
      WHERE version = ?
      LIMIT 1`,
    [PERMISSION_FOUNDATION_MIGRATION_VERSION]
  );

  if (Array.isArray(markerRows) && markerRows.length > 0) {
    return { alreadyApplied: true };
  }

  // Only seed defaults on roles that have never been edited by an admin (permissions_version = 1).
  for (const link of ADDITIVE_DEFAULT_ROLE_LINKS) {
    await db.query(
      `INSERT IGNORE INTO role_permission (role_id, permission_id)
       SELECT r.role_id, p.permission_id
         FROM role r
         JOIN permission p ON p.permission_code = ?
        WHERE r.role_code = ?
          AND r.permissions_version = 1`,
      [link.permissionCode, link.roleCode]
    );
  }

  // Remove stale READ_AUDIT_COLLEGE default from ROLE_COLLEGE_ADMIN only when unedited.
  await db.query(
    `DELETE rp
       FROM role_permission rp
       JOIN role r ON r.role_id = rp.role_id
       JOIN permission p ON p.permission_id = rp.permission_id
      WHERE r.role_code = 'ROLE_COLLEGE_ADMIN'
        AND r.permissions_version = 1
        AND p.permission_code = 'READ_AUDIT_COLLEGE'`
  );

  await db.query(
    `INSERT IGNORE INTO schema_migration (version, description)
     VALUES (?, ?)`,
    [
      PERMISSION_FOUNDATION_MIGRATION_VERSION,
      'Role permissions foundation and additive defaults',
    ]
  );

  return { alreadyApplied: false };
}
