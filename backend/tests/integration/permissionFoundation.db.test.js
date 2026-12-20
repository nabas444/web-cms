import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import {
  PERMISSION_FOUNDATION_MIGRATION_VERSION,
  runPermissionFoundationMigration,
} from '../../src/db/permissionMigrations.js';
import { createApp } from '../../src/app.js';
import { signSessionToken } from '../../src/services/sessionService.js';
import { createUserSession } from '../../src/services/userSessionService.js';
import {
  configurePermissionCache,
  getEffectivePermissionsForRole,
  invalidatePermissionCache,
  resetPermissionCacheConfig,
} from '../../src/services/permissionService.js';
import { requirePermission } from '../../src/middleware/requirePermission.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';

const dbUp = await isDatabaseAvailable();

function runMiddleware(mw, req) {
  return new Promise((resolve) => {
    mw(req, {}, (err) => resolve(err ?? null));
  });
}

describe.skipIf(!dbUp)('Phase 1a DB integration: migration, parity, acting-role isolation, and cache', () => {
  let env;
  let pool;

  beforeAll(async () => {
    process.env.DB_NAME = loadEnv().DB_NAME_TEST;
    env = loadEnv({
      NODE_ENV: 'test',
      DB_NAME: loadEnv().DB_NAME_TEST,
      EMAIL_MODE: 'console',
      DEV_LOGIN_ENABLED: 'false',
      PERMISSIONS_ENFORCEMENT: 'legacy',
    });
    await resetTestDatabase();
    pool = getPool(env);
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
  }, 60_000);

  beforeEach(() => {
    invalidatePermissionCache();
    resetPermissionCacheConfig();
  });

  afterAll(async () => {
    resetPermissionCacheConfig();
    invalidatePermissionCache();
    await closePool();
  });

  it('migrates pre-existing unedited roles idempotently without overwriting admin-edited roles', async () => {
    // 1. Confirm columns exist on role table
    const [cols] = await pool.query(
      `SELECT COLUMN_NAME
         FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'role'
          AND COLUMN_NAME IN ('permissions_version', 'updated_at')`
    );
    expect(cols.map((c) => c.COLUMN_NAME).sort()).toEqual(['permissions_version', 'updated_at']);

    // 2. Simulate an existing live DB BEFORE migration '003' ran, plus one admin-edited role (ROLE_STUDENT v2)
    await pool.query('DELETE FROM schema_migration WHERE version = ?', [
      PERMISSION_FOUNDATION_MIGRATION_VERSION,
    ]);
    // Re-add stale READ_AUDIT_COLLEGE to ROLE_COLLEGE_ADMIN (version 1) and remove SUBMIT_PROPOSALS
    await pool.query(
      `INSERT IGNORE INTO role_permission (role_id, permission_id)
       SELECT r.role_id, p.permission_id
         FROM role r
         JOIN permission p ON p.permission_code = 'READ_AUDIT_COLLEGE'
        WHERE r.role_code = 'ROLE_COLLEGE_ADMIN'`
    );
    await pool.query(
      `DELETE rp FROM role_permission rp
         JOIN role r ON r.role_id = rp.role_id
         JOIN permission p ON p.permission_id = rp.permission_id
        WHERE (r.role_code = 'ROLE_COLLEGE_ADMIN' AND p.permission_code = 'SUBMIT_PROPOSALS')
           OR (r.role_code = 'ROLE_SYSTEM_ADMIN' AND p.permission_code = 'MANAGE_PROPOSALS')`
    );
    // Simulate an admin edit on ROLE_STUDENT (permissions_version = 2, USE_AI_ASSISTANT removed)
    await pool.query(
      `UPDATE role SET permissions_version = 2 WHERE role_code = 'ROLE_STUDENT'`
    );
    await pool.query(
      `DELETE rp FROM role_permission rp
         JOIN role r ON r.role_id = rp.role_id
         JOIN permission p ON p.permission_id = rp.permission_id
        WHERE r.role_code = 'ROLE_STUDENT' AND p.permission_code = 'USE_AI_ASSISTANT'`
    );

    // 3. Run migration
    const firstRun = await runPermissionFoundationMigration(pool);
    expect(firstRun.alreadyApplied).toBe(false);
    invalidatePermissionCache();

    // Unedited roles receive the new defaults and lose stale READ_AUDIT_COLLEGE
    const collegePerms = await getEffectivePermissionsForRole(ROLE_CODE.COLLEGE_ADMIN, { db: pool });
    expect(collegePerms).not.toContain('READ_AUDIT_COLLEGE');
    expect(collegePerms).toContain('SUBMIT_PROPOSALS');

    const sysPerms = await getEffectivePermissionsForRole(ROLE_CODE.SYSTEM_ADMIN, { db: pool });
    expect(sysPerms).toEqual(
      expect.arrayContaining([
        'MANAGE_ROLES_PERMISSIONS',
        'MANAGE_ACADEMIC_STRUCTURE',
        'MANAGE_PROPOSALS',
        'MANAGE_KNOWLEDGE_BASE',
        'READ_AUDIT_GLOBAL',
      ])
    );

    // Admin-edited role (ROLE_STUDENT, permissions_version = 2) was NOT overwritten!
    const editedStudentPerms = await getEffectivePermissionsForRole(ROLE_CODE.STUDENT, { db: pool });
    expect(editedStudentPerms).not.toContain('USE_AI_ASSISTANT');

    // 4. Second run is completely idempotent
    const secondRun = await runPermissionFoundationMigration(pool);
    expect(secondRun.alreadyApplied).toBe(true);

    // Restore ROLE_STUDENT back to clean default state for remaining tests
    await pool.query(`UPDATE role SET permissions_version = 1 WHERE role_code = 'ROLE_STUDENT'`);
    await pool.query(
      `INSERT IGNORE INTO role_permission (role_id, permission_id)
       SELECT r.role_id, p.permission_id
         FROM role r
         JOIN permission p ON p.permission_code = 'USE_AI_ASSISTANT'
        WHERE r.role_code = 'ROLE_STUDENT'`
    );
    invalidatePermissionCache();
  });

  it('proves 100% parity between legacy and database modes across all 16 roles and all 29 route permission guards', async () => {
    const allRoles = Object.values(ROLE_CODE);
    const routeGuardMatrix = [
      // Workflow & Student routes (Phase 2)
      { name: 'student.submit', permissions: ['SUBMIT_REQUEST'], legacyRoles: [ROLE_CODE.STUDENT] },
      { name: 'student.viewOwn', permissions: ['VIEW_OWN_REQUESTS'], legacyRoles: [ROLE_CODE.STUDENT] },
      { name: 'student.ai', permissions: ['USE_AI_ASSISTANT'], legacyRoles: [ROLE_CODE.STUDENT] },
      { name: 'office.queue', permissions: ['VIEW_TASK_QUEUE'], legacyRoles: ['OFFICE_ROLES'] },
      { name: 'office.decide', permissions: ['APPROVE_RETURN_TASK'], legacyRoles: ['OFFICE_ROLES'] },
      {
        name: 'office.verifyPayment',
        permissions: ['VERIFY_PAYMENT_1', 'VERIFY_PAYMENT_2'],
        legacyRoles: [ROLE_CODE.CAMPUS_POLICE_OFFICER, ROLE_CODE.REGISTRAR_OFFICER],
      },
      {
        name: 'office.studentPhoto',
        permissions: ['VIEW_STUDENT_PHOTO'],
        legacyRoles: [ROLE_CODE.CAMPUS_POLICE_OFFICER],
      },
      {
        name: 'office.registrarRecords',
        permissions: ['VIEW_COMPLETED_RECORDS'],
        legacyRoles: [ROLE_CODE.REGISTRAR_OFFICER, ROLE_CODE.COLLEGE_ADMIN],
      },
      {
        name: 'requests.completion',
        permissions: ['VIEW_OWN_REQUESTS', 'VIEW_COMPLETED_RECORDS'],
        legacyRoles: [ROLE_CODE.STUDENT, ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.REGISTRAR_OFFICER],
      },
      // College & Announcements routes (Phase 3)
      {
        name: 'college.monitor',
        permissions: ['MONITOR_COLLEGE_REQUESTS'],
        legacyRoles: [ROLE_CODE.COLLEGE_ADMIN],
      },
      { name: 'college.reassign', permissions: ['REASSIGN_TASK'], legacyRoles: [ROLE_CODE.COLLEGE_ADMIN] },
      { name: 'college.remind', permissions: ['SEND_REMINDER'], legacyRoles: [ROLE_CODE.COLLEGE_ADMIN] },
      {
        name: 'college.offices',
        permissions: ['MANAGE_OFFICES_OFFICERS'],
        legacyRoles: [ROLE_CODE.COLLEGE_ADMIN],
      },
      {
        name: 'college.settings',
        permissions: ['MANAGE_COLLEGE_SETTINGS'],
        legacyRoles: [ROLE_CODE.COLLEGE_ADMIN],
      },
      { name: 'college.markFiled', permissions: ['MARK_RECORD_FILED'], legacyRoles: [ROLE_CODE.COLLEGE_ADMIN] },
      {
        name: 'college.proposals',
        permissions: ['SUBMIT_PROPOSALS'],
        legacyRoles: [ROLE_CODE.COLLEGE_ADMIN],
      },
      {
        name: 'announcements.manage',
        permissions: ['PUBLISH_ANNOUNCEMENT_COLLEGE', 'PUBLISH_ANNOUNCEMENT_UNIVERSITY'],
        legacyRoles: [ROLE_CODE.COLLEGE_ADMIN, ROLE_CODE.SYSTEM_ADMIN],
      },
      // Platform Admin routes (Phase 4)
      { name: 'admin.aggregates', permissions: ['MONITOR_AGGREGATES'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
      { name: 'admin.colleges', permissions: ['MANAGE_COLLEGES'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
      {
        name: 'admin.academicStructure',
        permissions: ['MANAGE_ACADEMIC_STRUCTURE'],
        legacyRoles: [ROLE_CODE.SYSTEM_ADMIN],
      },
      { name: 'admin.users', permissions: ['MANAGE_ROLE_ASSIGNMENTS'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
      { name: 'admin.roles', permissions: ['MANAGE_ROLES_PERMISSIONS'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
      { name: 'admin.titles', permissions: ['MANAGE_DISPLAY_TITLES'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
      { name: 'admin.workflows', permissions: ['MANAGE_WORKFLOWS'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
      { name: 'admin.settings', permissions: ['MANAGE_PLATFORM_SETTINGS'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
      { name: 'admin.imports', permissions: ['IMPORT_DATA'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
      { name: 'admin.audit', permissions: ['READ_AUDIT_GLOBAL'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
      { name: 'admin.proposals', permissions: ['MANAGE_PROPOSALS'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
      { name: 'admin.knowledge', permissions: ['MANAGE_KNOWLEDGE_BASE'], legacyRoles: [ROLE_CODE.SYSTEM_ADMIN] },
    ];

    const mismatches = [];

    for (const entry of routeGuardMatrix) {
      const legacyMw = requirePermission(entry.permissions, {
        legacyRoles: entry.legacyRoles,
        getEnforcementMode: () => 'legacy',
        db: pool,
      });
      const databaseMw = requirePermission(entry.permissions, {
        legacyRoles: entry.legacyRoles,
        getEnforcementMode: () => 'database',
        db: pool,
      });

      for (const roleCode of allRoles) {
        const auth = {
          userId: 1000,
          primaryRoleCode: roleCode,
          actingRoleCode: roleCode,
          roleCodes: [roleCode],
          assignments: [{ role_code: roleCode }],
        };
        const legacyErr = await runMiddleware(legacyMw, { auth });
        const dbErr = await runMiddleware(databaseMw, { auth });
        const legacyAllowed = legacyErr === null;
        const dbAllowed = dbErr === null;

        if (legacyAllowed !== dbAllowed) {
          mismatches.push({
            route: entry.name,
            roleCode,
            legacyAllowed,
            dbAllowed,
          });
        }
      }
    }

    expect(mismatches).toEqual([]);
  });

  it('exposes acting-role-only effectivePermissions on /api/v1/auth/me for a multi-role user', async () => {
    const [[college]] = await pool.query(
      `SELECT college_id FROM college LIMIT 1`
    );
    let collegeId = college?.college_id;
    if (!collegeId) {
      const [ins] = await pool.query(
        `INSERT INTO college (code, name_en, campus, status) VALUES ('TST', 'Test College', '4 Kilo', 'ACTIVE')`
      );
      collegeId = ins.insertId;
    }

    const [[deptType]] = await pool.query(
      `SELECT office_type_id FROM office_type WHERE type_code = 'DEPARTMENT' LIMIT 1`
    );
    const [offIns] = await pool.query(
      `INSERT INTO office (college_id, office_type_id, title_en, scope_type, status, effective_from)
       VALUES (?, ?, 'Perm Test Dept Office', 'COLLEGE', 'ACTIVE', CURDATE())`,
      [collegeId, deptType.office_type_id]
    );
    const officeId = offIns.insertId;

    const [userIns] = await pool.query(
      `INSERT INTO user_account (university_email, full_name, status)
       VALUES ('robel.ugr-4552-16@aau.edu.et', 'Robel Fekadu', 'ACTIVE')`
    );
    const userId = userIns.insertId;

    const [[caRole]] = await pool.query(
      `SELECT role_id FROM role WHERE role_code = 'ROLE_COLLEGE_ADMIN' LIMIT 1`
    );
    const [[deptRole]] = await pool.query(
      `SELECT role_id FROM role WHERE role_code = 'ROLE_DEPARTMENT_OFFICER' LIMIT 1`
    );

    await pool.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, office_id, valid_from, status)
       VALUES (?, ?, 'COLLEGE', ?, NULL, CURDATE(), 'ACTIVE'),
              (?, ?, 'OFFICE', ?, ?, CURDATE(), 'ACTIVE')`,
      [userId, caRole.role_id, collegeId, userId, deptRole.role_id, collegeId, officeId]
    );

    const { token, expiresAt } = signSessionToken(
      { userId, roleCode: ROLE_CODE.COLLEGE_ADMIN },
      { env, inactivityMinutes: 30 }
    );
    await createUserSession({
      userId,
      token,
      expiresAt,
      userAgent: 'Vitest',
      ipAddress: '127.0.0.1',
    });

    const app = createApp(env);
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', [`${env.SESSION_COOKIE_NAME}=${token}`]);

    expect(res.status).toBe(200);
    expect(res.body.primaryRoleCode).toBe(ROLE_CODE.COLLEGE_ADMIN);
    expect(res.body.actingRoleCode).toBe(ROLE_CODE.COLLEGE_ADMIN);
    expect(res.body.assignments).toHaveLength(2);
    // Must contain ONLY ROLE_COLLEGE_ADMIN permissions, NEVER officer permissions or retired READ_AUDIT_COLLEGE
    expect(res.body.effectivePermissions).toContain('MONITOR_COLLEGE_REQUESTS');
    expect(res.body.effectivePermissions).toContain('SUBMIT_PROPOSALS');
    expect(res.body.effectivePermissions).not.toContain('APPROVE_RETURN_TASK');
    expect(res.body.effectivePermissions).not.toContain('VIEW_TASK_QUEUE');
    expect(res.body.effectivePermissions).not.toContain('READ_AUDIT_COLLEGE');

    // Clean up test rows
    await pool.query('DELETE FROM user_session WHERE user_id = ?', [userId]);
    await pool.query('DELETE FROM role_assignment WHERE user_id = ?', [userId]);
    await pool.query('DELETE FROM user_account WHERE user_id = ?', [userId]);
    await pool.query('DELETE FROM office WHERE office_id = ?', [officeId]);
  });

  it('applies DB permission changes immediately on cache invalidation and detects cross-instance bumps', async () => {
    const guard = requirePermission('APPROVE_RETURN_TASK', {
      legacyRoles: ['OFFICE_ROLES'],
      getEnforcementMode: () => 'database',
      db: pool,
    });
    const financeAuth = {
      userId: 500,
      primaryRoleCode: ROLE_CODE.FINANCE_OFFICER,
      actingRoleCode: ROLE_CODE.FINANCE_OFFICER,
      roleCodes: [ROLE_CODE.FINANCE_OFFICER],
      assignments: [{ role_code: ROLE_CODE.FINANCE_OFFICER }],
    };

    // Initially allowed
    expect(await runMiddleware(guard, { auth: financeAuth })).toBeNull();

    try {
      // Remove APPROVE_RETURN_TASK from ROLE_FINANCE_OFFICER and increment permissions_version
      await pool.query(
        `DELETE rp FROM role_permission rp
           JOIN role r ON r.role_id = rp.role_id
           JOIN permission p ON p.permission_id = rp.permission_id
          WHERE r.role_code = 'ROLE_FINANCE_OFFICER'
            AND p.permission_code = 'APPROVE_RETURN_TASK'`
      );
      await pool.query(
        `UPDATE role SET permissions_version = permissions_version + 1 WHERE role_code = 'ROLE_FINANCE_OFFICER'`
      );
      invalidatePermissionCache();

      // Immediately denied without signing the user out
      const denied = await runMiddleware(guard, { auth: financeAuth });
      expect(denied).toMatchObject({ status: 403, code: 'FORBIDDEN' });

      // Simulate another instance restoring the permission (NO local invalidatePermissionCache call)
      await pool.query(
        `INSERT IGNORE INTO role_permission (role_id, permission_id)
         SELECT r.role_id, p.permission_id
           FROM role r
           JOIN permission p ON p.permission_code = 'APPROVE_RETURN_TASK'
          WHERE r.role_code = 'ROLE_FINANCE_OFFICER'`
      );
      await pool.query(
        `UPDATE role SET permissions_version = permissions_version + 1 WHERE role_code = 'ROLE_FINANCE_OFFICER'`
      );
      configurePermissionCache({ ttlMs: 30_000, versionCheckIntervalMs: 0 });

      // Automatically detects permissions_version bump and allows again
      expect(await runMiddleware(guard, { auth: financeAuth })).toBeNull();
    } finally {
      // Guarantee clean restoration even if an assertion failed
      await pool.query(
        `INSERT IGNORE INTO role_permission (role_id, permission_id)
         SELECT r.role_id, p.permission_id
           FROM role r
           JOIN permission p ON p.permission_code = 'APPROVE_RETURN_TASK'
          WHERE r.role_code = 'ROLE_FINANCE_OFFICER'`
      );
      await pool.query(
        `UPDATE role SET permissions_version = 1 WHERE role_code = 'ROLE_FINANCE_OFFICER'`
      );
      invalidatePermissionCache();
    }
  });
});
