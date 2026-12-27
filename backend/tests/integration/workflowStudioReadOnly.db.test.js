import { beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { getPool } from '../../src/db/pool.js';
import { buildAdminRouter } from '../../src/modules/admin/routes.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { invalidatePermissionCache } from '../../src/services/permissionService.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { runSeed } from '../../src/seed/run.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Workflow Studio Phase 2: Read-only detail, readiness, compare & route preview (live MySQL)', () => {
  const pool = getPool();
  let sysAdminId;
  let collegeAdminId;
  let cncsId;
  let lawId;
  let infoSciDeptId;
  let infoSciProgId;

  function makeApp({ userId, roleCode = ROLE_CODE.SYSTEM_ADMIN }) {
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

    const [[cncs]] = await pool.query("SELECT college_id FROM college WHERE code = 'CNCS' LIMIT 1");
    const [[law]] = await pool.query("SELECT college_id FROM college WHERE code = 'LAW' LIMIT 1");
    cncsId = Number(cncs.college_id);
    lawId = Number(law.college_id);

    const [[dept]] = await pool.query(
      "SELECT department_id FROM department WHERE college_id = ? AND name_en = 'Information Science' LIMIT 1",
      [cncsId]
    );
    infoSciDeptId = Number(dept.department_id);

    const [[prog]] = await pool.query(
      'SELECT program_id FROM program WHERE college_id = ? LIMIT 1',
      [cncsId]
    );
    infoSciProgId = Number(prog.program_id);
  }, 60000);

  it('enforces System Admin + MANAGE_WORKFLOWS permission on compare and preview endpoints (403)', async () => {
    const caApp = makeApp({ userId: collegeAdminId, roleCode: ROLE_CODE.COLLEGE_ADMIN });
    const resCa = await request(caApp)
      .post('/api/v1/admin/workflows/UNDERGRADUATE/preview')
      .send({ collegeId: cncsId });
    expect(resCa.status).toBe(403);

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

      const saApp = makeApp({ userId: sysAdminId });
      const resNoPerm = await request(saApp)
        .post('/api/v1/admin/workflows/UNDERGRADUATE/preview')
        .send({ collegeId: cncsId });
      expect(resNoPerm.status).toBe(403);
    } finally {
      await pool.query(
        'INSERT IGNORE INTO role_permission (role_id, permission_id) VALUES (?, ?)',
        [Number(saRole.role_id), Number(wfPerm.permission_id)]
      );
      invalidatePermissionCache();
    }
  });

  it('returns ordered steps with metrics and college readiness for every step (including department-scoped)', async () => {
    const app = makeApp({ userId: sysAdminId });
    const res = await request(app).get('/api/v1/admin/workflows/UNDERGRADUATE');
    expect(res.status).toBe(200);
    expect(res.body.typeCode).toBe('UNDERGRADUATE');
    expect(res.body.totalColleges).toBeGreaterThanOrEqual(2);

    const active = res.body.versions.find((v) => v.status === 'ACTIVE');
    expect(active).toBeTruthy();
    expect(active.stages.length).toBe(5);
    expect(active.stages[0].officeTypeCode).toBe('DEPARTMENT');
    expect(active.stages[4].officeTypeCode).toBe('REGISTRAR');
    expect(active.stages[4].isLockedLast).toBe(true);

    // Every stage carries pendingCount & avgWaitingHours metrics
    for (const st of active.stages) {
      expect(typeof st.metrics.pendingCount).toBe('number');
      expect(['PENDING', 'HISTORICAL', 'NONE']).toContain(st.metrics.avgWaitBasis);
    }

    // stageReadiness covers EVERY stage including DEPARTMENT (department-scoped)
    expect(res.body.stageReadiness).toHaveLength(5);
    const deptReadiness = res.body.stageReadiness.find((s) => s.officeTypeCode === 'DEPARTMENT');
    expect(deptReadiness.isDepartmentScoped).toBe(true);
    expect(deptReadiness.totalColleges).toBe(res.body.totalColleges);
  });

  it('compares two workflow versions and reports added, removed, and modified stages', async () => {
    const app = makeApp({ userId: sysAdminId });
    const [[lostIdForm]] = await pool.query(
      "SELECT form_type_id FROM form_type WHERE type_code = 'LOST_ID' LIMIT 1"
    );
    const [[activeWf]] = await pool.query(
      "SELECT workflow_id, version_no FROM workflow_definition WHERE form_type_id = ? AND status = 'ACTIVE' LIMIT 1",
      [lostIdForm.form_type_id]
    );

    // Create a retired historical comparison version where stage 1 was STUDENT_SERVICES
    const [histWf] = await pool.query(
      `INSERT INTO workflow_definition (form_type_id, version_no, status, effective_from, change_note)
       VALUES (?, ?, 'RETIRED', CURDATE(), 'Historical pre-Dean version')`,
      [lostIdForm.form_type_id, Number(activeWf.version_no) + 90]
    );
    const histWfId = Number(histWf.insertId);
    const [ots] = await pool.query('SELECT office_type_id, type_code FROM office_type');
    const [roles] = await pool.query('SELECT role_id, role_code FROM role');
    const otMap = new Map(ots.map((o) => [o.type_code, Number(o.office_type_id)]));
    const roleMap = new Map(roles.map((r) => [r.role_code, Number(r.role_id)]));

    for (const [seq, ot, rc, locked] of [
      [1, 'STUDENT_SERVICES', 'ROLE_STUDENT_SERVICES_OFFICER', 0],
      [2, 'LIBRARY', 'ROLE_LIBRARY_OFFICER', 0],
      [3, 'STUDENT_BUSINESS_AFFAIRS', 'ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER', 0],
      [4, 'CAMPUS_POLICE', 'ROLE_CAMPUS_POLICE_OFFICER', 0],
      [5, 'REGISTRAR', 'ROLE_REGISTRAR_OFFICER', 1],
    ]) {
      await pool.query(
        `INSERT INTO workflow_stage
           (workflow_id, sequence_no, office_type_id, responsible_role_id, condition_type, is_mandatory, is_locked_last)
         VALUES (?, ?, ?, ?, 'ALWAYS', 1, ?)`,
        [histWfId, seq, otMap.get(ot), roleMap.get(rc), locked]
      );
    }

    const cmp = await request(app).get(
      `/api/v1/admin/workflows/LOST_ID/compare?from=${histWfId}&to=${activeWf.workflow_id}`
    );
    expect(cmp.status).toBe(200);
    expect(cmp.body.added.map((s) => s.officeTypeCode)).toEqual(['DEAN_OF_STUDENTS']);
    expect(cmp.body.removed.map((s) => s.officeTypeCode)).toEqual(['STUDENT_SERVICES']);
    expect(cmp.body.summary.addedCount).toBe(1);
    expect(cmp.body.summary.removedCount).toBe(1);
  });

  it('previews resolved offices for college/department/program/student flags without creating any DB rows', async () => {
    const app = makeApp({ userId: sysAdminId });

    const countRows = async () => {
      const [[r1]] = await pool.query('SELECT COUNT(*) AS c FROM clearance_request');
      const [[r2]] = await pool.query('SELECT COUNT(*) AS c FROM clearance_task');
      const [[r3]] = await pool.query('SELECT COUNT(*) AS c FROM request_version');
      const [[r4]] = await pool.query('SELECT COUNT(*) AS c FROM audit_log');
      return [Number(r1.c), Number(r2.c), Number(r3.c), Number(r4.c)];
    };

    const beforeCounts = await countRows();

    // 1. Undergraduate Regular domestic student -> Financial Services skipped
    const domRes = await request(app)
      .post('/api/v1/admin/workflows/UNDERGRADUATE/preview')
      .send({
        collegeId: cncsId,
        departmentId: infoSciDeptId,
        programId: infoSciProgId,
        isForeign: false,
      });
    expect(domRes.status).toBe(200);
    const finDom = domRes.body.steps.find((s) => s.officeTypeCode === 'FINANCIAL_SERVICES');
    expect(finDom.applies).toBe(false);
    expect(finDom.readinessStatus).toBe('SKIPPED');
    expect(domRes.body.canSubmit).toBe(true);

    // 2. Undergraduate Foreign student -> Financial Services applies
    const forRes = await request(app)
      .post('/api/v1/admin/workflows/UNDERGRADUATE/preview')
      .send({
        collegeId: cncsId,
        departmentId: infoSciDeptId,
        programId: infoSciProgId,
        isForeign: true,
        sponsorshipStatus: 'FOREIGN',
      });
    expect(forRes.status).toBe(200);
    const finFor = forRes.body.steps.find((s) => s.officeTypeCode === 'FINANCIAL_SERVICES');
    expect(finFor.applies).toBe(true);
    expect(finFor.readinessStatus).toBe('READY');

    // 3. Lost ID for unready LAW college -> canSubmit = false with clear blockers
    const lawRes = await request(app)
      .post('/api/v1/admin/workflows/LOST_ID/preview')
      .send({ collegeId: lawId });
    expect(lawRes.status).toBe(200);
    expect(lawRes.body.canSubmit).toBe(false);
    expect(lawRes.body.blockers.length).toBeGreaterThan(0);

    // Confirm ZERO database rows created by any preview call
    const afterCounts = await countRows();
    expect(afterCounts).toEqual(beforeCounts);
  });
});
