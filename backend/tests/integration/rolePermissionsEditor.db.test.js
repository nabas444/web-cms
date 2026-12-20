import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { closePool, getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { createApp } from '../../src/app.js';
import {
  getEffectivePermissionsForRole,
  invalidatePermissionCache,
} from '../../src/services/permissionService.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';

const dbUp = await isDatabaseAvailable();

function makeInjectedApp(env, roleCode, userId = 1) {
  return createApp(env, {
    sessionMiddleware: (req, _res, next) => {
      req.auth = {
        userId,
        primaryRoleCode: roleCode,
        actingRoleCode: roleCode,
        roleCodes: [roleCode],
        assignments: [{ role_code: roleCode, college_id: 1, office_id: 1 }],
      };
      next();
    },
  });
}

describe.skipIf(!dbUp)('Phase 1b DB integration: Roles & Permissions editor endpoints, guards, concurrency, and audit', () => {
  let env;
  let pool;
  let sysAdminUserId;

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

    const [uRes] = await pool.query(
      `INSERT INTO user_account (university_email, full_name, status)
       VALUES ('natnael.ugr-8142-16@aau.edu.et', 'Natnael Abebe', 'ACTIVE')`
    );
    sysAdminUserId = uRes.insertId;
  }, 60_000);

  beforeEach(() => {
    invalidatePermissionCache();
  });

  afterAll(async () => {
    invalidatePermissionCache();
    await closePool();
  });

  it('denies non-System Admin roles on all /api/v1/admin/roles endpoints with 403', async () => {
    for (const role of [ROLE_CODE.STUDENT, ROLE_CODE.DEPARTMENT_OFFICER, ROLE_CODE.COLLEGE_ADMIN]) {
      const app = makeInjectedApp(env, role, sysAdminUserId);
      expect((await request(app).get('/api/v1/admin/roles')).status).toBe(403);
      expect(
        (
          await request(app)
            .put('/api/v1/admin/roles/1/permissions')
            .set('X-Requested-With', 'aau-clearance')
            .send({ permissions: ['SUBMIT_REQUEST'], permissionsVersion: 1 })
        ).status
      ).toBe(403);
      expect(
        (
          await request(app)
            .post('/api/v1/admin/roles/1/permissions/reset')
            .set('X-Requested-With', 'aau-clearance')
            .send({ permissionsVersion: 1 })
        ).status
      ).toBe(403);
    }
  });

  it('returns enriched matrix grouped by family with plain-language labels and Not yet available markers', async () => {
    const app = makeInjectedApp(env, ROLE_CODE.SYSTEM_ADMIN, sysAdminUserId);
    const res = await request(app).get('/api/v1/admin/roles');

    expect(res.status).toBe(200);
    expect(res.body.enforcementMode).toBe('legacy');

    // Verify GET /api/v1/admin/roles also reports 'database' when PERMISSIONS_ENFORCEMENT=database
    const dbModeEnv = loadEnv({
      NODE_ENV: 'test',
      DB_NAME: loadEnv().DB_NAME_TEST,
      EMAIL_MODE: 'console',
      DEV_LOGIN_ENABLED: 'false',
      PERMISSIONS_ENFORCEMENT: 'database',
    });
    const dbModeApp = makeInjectedApp(dbModeEnv, ROLE_CODE.SYSTEM_ADMIN, sysAdminUserId);
    const dbModeRes = await request(dbModeApp).get('/api/v1/admin/roles');
    expect(dbModeRes.status).toBe(200);
    expect(dbModeRes.body.enforcementMode).toBe('database');
    expect(res.body.families.map((f) => f.key)).toEqual([
      'PLATFORM',
      'COLLEGE',
      'OFFICE_OFFICERS',
      'RECORDS_AND_LIBRARY',
      'STUDENTS',
    ]);
    expect(res.body.roles.length).toBeGreaterThanOrEqual(16);

    const serialized = JSON.stringify(res.body);
    expect(/(\b(?:FR|BR|NFR|SA)-\d{2,3}\b|\bDC-\d{2}\b|post-pilot)/i.test(serialized)).toBe(false);

    const transferPerm = res.body.permissions.find((p) => p.code === 'TRANSFER_RECORDS');
    expect(transferPerm.availability).toBe('NOT_YET_AVAILABLE');
    expect(transferPerm.availabilityLabel).toBe('Not yet available');

    // Retired READ_AUDIT_COLLEGE must not appear in grantable permissions or College Admin
    expect(res.body.permissions.find((p) => p.code === 'READ_AUDIT_COLLEGE')).toBeUndefined();
    const collegeAdmin = res.body.roles.find((r) => r.roleCode === ROLE_CODE.COLLEGE_ADMIN);
    expect(collegeAdmin.permissions.map((p) => p.code)).not.toContain('READ_AUDIT_COLLEGE');

    // System Admin has MANAGE_ROLES_PERMISSIONS and READ_AUDIT_GLOBAL locked
    const sysAdmin = res.body.roles.find((r) => r.roleCode === ROLE_CODE.SYSTEM_ADMIN);
    expect(sysAdmin.constraints.lockedPermissions.map((l) => l.code)).toEqual(
      expect.arrayContaining(['MANAGE_ROLES_PERMISSIONS', 'READ_AUDIT_GLOBAL'])
    );
  });

  it('updates and resets role permissions with audit logging and immediate cache invalidation', async () => {
    const app = makeInjectedApp(env, ROLE_CODE.SYSTEM_ADMIN, sysAdminUserId);
    const initial = await request(app).get('/api/v1/admin/roles');
    const student = initial.body.roles.find((r) => r.roleCode === ROLE_CODE.STUDENT);
    expect(student.permissions.map((p) => p.code)).toContain('USE_AI_ASSISTANT');

    // Remove USE_AI_ASSISTANT from ROLE_STUDENT
    const nextPerms = student.permissions
      .map((p) => p.code)
      .filter((c) => c !== 'USE_AI_ASSISTANT');
    const updateRes = await request(app)
      .put(`/api/v1/admin/roles/${student.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: nextPerms,
        permissionsVersion: student.permissionsVersion,
        reason: 'Temporarily disable assistant during maintenance',
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.changed).toBe(true);
    expect(updateRes.body.removed).toEqual(['USE_AI_ASSISTANT']);
    expect(updateRes.body.role.permissionsVersion).toBe(student.permissionsVersion + 1);
    expect(updateRes.body.role.isCustomized).toBe(true);

    // Cache invalidated immediately
    const livePerms = await getEffectivePermissionsForRole(ROLE_CODE.STUDENT, { db: pool });
    expect(livePerms).not.toContain('USE_AI_ASSISTANT');

    // Audit entry recorded with before/after diff
    const [auditRows] = await pool.query(
      `SELECT action, entity_type, entity_id, detail
         FROM audit_log
        WHERE entity_type = 'ROLE' AND entity_id = ? AND action = 'ROLE_PERMISSIONS_UPDATED'
        ORDER BY audit_id DESC LIMIT 1`,
      [student.roleId]
    );
    expect(auditRows).toHaveLength(1);
    const detail =
      typeof auditRows[0].detail === 'string'
        ? JSON.parse(auditRows[0].detail)
        : auditRows[0].detail;
    expect(detail.removedPermissions).toEqual(['USE_AI_ASSISTANT']);
    expect(detail.reason).toBe('Temporarily disable assistant during maintenance');

    // Reset back to default
    const resetRes = await request(app)
      .post(`/api/v1/admin/roles/${student.roleId}/permissions/reset`)
      .set('X-Requested-With', 'aau-clearance')
      .send({ permissionsVersion: updateRes.body.role.permissionsVersion });

    expect(resetRes.status).toBe(200);
    expect(resetRes.body.added).toEqual(['USE_AI_ASSISTANT']);
    expect(resetRes.body.role.isCustomized).toBe(false);
    expect(resetRes.body.role.permissionsVersion).toBe(student.permissionsVersion + 2);

    const restoredPerms = await getEffectivePermissionsForRole(ROLE_CODE.STUDENT, { db: pool });
    expect(restoredPerms).toContain('USE_AI_ASSISTANT');

    const [resetAudits] = await pool.query(
      `SELECT action FROM audit_log WHERE entity_type = 'ROLE' AND entity_id = ? AND action = 'ROLE_PERMISSIONS_RESET'`,
      [student.roleId]
    );
    expect(resetAudits.length).toBeGreaterThanOrEqual(1);
  });

  it('enforces all server-side safety guards (family isolation, approving restriction, self-lockout, read-only permissions)', async () => {
    const app = makeInjectedApp(env, ROLE_CODE.SYSTEM_ADMIN, sysAdminUserId);
    const { body } = await request(app).get('/api/v1/admin/roles');
    const sysAdmin = body.roles.find((r) => r.roleCode === ROLE_CODE.SYSTEM_ADMIN);
    const collegeAdmin = body.roles.find((r) => r.roleCode === ROLE_CODE.COLLEGE_ADMIN);
    const student = body.roles.find((r) => r.roleCode === ROLE_CODE.STUDENT);

    // 1. Approving permission rejected on System Admin, College Admin, and Student
    for (const target of [sysAdmin, collegeAdmin, student]) {
      const res = await request(app)
        .put(`/api/v1/admin/roles/${target.roleId}/permissions`)
        .set('X-Requested-With', 'aau-clearance')
        .send({
          permissions: [...target.permissions.map((p) => p.code), 'APPROVE_RETURN_TASK'],
          permissionsVersion: target.permissionsVersion,
        });
      expect(res.status).toBe(422);
    }

    // 2. Staff/admin permission rejected on Student
    const studentAdminRes = await request(app)
      .put(`/api/v1/admin/roles/${student.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: [...student.permissions.map((p) => p.code), 'MANAGE_COLLEGES'],
        permissionsVersion: student.permissionsVersion,
      });
    expect(studentAdminRes.status).toBe(422);

    // 3. Platform permission rejected on College Admin
    const caPlatformRes = await request(app)
      .put(`/api/v1/admin/roles/${collegeAdmin.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: [...collegeAdmin.permissions.map((p) => p.code), 'MANAGE_WORKFLOWS'],
        permissionsVersion: collegeAdmin.permissionsVersion,
      });
    expect(caPlatformRes.status).toBe(422);

    // 4. Retired READ_AUDIT_COLLEGE rejected on College Admin
    const caAuditRes = await request(app)
      .put(`/api/v1/admin/roles/${collegeAdmin.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: [...collegeAdmin.permissions.map((p) => p.code), 'READ_AUDIT_COLLEGE'],
        permissionsVersion: collegeAdmin.permissionsVersion,
      });
    expect(caAuditRes.status).toBe(422);

    // 5. Removing locked permissions from System Admin rejected
    const saLockoutRes = await request(app)
      .put(`/api/v1/admin/roles/${sysAdmin.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: sysAdmin.permissions
          .map((p) => p.code)
          .filter((c) => c !== 'MANAGE_ROLES_PERMISSIONS'),
        permissionsVersion: sysAdmin.permissionsVersion,
      });
    expect(saLockoutRes.status).toBe(422);

    // 6. Toggling "Not yet available" permission TRANSFER_RECORDS rejected
    const caNotYetRes = await request(app)
      .put(`/api/v1/admin/roles/${collegeAdmin.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: collegeAdmin.permissions
          .map((p) => p.code)
          .filter((c) => c !== 'TRANSFER_RECORDS'),
        permissionsVersion: collegeAdmin.permissionsVersion,
      });
    expect(caNotYetRes.status).toBe(422);

    // 7. Leaving a role with zero active permissions rejected
    const emptyRes = await request(app)
      .put(`/api/v1/admin/roles/${student.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: [],
        permissionsVersion: student.permissionsVersion,
      });
    expect(emptyRes.status).toBe(422);

    // 8. Removing SUBMIT_REQUEST or VIEW_OWN_REQUESTS from Student is locked with plain-language reason
    expect(student.constraints.lockedPermissions.map((l) => l.code)).toEqual(
      expect.arrayContaining(['SUBMIT_REQUEST', 'VIEW_OWN_REQUESTS'])
    );
    for (const lockedStudentPerm of ['SUBMIT_REQUEST', 'VIEW_OWN_REQUESTS']) {
      const res = await request(app)
        .put(`/api/v1/admin/roles/${student.roleId}/permissions`)
        .set('X-Requested-With', 'aau-clearance')
        .send({
          permissions: student.permissions
            .map((p) => p.code)
            .filter((c) => c !== lockedStudentPerm),
          permissionsVersion: student.permissionsVersion,
        });
      expect(res.status).toBe(422);
      expect(res.body.error.message).toMatch(/submit and track their clearance requests/i);
    }

    // 9. Removing VERIFY_PAYMENT_1 from Campus Police or VERIFY_PAYMENT_2 from Registrar while LOST_ID is active is blocked (409)
    const police = body.roles.find((r) => r.roleCode === ROLE_CODE.CAMPUS_POLICE_OFFICER);
    const registrar = body.roles.find((r) => r.roleCode === ROLE_CODE.REGISTRAR_OFFICER);
    expect(police.constraints.lockedPermissions.map((l) => l.code)).toContain('VERIFY_PAYMENT_1');
    expect(registrar.constraints.lockedPermissions.map((l) => l.code)).toContain('VERIFY_PAYMENT_2');

    const policeRemovePay = await request(app)
      .put(`/api/v1/admin/roles/${police.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: police.permissions.map((p) => p.code).filter((c) => c !== 'VERIFY_PAYMENT_1'),
        permissionsVersion: police.permissionsVersion,
      });
    expect(policeRemovePay.status).toBe(409);
    expect(policeRemovePay.body.error.message).toMatch(/Lost Student ID/i);

    const regRemovePay = await request(app)
      .put(`/api/v1/admin/roles/${registrar.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: registrar.permissions.map((p) => p.code).filter((c) => c !== 'VERIFY_PAYMENT_2'),
        permissionsVersion: registrar.permissionsVersion,
      });
    expect(regRemovePay.status).toBe(409);
    expect(regRemovePay.body.error.message).toMatch(/Lost Student ID/i);
  });

  it('blocks removing APPROVE_RETURN_TASK or VIEW_TASK_QUEUE when active workflows or open tasks depend on the role', async () => {
    const app = makeInjectedApp(env, ROLE_CODE.SYSTEM_ADMIN, sysAdminUserId);
    const { body } = await request(app).get('/api/v1/admin/roles');
    const deptRole = body.roles.find((r) => r.roleCode === ROLE_CODE.DEPARTMENT_OFFICER);

    // Active workflows seeded by coreFormCatalogMigration reference ROLE_DEPARTMENT_OFFICER
    expect(deptRole.activeWorkflowCount).toBeGreaterThan(0);
    expect(deptRole.constraints.lockedPermissions.map((l) => l.code)).toEqual(
      expect.arrayContaining(['APPROVE_RETURN_TASK', 'VIEW_TASK_QUEUE'])
    );

    const removeApproveRes = await request(app)
      .put(`/api/v1/admin/roles/${deptRole.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: ['VIEW_TASK_QUEUE'],
        permissionsVersion: deptRole.permissionsVersion,
      });
    expect(removeApproveRes.status).toBe(409);
    expect(removeApproveRes.body.error.message).toMatch(/active clearance workflow/i);

    const removeQueueRes = await request(app)
      .put(`/api/v1/admin/roles/${deptRole.roleId}/permissions`)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        permissions: ['APPROVE_RETURN_TASK'],
        permissionsVersion: deptRole.permissionsVersion,
      });
    expect(removeQueueRes.status).toBe(409);
    expect(removeQueueRes.body.error.message).toMatch(/active clearance workflow/i);

    // Also verify the open-task branch even when no ACTIVE workflow exists for a role:
    // Create a retired workflow stage + open PENDING task for ROLE_PROPERTY_OFFICER
    const propRole = body.roles.find((r) => r.roleCode === ROLE_CODE.PROPERTY_OFFICER);
    await pool.query(
      `UPDATE workflow_definition wd
          JOIN workflow_stage ws ON ws.workflow_id = wd.workflow_id
         SET wd.status = 'RETIRED'
       WHERE ws.responsible_role_id = ?`,
      [propRole.roleId]
    );

    // Insert a college, student, clearance_request, and a PENDING task for ROLE_PROPERTY_OFFICER
    const [colIns] = await pool.query(
      `INSERT INTO college (code, name_en, campus, status) VALUES ('STR', 'Strand Test College', '4 Kilo', 'ACTIVE')`
    );
    const collegeId = colIns.insertId;
    const [[propStage]] = await pool.query(
      `SELECT ws.stage_id, ws.workflow_id, wd.form_type_id, ws.office_type_id
         FROM workflow_stage ws
         JOIN workflow_definition wd ON wd.workflow_id = ws.workflow_id
        WHERE ws.responsible_role_id = ?
        LIMIT 1`,
      [propRole.roleId]
    );
    const [offIns] = await pool.query(
      `INSERT INTO office (college_id, office_type_id, title_en, scope_type, status, effective_from)
       VALUES (?, ?, 'Strand Property Office', 'COLLEGE', 'ACTIVE', CURDATE())`,
      [collegeId, propStage.office_type_id]
    );
    const officeId = offIns.insertId;
    const [progIns] = await pool.query(
      `INSERT INTO program (college_id, name_en, level, modality, status)
       VALUES (?, 'Strand Test BSc', 'UNDERGRADUATE', 'REGULAR', 'ACTIVE')`,
      [collegeId]
    );
    const programId = progIns.insertId;
    const [stuIns] = await pool.query(
      `INSERT INTO user_account (university_email, full_name, status)
       VALUES ('robel.ugr-4552-16@aau.edu.et', 'Robel Fekadu', 'ACTIVE')`
    );
    const studentUserId = stuIns.insertId;
    await pool.query(
      `INSERT INTO student_profile (user_id, student_number, college_id, program_id, modality, level)
       VALUES (?, 'UGR/4552/16', ?, ?, 'REGULAR', 'UNDERGRADUATE')`,
      [studentUserId, collegeId, programId]
    );
    const [reqIns] = await pool.query(
      `INSERT INTO clearance_request
         (reference_no, student_id, college_id, form_type_id, workflow_id, status)
       VALUES ('2026-UG-999901', ?, ?, ?, ?, 'IN_REVIEW')`,
      [studentUserId, collegeId, propStage.form_type_id, propStage.workflow_id]
    );
    const requestId = reqIns.insertId;
    const [taskIns] = await pool.query(
      `INSERT INTO clearance_task (request_id, stage_id, sequence_no, office_id, task_status)
       VALUES (?, ?, 1, ?, 'PENDING')`,
      [requestId, propStage.stage_id, officeId]
    );
    const taskId = taskIns.insertId;

    try {
      const checkOpenTaskRes = await request(app)
        .put(`/api/v1/admin/roles/${propRole.roleId}/permissions`)
        .set('X-Requested-With', 'aau-clearance')
        .send({
          permissions: ['VIEW_TASK_QUEUE'],
          permissionsVersion: propRole.permissionsVersion,
        });
      expect(checkOpenTaskRes.status).toBe(409);
      expect(checkOpenTaskRes.body.error.message).toMatch(/1 open task/i);

      // Complete the task -> now 0 active workflows and 0 open tasks -> removing APPROVE_RETURN_TASK succeeds and flips isApproving to false!
      await pool.query(`UPDATE clearance_task SET task_status = 'APPROVED' WHERE task_id = ?`, [taskId]);
      const allowRes = await request(app)
        .put(`/api/v1/admin/roles/${propRole.roleId}/permissions`)
        .set('X-Requested-With', 'aau-clearance')
        .send({
          permissions: ['VIEW_TASK_QUEUE'],
          permissionsVersion: propRole.permissionsVersion,
        });
      expect(allowRes.status).toBe(200);
      expect(allowRes.body.role.isApproving).toBe(false);

      // Restore property role back to default
      await request(app)
        .post(`/api/v1/admin/roles/${propRole.roleId}/permissions/reset`)
        .set('X-Requested-With', 'aau-clearance')
        .send({ permissionsVersion: allowRes.body.role.permissionsVersion });
    } finally {
      await pool.query('DELETE FROM clearance_task WHERE task_id = ?', [taskId]);
      await pool.query('DELETE FROM clearance_request WHERE request_id = ?', [requestId]);
      await pool.query('DELETE FROM student_profile WHERE user_id = ?', [studentUserId]);
      await pool.query('DELETE FROM user_account WHERE user_id = ?', [studentUserId]);
      await pool.query('DELETE FROM office WHERE office_id = ?', [officeId]);
      await pool.query('DELETE FROM program WHERE program_id = ?', [programId]);
      await pool.query('DELETE FROM college WHERE college_id = ?', [collegeId]);
      await pool.query(
        `UPDATE workflow_definition wd
            JOIN workflow_stage ws ON ws.workflow_id = wd.workflow_id
           SET wd.status = 'ACTIVE'
         WHERE ws.responsible_role_id = ?`,
        [propRole.roleId]
      );
    }
  });

  it('enforces optimistic concurrency under simultaneous Promise.all updates (409 on stale version)', async () => {
    const app = makeInjectedApp(env, ROLE_CODE.SYSTEM_ADMIN, sysAdminUserId);
    const { body } = await request(app).get('/api/v1/admin/roles');
    const caRole = body.roles.find((r) => r.roleCode === ROLE_CODE.COLLEGE_ADMIN);
    const currentCodes = caRole.permissions.map((p) => p.code);

    const [r1, r2] = await Promise.all([
      request(app)
        .put(`/api/v1/admin/roles/${caRole.roleId}/permissions`)
        .set('X-Requested-With', 'aau-clearance')
        .send({
          permissions: currentCodes.filter((c) => c !== 'SEND_REMINDER'),
          permissionsVersion: caRole.permissionsVersion,
        }),
      request(app)
        .put(`/api/v1/admin/roles/${caRole.roleId}/permissions`)
        .set('X-Requested-With', 'aau-clearance')
        .send({
          permissions: currentCodes.filter((c) => c !== 'MARK_RECORD_FILED'),
          permissionsVersion: caRole.permissionsVersion,
        }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const winner = r1.status === 200 ? r1 : r2;
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.body.error.message).toMatch(/another administrator/i);

    // Restore College Admin cleanly
    await request(app)
      .post(`/api/v1/admin/roles/${caRole.roleId}/permissions/reset`)
      .set('X-Requested-With', 'aau-clearance')
      .send({ permissionsVersion: winner.body.role.permissionsVersion });
  });
});
