import { beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { getPool } from '../../src/db/pool.js';
import { buildAdminRouter } from '../../src/modules/admin/routes.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { workflowEngine } from '../../src/engine/index.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { ensureCoreFormWorkflowCatalog } from '../../src/db/coreFormCatalogMigration.js';
import { runSeed } from '../../src/seed/run.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Workflow Studio Phase 3: Draft editor, pre-publish checks, stale draft, atomic publish & restart safety (live MySQL)', () => {
  const pool = getPool();
  let sysAdminId;
  let cncsStudentId;
  let otMap;
  let roleMap;

  function makeApp(userId = sysAdminId, roleCode = ROLE_CODE.SYSTEM_ADMIN) {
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

    await pool.query(
      `INSERT INTO reference_counter (form_type_id, ref_year, last_serial)
       SELECT form_type_id, YEAR(UTC_TIMESTAMP()), 30
         FROM form_type
       ON DUPLICATE KEY UPDATE last_serial = GREATEST(last_serial, 30)`
    );

    const [[sa]] = await pool.query(
      "SELECT user_id FROM user_account WHERE university_email = 'fikadu.tessema@aau.edu.et' LIMIT 1"
    );
    const [[stu]] = await pool.query(
      "SELECT user_id FROM user_account WHERE university_email = 'natnael.girma@aau.edu.et' LIMIT 1"
    );
    sysAdminId = Number(sa.user_id);
    cncsStudentId = Number(stu.user_id);

    const [ots] = await pool.query('SELECT office_type_id, type_code, default_role_id FROM office_type');
    const [roles] = await pool.query('SELECT role_id, role_code FROM role');
    otMap = new Map(ots.map((o) => [o.type_code, { id: Number(o.office_type_id), roleId: Number(o.default_role_id) }]));
    roleMap = new Map(roles.map((r) => [r.role_code, Number(r.role_id)]));
  }, 60000);

  it('refuses editing ACTIVE workflows directly and validates Registrar last, duplicates, permitted roles, and Lost ID Campus Police rule', async () => {
    const app = makeApp();

    // 1. Direct edit on ACTIVE workflow is blocked (409)
    const detail = await request(app).get('/api/v1/admin/workflows/LOST_ID');
    const activeWf = detail.body.versions.find((v) => v.status === 'ACTIVE');
    const directEdit = await request(app)
      .put(`/api/v1/admin/workflows/versions/${activeWf.workflowId}/stages`)
      .send({
        stages: [
          {
            officeTypeId: otMap.get('REGISTRAR').id,
            responsibleRoleId: otMap.get('REGISTRAR').roleId,
            isLockedLast: true,
          },
        ],
      });
    expect(directEdit.status).toBe(409);

    // 2. Create draft for LOST_ID
    const draftRes = await request(app).post('/api/v1/admin/workflows/LOST_ID/drafts').send({});
    expect(draftRes.status).toBe(201);
    const draftId = draftRes.body.workflowId;

    // 3. Reject missing Registrar last
    const noReg = await request(app)
      .put(`/api/v1/admin/workflows/versions/${draftId}/stages`)
      .send({
        stages: [
          {
            officeTypeId: otMap.get('CAMPUS_POLICE').id,
            responsibleRoleId: otMap.get('CAMPUS_POLICE').roleId,
            isLockedLast: false,
          },
        ],
      });
    expect(noReg.status).toBe(422);
    expect(noReg.body.error?.message).toMatch(/Registrar Office/i);

    // 4. Reject duplicate office type
    const dup = await request(app)
      .put(`/api/v1/admin/workflows/versions/${draftId}/stages`)
      .send({
        stages: [
          { officeTypeId: otMap.get('CAMPUS_POLICE').id, responsibleRoleId: otMap.get('CAMPUS_POLICE').roleId },
          { officeTypeId: otMap.get('CAMPUS_POLICE').id, responsibleRoleId: otMap.get('CAMPUS_POLICE').roleId },
          { officeTypeId: otMap.get('REGISTRAR').id, responsibleRoleId: otMap.get('REGISTRAR').roleId, isLockedLast: true },
        ],
      });
    expect(dup.status).toBe(422);
    expect(dup.body.error?.message).toMatch(/duplicate/i);

    // 5. Reject non-permitted / non-approving role (System Admin or mismatched role)
    const badRole = await request(app)
      .put(`/api/v1/admin/workflows/versions/${draftId}/stages`)
      .send({
        stages: [
          { officeTypeId: otMap.get('CAMPUS_POLICE').id, responsibleRoleId: roleMap.get('ROLE_SYSTEM_ADMIN') },
          { officeTypeId: otMap.get('REGISTRAR').id, responsibleRoleId: otMap.get('REGISTRAR').roleId, isLockedLast: true },
        ],
      });
    expect(badRole.status).toBe(422);
    expect(badRole.body.error?.message).toMatch(/not an approving officer role/i);

    // 6. Reject Lost ID without Campus Police before Registrar
    const noPolice = await request(app)
      .put(`/api/v1/admin/workflows/versions/${draftId}/stages`)
      .send({
        stages: [
          { officeTypeId: otMap.get('DEAN_OF_STUDENTS').id, responsibleRoleId: otMap.get('DEAN_OF_STUDENTS').roleId },
          { officeTypeId: otMap.get('REGISTRAR').id, responsibleRoleId: otMap.get('REGISTRAR').roleId, isLockedLast: true },
        ],
      });
    expect(noPolice.status).toBe(422);
    expect(noPolice.body.error?.message).toMatch(/Campus Police/i);

    // Clean up draft
    const delRes = await request(app).delete(`/api/v1/admin/workflows/versions/${draftId}`);
    expect(delRes.status).toBe(200);
  });

  it('blocks stale draft publish when another newer version was published first, enforces unready-college confirmation, preserves submitted requests, restores old version, and survives restarts', async () => {
    const app = makeApp();

    // Submit an Undergraduate request on the CURRENT active version before any edits
    await pool.query(
      `UPDATE clearance_request cr
         JOIN form_type ft ON ft.form_type_id = cr.form_type_id
          SET cr.status = 'CANCELLED'
        WHERE cr.student_id = ? AND ft.type_code = 'UNDERGRADUATE' AND cr.status IN ('DRAFT','IN_REVIEW','RETURNED')`,
      [cncsStudentId]
    );
    const oldSub = await workflowEngine.createDraft({
      studentId: cncsStudentId,
      formTypeCode: 'UNDERGRADUATE',
    });
    const oldWorkflowId = oldSub.workflowId;
    await pool.query(
      `UPDATE request_version
          SET field_data = JSON_MERGE_PATCH(COALESCE(field_data, JSON_OBJECT()), CAST(? AS JSON))
        WHERE request_id = ? AND kind = 'DRAFT'`,
      [JSON.stringify({ last_class_date: '2026-12-01', withdrawal_reason: 'GRADUATION' }), oldSub.requestId]
    );
    await workflowEngine.submit({ requestId: oldSub.requestId, studentId: cncsStudentId });

    // Admin A creates Draft 1 (v2)
    const draftA = await request(app).post('/api/v1/admin/workflows/UNDERGRADUATE/drafts').send({});
    expect(draftA.status).toBe(201);
    const draftAId = draftA.body.workflowId;

    // Admin B creates Draft 2 (v3) and modifies steps (reorders Library before Student Services)
    const draftB = await request(app).post('/api/v1/admin/workflows/UNDERGRADUATE/drafts').send({});
    expect(draftB.status).toBe(201);
    const draftBId = draftB.body.workflowId;

    const customStages = [
      { officeTypeId: otMap.get('DEPARTMENT').id, responsibleRoleId: otMap.get('DEPARTMENT').roleId },
      { officeTypeId: otMap.get('LIBRARY').id, responsibleRoleId: otMap.get('LIBRARY').roleId },
      { officeTypeId: otMap.get('STUDENT_SERVICES').id, responsibleRoleId: otMap.get('STUDENT_SERVICES').roleId },
      { officeTypeId: otMap.get('REGISTRAR').id, responsibleRoleId: otMap.get('REGISTRAR').roleId, isLockedLast: true },
    ];
    const saveB = await request(app)
      .put(`/api/v1/admin/workflows/versions/${draftBId}/stages`)
      .send({ stages: customStages });
    expect(saveB.status).toBe(200);

    // Pre-publish check returns diff & unreadyColleges
    const checkB = await request(app).post(`/api/v1/admin/workflows/versions/${draftBId}/check`);
    expect(checkB.status).toBe(200);
    expect(checkB.body.valid).toBe(true);
    expect(checkB.body.isStale).toBe(false);

    // If unready colleges exist, publishing WITHOUT confirmUnreadyColleges is rejected (409)
    if (checkB.body.unreadyColleges.length > 0) {
      const blockedPub = await request(app)
        .post(`/api/v1/admin/workflows/versions/${draftBId}/publish`)
        .send({ changeNote: 'Reorder Library before Student Services', confirmUnreadyColleges: false });
      expect(blockedPub.status).toBe(409);
    }

    // Publishing WITH explicit confirmation succeeds atomically
    const pubB = await request(app)
      .post(`/api/v1/admin/workflows/versions/${draftBId}/publish`)
      .send({ changeNote: 'Reorder Library before Student Services', confirmUnreadyColleges: true });
    expect(pubB.status).toBe(200);
    expect(pubB.body.status).toBe('ACTIVE');

    // Old active version is now RETIRED, and already-submitted request STILL points to oldWorkflowId
    const [[oldWfRow]] = await pool.query(
      'SELECT status FROM workflow_definition WHERE workflow_id = ?',
      [oldWorkflowId]
    );
    expect(oldWfRow.status).toBe('RETIRED');
    const [[oldReqRow]] = await pool.query(
      'SELECT workflow_id FROM clearance_request WHERE request_id = ?',
      [oldSub.requestId]
    );
    expect(Number(oldReqRow.workflow_id)).toBe(oldWorkflowId);

    // Stale Draft A (created BEFORE Draft B was published) MUST BE REFUSED (409)!
    const staleCheck = await request(app).post(`/api/v1/admin/workflows/versions/${draftAId}/check`);
    expect(staleCheck.status).toBe(200);
    expect(staleCheck.body.isStale).toBe(true);
    expect(staleCheck.body.valid).toBe(false);

    const stalePub = await request(app)
      .post(`/api/v1/admin/workflows/versions/${draftAId}/publish`)
      .send({ changeNote: 'Stale draft attempt', confirmUnreadyColleges: true });
    expect(stalePub.status).toBe(409);
    expect(stalePub.body.error?.message).toMatch(/newer workflow version/i);

    // RESTART SAFETY TEST: re-run startup migrations + core catalog + verify admin's published v3 stays ACTIVE!
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
    await ensureCoreFormWorkflowCatalog(pool);

    const afterRestart = await request(app).get('/api/v1/admin/workflows/UNDERGRADUATE');
    const activeAfterRestart = afterRestart.body.versions.find((v) => v.status === 'ACTIVE');
    expect(Number(activeAfterRestart.workflowId)).toBe(draftBId);
    expect(activeAfterRestart.stages.map((s) => s.officeTypeCode)).toEqual([
      'DEPARTMENT',
      'LIBRARY',
      'STUDENT_SERVICES',
      'REGISTRAR',
    ]);

    // RESTORE OLD VERSION: copy retired v1 into a new DRAFT
    const restored = await request(app)
      .post('/api/v1/admin/workflows/UNDERGRADUATE/drafts')
      .send({ sourceWorkflowId: oldWorkflowId });
    expect(restored.status).toBe(201);
    expect(restored.body.status).toBe('DRAFT');
    expect(restored.body.changeNote).toMatch(/Restored from v1/i);

    // Audit entries recorded for draft create, update, publish, and restore
    const [audits] = await pool.query(
      `SELECT action FROM audit_log
        WHERE entity_type = 'WORKFLOW_DEFINITION'
          AND action IN ('WORKFLOW_DRAFT_CREATED','WORKFLOW_DRAFT_UPDATED','WORKFLOW_PUBLISHED','WORKFLOW_VERSION_RESTORED_TO_DRAFT')`
    );
    const actions = new Set(audits.map((a) => a.action));
    expect(actions.has('WORKFLOW_DRAFT_CREATED')).toBe(true);
    expect(actions.has('WORKFLOW_DRAFT_UPDATED')).toBe(true);
    expect(actions.has('WORKFLOW_PUBLISHED')).toBe(true);
    expect(actions.has('WORKFLOW_VERSION_RESTORED_TO_DRAFT')).toBe(true);
  });
});
