import { beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { getPool } from '../../src/db/pool.js';
import { buildAdminRouter } from '../../src/modules/admin/routes.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { resolveStageOffice } from '../../src/engine/routeResolver.js';
import { invalidatePermissionCache } from '../../src/services/permissionService.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { runSeed } from '../../src/seed/run.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Workflow Studio Phase 1: Cross-College Offices (live MySQL)', () => {
  const pool = getPool();
  let sysAdminId;
  let collegeAdminId;
  let libOtId;
  let registrarOtId;
  let kennedyOfficeId;
  let collegeLibOfficeId;
  let gradFormId;
  let ugFormId;

  function makeApp({ userId, roleCode = ROLE_CODE.SYSTEM_ADMIN, permissions = ['MANAGE_WORKFLOWS'] }) {
    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/admin',
      buildAdminRouter({
        sessionMiddleware: (req, _res, next) => {
          req.auth = {
            userId,
            primaryRoleCode: roleCode,
            actingRoleCode: roleCode,
            roleCodes: [roleCode],
            effectivePermissions: permissions,
          };
          next();
        },
        env: { PERMISSIONS_ENFORCEMENT: 'database' },
      })
    );
    app.use(errorHandler);
    return app;
  }

  beforeAll(async () => {
    await resetTestDatabase();
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
    await runSeed();

    const [[sa]] = await pool.query(
      "SELECT user_id FROM user_account WHERE university_email = 'fikadu.tessema@aau.edu.et' LIMIT 1"
    );
    const [[ca]] = await pool.query(
      "SELECT user_id FROM user_account WHERE university_email = 'samuel.mekonnen@aau.edu.et' LIMIT 1"
    );
    sysAdminId = Number(sa.user_id);
    collegeAdminId = Number(ca.user_id);

    const [[libOt]] = await pool.query(
      "SELECT office_type_id FROM office_type WHERE type_code = 'LIBRARY' LIMIT 1"
    );
    const [[regOt]] = await pool.query(
      "SELECT office_type_id FROM office_type WHERE type_code = 'REGISTRAR' LIMIT 1"
    );
    libOtId = Number(libOt.office_type_id);
    registrarOtId = Number(regOt.office_type_id);

    const [[ken]] = await pool.query(
      "SELECT office_id FROM office WHERE scope_type = 'CROSS_COLLEGE' AND office_type_id = ? LIMIT 1",
      [libOtId]
    );
    const [[colLib]] = await pool.query(
      "SELECT office_id FROM office WHERE scope_type = 'COLLEGE' AND office_type_id = ? LIMIT 1",
      [libOtId]
    );
    kennedyOfficeId = Number(ken.office_id);
    collegeLibOfficeId = Number(colLib.office_id);

    const [[grad]] = await pool.query(
      "SELECT form_type_id FROM form_type WHERE type_code = 'GRADUATE' LIMIT 1"
    );
    const [[ug]] = await pool.query(
      "SELECT form_type_id FROM form_type WHERE type_code = 'UNDERGRADUATE' LIMIT 1"
    );
    gradFormId = Number(grad.form_type_id);
    ugFormId = Number(ug.form_type_id);
  }, 60000);

  it('blocks non-System-Admin and System Admin without MANAGE_WORKFLOWS permission (403)', async () => {
    const caApp = makeApp({
      userId: collegeAdminId,
      roleCode: ROLE_CODE.COLLEGE_ADMIN,
      permissions: ['MANAGE_OFFICES_OFFICERS'],
    });
    const resCa = await request(caApp).get('/api/v1/admin/cross-college-scopes');
    expect(resCa.status).toBe(403);

    // Remove MANAGE_WORKFLOWS from ROLE_SYSTEM_ADMIN in DB, verify 403, then restore
    const [[saRole]] = await pool.query(
      "SELECT role_id FROM role WHERE role_code = 'ROLE_SYSTEM_ADMIN' LIMIT 1"
    );
    const [[wfPerm]] = await pool.query(
      "SELECT permission_id FROM permission WHERE permission_code = 'MANAGE_WORKFLOWS' LIMIT 1"
    );
    try {
      await pool.query(
        'DELETE FROM role_permission WHERE role_id = ? AND permission_id = ?',
        [Number(saRole.role_id), Number(wfPerm.permission_id)]
      );
      invalidatePermissionCache();
      const noPermApp = makeApp({
        userId: sysAdminId,
        roleCode: ROLE_CODE.SYSTEM_ADMIN,
        permissions: ['MONITOR_AGGREGATES'],
      });
      const resNoPerm = await request(noPermApp).get('/api/v1/admin/cross-college-scopes/coverage');
      expect(resNoPerm.status).toBe(403);
    } finally {
      await pool.query(
        'INSERT IGNORE INTO role_permission (role_id, permission_id) VALUES (?, ?)',
        [Number(saRole.role_id), Number(wfPerm.permission_id)]
      );
      invalidatePermissionCache();
    }
  });

  it('enforces server-side rule validation: office must be active, cross-college, matching office type, and non-conflicting', async () => {
    const app = makeApp({ userId: sysAdminId });

    // 1. College-scoped office rejected
    const resCollegeOffice = await request(app).post('/api/v1/admin/cross-college-scopes').send({
      officeId: collegeLibOfficeId,
      officeTypeId: libOtId,
      formTypeId: ugFormId,
      appliesTo: 'CAMPUS',
      campus: '4 Kilo',
    });
    expect(resCollegeOffice.status).toBe(422);
    expect(resCollegeOffice.body.error?.message).toMatch(/cross-college/i);

    // 2. Mismatched office type rejected
    const resWrongType = await request(app).post('/api/v1/admin/cross-college-scopes').send({
      officeId: kennedyOfficeId,
      officeTypeId: registrarOtId,
      formTypeId: ugFormId,
      appliesTo: 'ALL_COLLEGES',
    });
    expect(resWrongType.status).toBe(422);
    expect(resWrongType.body.error?.message).toMatch(/does not match/i);

    // 3. Inactive cross-college office rejected
    const [inactRes] = await pool.query(
      `INSERT INTO office (college_id, office_type_id, scope_type, title_en, status, effective_from)
       VALUES (NULL, ?, 'CROSS_COLLEGE', 'Inactive Cross Library', 'INACTIVE', CURDATE())`,
      [libOtId]
    );
    const inactiveOfficeId = Number(inactRes.insertId);
    const resInactive = await request(app).post('/api/v1/admin/cross-college-scopes').send({
      officeId: inactiveOfficeId,
      officeTypeId: libOtId,
      formTypeId: ugFormId,
      appliesTo: 'CAMPUS',
      campus: '4 Kilo',
    });
    expect(resInactive.status).toBe(409);
    expect(resInactive.body.error?.message).toMatch(/inactive/i);

    // 4. Conflicting active rule rejected (GRADUATE + LIBRARY + ALL_COLLEGES already active)
    const resConflict = await request(app).post('/api/v1/admin/cross-college-scopes').send({
      officeId: kennedyOfficeId,
      officeTypeId: libOtId,
      formTypeId: gradFormId,
      appliesTo: 'ALL_COLLEGES',
    });
    expect(resConflict.status).toBe(409);
    expect(resConflict.body.error?.message).toMatch(/already exists/i);
  });

  it('creates, edits, deactivates, reactivates rules with audit logs, never hard deletes, and returns coverage grid', async () => {
    const app = makeApp({ userId: sysAdminId });

    // Create a new campus rule (4 Kilo for UNDERGRADUATE)
    const created = await request(app).post('/api/v1/admin/cross-college-scopes').send({
      officeId: kennedyOfficeId,
      officeTypeId: libOtId,
      formTypeId: ugFormId,
      appliesTo: 'CAMPUS',
      campus: '4 Kilo',
    });
    expect(created.status).toBe(201);
    const scopeId = created.body.scopeId;
    expect(scopeId).toBeGreaterThan(0);

    // Edit campus to '5 Kilo'
    const updated = await request(app).patch(`/api/v1/admin/cross-college-scopes/${scopeId}`).send({
      officeId: kennedyOfficeId,
      officeTypeId: libOtId,
      formTypeId: ugFormId,
      appliesTo: 'CAMPUS',
      campus: '5 Kilo',
    });
    expect(updated.status).toBe(200);
    expect(updated.body.campus).toBe('5 Kilo');

    // Deactivate (soft)
    const deact = await request(app)
      .patch(`/api/v1/admin/cross-college-scopes/${scopeId}/status`)
      .send({ status: 'INACTIVE' });
    expect(deact.status).toBe(200);
    expect(deact.body.status).toBe('INACTIVE');

    // Row still exists in DB (never hard deleted)
    const [[rowStillExists]] = await pool.query(
      'SELECT status FROM cross_college_scope WHERE scope_id = ?',
      [scopeId]
    );
    expect(rowStillExists.status).toBe('INACTIVE');

    // Reactivate
    const react = await request(app)
      .patch(`/api/v1/admin/cross-college-scopes/${scopeId}/status`)
      .send({ status: 'ACTIVE' });
    expect(react.status).toBe(200);
    expect(react.body.status).toBe('ACTIVE');

    // Audit trail recorded all 4 actions
    const [audits] = await pool.query(
      `SELECT action FROM audit_log WHERE entity_type = 'CROSS_COLLEGE_SCOPE' AND entity_id = ? ORDER BY audit_id ASC`,
      [scopeId]
    );
    expect(audits.map((a) => a.action)).toEqual([
      'CROSS_COLLEGE_RULE_CREATED',
      'CROSS_COLLEGE_RULE_UPDATED',
      'CROSS_COLLEGE_RULE_DEACTIVATED',
      'CROSS_COLLEGE_RULE_ACTIVATED',
    ]);

    // Clean up test rule to INACTIVE so coverage reflects standard rules
    await request(app)
      .patch(`/api/v1/admin/cross-college-scopes/${scopeId}/status`)
      .send({ status: 'INACTIVE' });

    // Coverage grid resolves offices using real resolver
    const cov = await request(app).get('/api/v1/admin/cross-college-scopes/coverage');
    expect(cov.status).toBe(200);
    expect(cov.body.colleges.length).toBeGreaterThanOrEqual(2);
    const lostIdGrid = cov.body.forms.find((f) => f.typeCode === 'LOST_ID');
    const libRow = lostIdGrid.stages.find((s) => s.officeTypeCode === 'LIBRARY');
    expect(libRow.cells.every((c) => c.officeId === kennedyOfficeId && c.isCrossCollege)).toBe(true);
  });

  it('resolves cross-college rules deterministically: exact CAMPUS beats ALL_COLLEGES, tie-broken by lowest scope_id', () => {
    const stage = { office_type_id: 4, office_type_code: 'LIBRARY', is_department_scoped: 0 };
    const offices = [
      { office_id: 10, office_type_id: 4, scope_type: 'CROSS_COLLEGE', status: 'ACTIVE', title_en: 'All-Colleges Lib' },
      { office_id: 20, office_type_id: 4, scope_type: 'CROSS_COLLEGE', status: 'ACTIVE', title_en: '6 Kilo Campus Lib' },
    ];
    const scopes = [
      { scope_id: 1, office_id: 10, form_type_id: 1, office_type_id: 4, applies_to: 'ALL_COLLEGES', campus: null, status: 'ACTIVE' },
      { scope_id: 2, office_id: 20, form_type_id: 1, office_type_id: 4, applies_to: 'CAMPUS', campus: '6 Kilo', status: 'ACTIVE' },
    ];
    const res = resolveStageOffice({
      stage,
      formTypeId: 1,
      formTypeCode: 'UNDERGRADUATE',
      student: { college: { collegeId: 2, campus: '6 Kilo' }, departmentId: null },
      offices,
      crossCollegeScopes: scopes,
    });
    expect(res.office?.office_id).toBe(20);
  });

  it('previews affected colleges for standard Kennedy rules, applies cleanly without altering submitted tasks, and refuses if no Kennedy office exists', async () => {
    const app = makeApp({ userId: sysAdminId });

    // Snapshot existing submitted clearance_task office assignments
    const [tasksBefore] = await pool.query(
      'SELECT task_id, office_id FROM clearance_task ORDER BY task_id ASC'
    );

    // Ensure 6 Kilo college (CSS) has a college-level Library office so activating the 6 Kilo
    // Kennedy rule visibly shifts CSS's Undergraduate/Evening routing in affectedColleges.
    const [[cssCol]] = await pool.query("SELECT college_id FROM college WHERE code = 'CSS' LIMIT 1");
    await pool.query(
      `INSERT INTO office (college_id, office_type_id, scope_type, title_en, status, effective_from)
       VALUES (?, ?, 'COLLEGE', 'CSS College Library', 'ACTIVE', CURDATE())`,
      [Number(cssCol.college_id), libOtId]
    );

    // Deactivate all existing LIBRARY cross_college_scope rules so preview shows real changes
    await pool.query(
      "UPDATE cross_college_scope SET status = 'INACTIVE' WHERE office_type_id = ?",
      [libOtId]
    );

    // Dry-run preview shows 4 planned rules + affected colleges, without modifying DB
    const preview = await request(app)
      .post('/api/v1/admin/cross-college-scopes/kennedy-standard')
      .send({ dryRun: true });
    expect(preview.status).toBe(200);
    expect(preview.body.dryRun).toBe(true);
    expect(preview.body.plannedRules).toHaveLength(4);
    expect(preview.body.affectedColleges.length).toBeGreaterThan(0);

    const [[activeCountAfterPreview]] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM cross_college_scope WHERE office_type_id = ? AND status = 'ACTIVE'",
      [libOtId]
    );
    expect(Number(activeCountAfterPreview.cnt)).toBe(0);

    // Confirmed apply activates all 4 rules and writes audit entry
    const applied = await request(app)
      .post('/api/v1/admin/cross-college-scopes/kennedy-standard')
      .send({ dryRun: false });
    expect(applied.status).toBe(200);
    expect(applied.body.dryRun).toBe(false);

    const [[activeCountAfterApply]] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM cross_college_scope WHERE office_type_id = ? AND status = 'ACTIVE'",
      [libOtId]
    );
    expect(Number(activeCountAfterApply.cnt)).toBe(4);

    // Submitted tasks untouched
    const [tasksAfter] = await pool.query(
      'SELECT task_id, office_id FROM clearance_task ORDER BY task_id ASC'
    );
    expect(tasksAfter).toEqual(tasksBefore);

    // If no active cross-college Library office exists -> refuses clearly, does NOT create one silently
    await pool.query(
      "UPDATE office SET status = 'INACTIVE' WHERE scope_type = 'CROSS_COLLEGE' AND office_type_id = ?",
      [libOtId]
    );
    const [[officeCountBefore]] = await pool.query('SELECT COUNT(*) AS cnt FROM office');
    const missingRes = await request(app)
      .post('/api/v1/admin/cross-college-scopes/kennedy-standard')
      .send({ dryRun: true });
    expect(missingRes.status).toBe(409);
    expect(missingRes.body.error?.message).toMatch(/No active cross-college Kennedy Library office/i);
    const [[officeCountAfter]] = await pool.query('SELECT COUNT(*) AS cnt FROM office');
    expect(Number(officeCountAfter.cnt)).toBe(Number(officeCountBefore.cnt));

    // Restore Kennedy office to ACTIVE
    await pool.query("UPDATE office SET status = 'ACTIVE' WHERE office_id = ?", [kennedyOfficeId]);
  });
});
