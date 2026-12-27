import { beforeAll, describe, expect, it } from 'vitest';
import { getPool } from '../../src/db/pool.js';
import { workflowEngine } from '../../src/engine/index.js';
import { getWorkflowDetail } from '../../src/modules/admin/service.js';
import { createAdminOffice } from '../../src/modules/admin/officeService.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { ensureCoreFormWorkflowCatalog } from '../../src/db/coreFormCatalogMigration.js';
import { runSeed } from '../../src/seed/run.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';
import { ROLE_CODE } from '../../src/config/constants.js';

const dbReady = await isDatabaseAvailable();

async function fillLostIdDraftAndPoliceReceipt(pool, { requestId, studentId }) {
  await pool.query(
    `UPDATE request_version
        SET field_data = JSON_MERGE_PATCH(
              COALESCE(field_data, JSON_OBJECT()),
              CAST(? AS JSON)
            )
      WHERE request_id = ? AND kind = 'DRAFT'`,
    [
      JSON.stringify({
        loss_date: '2026-12-01',
        loss_place: 'Arat Kilo Campus',
        loss_circumstances: 'Lost ID card near library entrance',
        loss_declaration: true,
      }),
      requestId,
    ]
  );

  const [[payRow]] = await pool.query(
    `SELECT pr.payment_id
       FROM payment_record pr
       JOIN payment_type pt ON pt.payment_type_id = pr.payment_type_id
      WHERE pr.request_id = ? AND pt.payment_code = 'WOREDA_POLICE'
      LIMIT 1`,
    [requestId]
  );
  const paymentId = Number(payRow.payment_id);

  await pool.query(
    `INSERT INTO uploaded_file (purpose, request_id, payment_id, uploaded_by, original_name, stored_path, mime_type, size_bytes, checksum_sha256)
     VALUES ('PAYMENT_EVIDENCE', ?, ?, ?, 'police-receipt.png', 'test/police-receipt.png', 'image/png', 128, ?)`,
    [requestId, paymentId, studentId, 'a'.repeat(64)]
  );

  await pool.query(
    `UPDATE payment_record
        SET station = 'Arada Sub-City Police',
            receipt_no = 'POL-2026-9981',
            receipt_date = '2026-12-02',
            amount_entered = 300
      WHERE payment_id = ?`,
    [paymentId]
  );
}

describe.skipIf(!dbReady)('Task 1: Dean of Students separate office & Lost ID v2 workflow (DB)', () => {
  const pool = getPool();
  let cncsStudentId;
  let cncsStudent2Id;
  let cssStudentId;
  let deanOfficerId;
  let studentServicesOfficerId;
  let libraryOfficerId;
  let sbaOfficerId;
  let policeOfficerId;
  let registrarOfficerId;
  let sysAdminId;

  beforeAll(async () => {
    await resetTestDatabase();
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
    await runSeed();

    // Advance reference_counter past seeded request reference numbers
    await pool.query(
      `INSERT INTO reference_counter (form_type_id, ref_year, last_serial)
       SELECT form_type_id, YEAR(UTC_TIMESTAMP()), 10
         FROM form_type
       ON DUPLICATE KEY UPDATE last_serial = GREATEST(last_serial, 10)`
    );

    const getUid = async (email) => {
      const [[row]] = await pool.query(
        'SELECT user_id FROM user_account WHERE university_email = ? LIMIT 1',
        [email]
      );
      return Number(row.user_id);
    };

    cncsStudentId = await getUid('abebe.bekele@aau.edu.et');
    cncsStudent2Id = await getUid('natnael.girma@aau.edu.et');
    cssStudentId = await getUid('hana.tadesse@aau.edu.et');
    deanOfficerId = await getUid('dawit.girma@aau.edu.et');
    studentServicesOfficerId = await getUid('abel.tesfaye@aau.edu.et');
    libraryOfficerId = await getUid('tigist.bekele@aau.edu.et');
    sbaOfficerId = await getUid('rahel.solomon@aau.edu.et');
    policeOfficerId = await getUid('solomon.kebede@aau.edu.et');
    registrarOfficerId = await getUid('hiwot.worku@aau.edu.et');
    sysAdminId = await getUid('fikadu.tessema@aau.edu.et');
  }, 60000);

  it('routes a new Lost ID request to Dean of Students first, then cross-college Library Chief of Circulation', async () => {
    // Clear any existing open Lost ID requests for cncsStudentId
    await pool.query(
      `UPDATE clearance_request cr
         JOIN form_type ft ON ft.form_type_id = cr.form_type_id
          SET cr.status = 'CANCELLED'
        WHERE cr.student_id = ? AND ft.type_code = 'LOST_ID' AND cr.status IN ('DRAFT','IN_REVIEW','RETURNED')`,
      [cncsStudentId]
    );

    const { requestId } = await workflowEngine.createDraft({
      studentId: cncsStudentId,
      formTypeCode: 'LOST_ID',
    });
    await fillLostIdDraftAndPoliceReceipt(pool, { requestId, studentId: cncsStudentId });
    await workflowEngine.submit({ requestId, studentId: cncsStudentId });

    const [tasks] = await pool.query(
      `SELECT ct.task_id, ct.sequence_no, ct.task_status, o.scope_type, o.title_en AS office_title,
              ot.type_code AS office_type_code, ws.title_en AS stage_title
         FROM clearance_task ct
         JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
         JOIN office o ON o.office_id = ct.office_id
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
        WHERE ct.request_id = ?
        ORDER BY ct.sequence_no`,
      [requestId]
    );

    expect(tasks.map((t) => t.office_type_code)).toEqual([
      'DEAN_OF_STUDENTS',
      'LIBRARY',
      'STUDENT_BUSINESS_AFFAIRS',
      'CAMPUS_POLICE',
      'REGISTRAR',
    ]);
    expect(tasks[0].task_status).toBe('PENDING');
    expect(tasks[1].scope_type).toBe('CROSS_COLLEGE');
    expect(tasks[1].stage_title).toBe('Library Chief of Circulation');

    // A Student Services officer CANNOT act on the Dean of Students task
    await expect(
      workflowEngine.approve({
        taskId: Number(tasks[0].task_id),
        officerUserId: studentServicesOfficerId,
        actorRoleCode: ROLE_CODE.STUDENT_SERVICES_OFFICER,
        actorTitle: 'Student Services Officer',
      })
    ).rejects.toThrow();

    // The Dean of Students officer CAN approve it, advancing to cross-college Library
    await workflowEngine.approve({
      taskId: Number(tasks[0].task_id),
      officerUserId: deanOfficerId,
      actorRoleCode: ROLE_CODE.DEAN_OF_STUDENTS_OFFICER,
      actorTitle: 'Dean of Students Officer',
    });
    const [[afterApprove]] = await pool.query(
      'SELECT task_status FROM clearance_task WHERE task_id = ?',
      [tasks[1].task_id]
    );
    expect(afterApprove.task_status).toBe('PENDING');
  });

  it('keeps Undergraduate clearance routing through Student Services at stage 2 (unchanged)', async () => {
    await pool.query(
      `UPDATE clearance_request cr
         JOIN form_type ft ON ft.form_type_id = cr.form_type_id
          SET cr.status = 'CANCELLED'
        WHERE cr.student_id = ? AND ft.type_code = 'UNDERGRADUATE' AND cr.status IN ('DRAFT','IN_REVIEW','RETURNED')`,
      [cncsStudent2Id]
    );

    const { requestId } = await workflowEngine.createDraft({
      studentId: cncsStudent2Id,
      formTypeCode: 'UNDERGRADUATE',
    });
    await pool.query(
      `UPDATE request_version
          SET field_data = JSON_MERGE_PATCH(
                COALESCE(field_data, JSON_OBJECT()),
                CAST(? AS JSON)
              )
        WHERE request_id = ? AND kind = 'DRAFT'`,
      [
        JSON.stringify({
          last_class_date: '2026-12-01',
          withdrawal_reason: 'GRADUATION',
        }),
        requestId,
      ]
    );
    await workflowEngine.submit({ requestId, studentId: cncsStudent2Id });

    const [tasks] = await pool.query(
      `SELECT ct.sequence_no, ot.type_code AS office_type_code
         FROM clearance_task ct
         JOIN workflow_stage ws ON ws.stage_id = ct.stage_id
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
        WHERE ct.request_id = ?
        ORDER BY ct.sequence_no`,
      [requestId]
    );
    expect(tasks[0].office_type_code).toBe('DEPARTMENT');
    expect(tasks[1].office_type_code).toBe('STUDENT_SERVICES');
    expect(tasks.some((t) => t.office_type_code === 'DEAN_OF_STUDENTS')).toBe(false);
  });

  it('migrates an older v1 Lost ID workflow to v2, lets already-submitted v1 finish, re-pins old drafts to v2, and survives restarts', async () => {
    const [[lostIdForm]] = await pool.query(
      "SELECT form_type_id FROM form_type WHERE type_code = 'LOST_ID' LIMIT 1"
    );
    const formTypeId = Number(lostIdForm.form_type_id);

    // Simulate a pre-migration legacy v1 Lost ID workflow (stage 1 = STUDENT_SERVICES) as ACTIVE
    await pool.query("DELETE FROM schema_migration WHERE version = '004'");
    await pool.query(
      "UPDATE workflow_definition SET status = 'RETIRED' WHERE form_type_id = ?",
      [formTypeId]
    );
    const [[maxVer]] = await pool.query(
      'SELECT COALESCE(MAX(version_no), 0) AS mv FROM workflow_definition WHERE form_type_id = ?',
      [formTypeId]
    );
    const legacyVerNo = Number(maxVer.mv) + 1;
    const [legacyWfRes] = await pool.query(
      `INSERT INTO workflow_definition (form_type_id, version_no, status, effective_from, change_note)
       VALUES (?, ?, 'ACTIVE', CURDATE(), 'Legacy v1 Lost ID with Student Services')`,
      [formTypeId, legacyVerNo]
    );
    const legacyWfId = Number(legacyWfRes.insertId);

    const [ots] = await pool.query('SELECT office_type_id, type_code FROM office_type');
    const [roles] = await pool.query('SELECT role_id, role_code FROM role');
    const otMap = new Map(ots.map((o) => [o.type_code, Number(o.office_type_id)]));
    const roleMap = new Map(roles.map((r) => [r.role_code, Number(r.role_id)]));

    const legacyStages = [
      [1, 'STUDENT_SERVICES', 'ROLE_STUDENT_SERVICES_OFFICER', 0],
      [2, 'LIBRARY', 'ROLE_LIBRARY_OFFICER', 0],
      [3, 'STUDENT_BUSINESS_AFFAIRS', 'ROLE_STUDENT_BUSINESS_AFFAIRS_OFFICER', 0],
      [4, 'CAMPUS_POLICE', 'ROLE_CAMPUS_POLICE_OFFICER', 0],
      [5, 'REGISTRAR', 'ROLE_REGISTRAR_OFFICER', 1],
    ];
    for (const [seq, otCode, rCode, lockedLast] of legacyStages) {
      await pool.query(
        `INSERT INTO workflow_stage
           (workflow_id, sequence_no, office_type_id, responsible_role_id, condition_type, is_mandatory, is_locked_last)
         VALUES (?, ?, ?, ?, 'ALWAYS', 1, ?)`,
        [legacyWfId, seq, otMap.get(otCode), roleMap.get(rCode), lockedLast]
      );
    }

    // Clear open Lost ID requests for both CNCS students
    await pool.query(
      `UPDATE clearance_request
          SET status = 'CANCELLED'
        WHERE student_id IN (?, ?) AND form_type_id = ? AND status IN ('DRAFT','IN_REVIEW','RETURNED')`,
      [cncsStudentId, cncsStudent2Id, formTypeId]
    );

    // 1. Create & submit an OLD request on legacy v1 (starts at STUDENT_SERVICES)
    const oldSub = await workflowEngine.createDraft({
      studentId: cncsStudentId,
      formTypeCode: 'LOST_ID',
    });
    await fillLostIdDraftAndPoliceReceipt(pool, {
      requestId: oldSub.requestId,
      studentId: cncsStudentId,
    });
    await workflowEngine.submit({ requestId: oldSub.requestId, studentId: cncsStudentId });

    // 2. Create a DRAFT on legacy v1 (NOT submitted yet)
    const oldDraft = await workflowEngine.createDraft({
      studentId: cncsStudent2Id,
      formTypeCode: 'LOST_ID',
    });
    expect(oldDraft.workflowId).toBe(legacyWfId);
    await fillLostIdDraftAndPoliceReceipt(pool, {
      requestId: oldDraft.requestId,
      studentId: cncsStudent2Id,
    });

    // 3. Run idempotent migrations (publishes v2 ACTIVE, retires legacy v1)
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });

    const [[activeAfterMig]] = await pool.query(
      `SELECT wd.workflow_id, wd.version_no, ot.type_code AS stage1_ot
         FROM workflow_definition wd
         JOIN workflow_stage ws ON ws.workflow_id = wd.workflow_id AND ws.sequence_no = 1
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
        WHERE wd.form_type_id = ? AND wd.status = 'ACTIVE'
        LIMIT 1`,
      [formTypeId]
    );
    expect(activeAfterMig.stage1_ot).toBe('DEAN_OF_STUDENTS');
    expect(Number(activeAfterMig.version_no)).toBe(legacyVerNo + 1);

    // 4. Submit the pre-migration draft -> must automatically use the NEW Dean of Students route!
    await workflowEngine.submit({ requestId: oldDraft.requestId, studentId: cncsStudent2Id });
    const [draftTasks] = await pool.query(
      `SELECT ot.type_code
         FROM clearance_task ct
         JOIN office o ON o.office_id = ct.office_id
         JOIN office_type ot ON ot.office_type_id = o.office_type_id
        WHERE ct.request_id = ?
        ORDER BY ct.sequence_no`,
      [oldDraft.requestId]
    );
    expect(draftTasks[0].type_code).toBe('DEAN_OF_STUDENTS');

    // 5. Complete the already-submitted legacy v1 request end-to-end (starting with Student Services)
    const [oldTasks] = await pool.query(
      'SELECT task_id, office_id, sequence_no FROM clearance_task WHERE request_id = ? ORDER BY sequence_no',
      [oldSub.requestId]
    );
    await workflowEngine.approve({
      taskId: Number(oldTasks[0].task_id),
      officerUserId: studentServicesOfficerId,
      actorRoleCode: ROLE_CODE.STUDENT_SERVICES_OFFICER,
      actorTitle: 'Student Services Officer',
      officeId: Number(oldTasks[0].office_id),
      officeTypeCode: 'STUDENT_SERVICES',
    });
    await workflowEngine.approve({
      taskId: Number(oldTasks[1].task_id),
      officerUserId: libraryOfficerId,
      actorRoleCode: ROLE_CODE.LIBRARY_OFFICER,
      actorTitle: 'Library Officer',
      officeId: Number(oldTasks[1].office_id),
      officeTypeCode: 'LIBRARY',
    });
    await workflowEngine.approve({
      taskId: Number(oldTasks[2].task_id),
      officerUserId: sbaOfficerId,
      actorRoleCode: ROLE_CODE.STUDENT_BUSINESS_AFFAIRS_OFFICER,
      actorTitle: 'Student Business Affairs Officer',
      officeId: Number(oldTasks[2].office_id),
      officeTypeCode: 'STUDENT_BUSINESS_AFFAIRS',
    });

    // Campus Police approves with verified payment1
    await workflowEngine.approve({
      taskId: Number(oldTasks[3].task_id),
      officerUserId: policeOfficerId,
      actorRoleCode: ROLE_CODE.CAMPUS_POLICE_OFFICER,
      actorTitle: 'Campus Police Officer',
      officeId: Number(oldTasks[3].office_id),
      officeTypeCode: 'CAMPUS_POLICE',
      verifyPayment: true,
    });

    // Submit Payment 2 & have Registrar verify and approve to complete
    const [[pay2]] = await pool.query(
      `SELECT pr.payment_id
         FROM payment_record pr
         JOIN payment_type pt ON pt.payment_type_id = pr.payment_type_id
        WHERE pr.request_id = ? AND pt.payment_code = 'ID_REPLACEMENT'`,
      [oldSub.requestId]
    );
    const pay2Id = Number(pay2.payment_id);
    await pool.query(
      `INSERT INTO uploaded_file (purpose, request_id, payment_id, uploaded_by, original_name, stored_path, mime_type, size_bytes, checksum_sha256)
       VALUES ('PAYMENT_EVIDENCE', ?, ?, ?, 'id-fee.png', 'test/id-fee.png', 'image/png', 128, ?)`,
      [oldSub.requestId, pay2Id, cncsStudentId, 'b'.repeat(64)]
    );
    await pool.query(
      `UPDATE payment_record
          SET verification_status = 'SUBMITTED',
              transaction_id = 'TXN-998877',
              payment_date = '2026-12-03',
              amount_entered = 200
        WHERE payment_id = ?`,
      [pay2Id]
    );
    await workflowEngine.approve({
      taskId: Number(oldTasks[4].task_id),
      officerUserId: registrarOfficerId,
      actorRoleCode: ROLE_CODE.REGISTRAR_OFFICER,
      actorTitle: 'Registrar Officer',
      officeId: Number(oldTasks[4].office_id),
      officeTypeCode: 'REGISTRAR',
      verifyPayment: true,
    });

    const [[oldReqFinal]] = await pool.query(
      'SELECT status FROM clearance_request WHERE request_id = ?',
      [oldSub.requestId]
    );
    expect(oldReqFinal.status).toBe('COMPLETED');

    // 6. Restart check: re-running migrations + ensureCoreFormWorkflowCatalog keeps v2 ACTIVE
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
    await ensureCoreFormWorkflowCatalog(pool);
    const [[activeAfterRestart]] = await pool.query(
      `SELECT wd.workflow_id, wd.version_no, ot.type_code AS stage1_ot
         FROM workflow_definition wd
         JOIN workflow_stage ws ON ws.workflow_id = wd.workflow_id AND ws.sequence_no = 1
         JOIN office_type ot ON ot.office_type_id = ws.office_type_id
        WHERE wd.form_type_id = ? AND wd.status = 'ACTIVE'
        LIMIT 1`,
      [formTypeId]
    );
    expect(Number(activeAfterRestart.workflow_id)).toBe(Number(activeAfterMig.workflow_id));
    expect(activeAfterRestart.stage1_ot).toBe('DEAN_OF_STUDENTS');
  });

  it('blocks submission with a clear message when a college has no active Dean of Students office or officer, and lists unready colleges', async () => {
    // CSS has a Dean of Students office seeded but NO Dean of Students officer (and no SBA office)
    await pool.query(
      `UPDATE clearance_request cr
         JOIN form_type ft ON ft.form_type_id = cr.form_type_id
          SET cr.status = 'CANCELLED'
        WHERE cr.student_id = ? AND ft.type_code = 'LOST_ID' AND cr.status IN ('DRAFT','IN_REVIEW','RETURNED')`,
      [cssStudentId]
    );

    const draft = await workflowEngine.createDraft({
      studentId: cssStudentId,
      formTypeCode: 'LOST_ID',
    });
    await fillLostIdDraftAndPoliceReceipt(pool, {
      requestId: draft.requestId,
      studentId: cssStudentId,
    });

    await expect(
      workflowEngine.submit({ requestId: draft.requestId, studentId: cssStudentId })
    ).rejects.toThrow(/Cannot submit yet/i);

    // Check workflow readiness reports CSS and LAW as unready (while CNCS is ready)
    const detail = await getWorkflowDetail('LOST_ID');
    expect(Array.isArray(detail.unreadyColleges)).toBe(true);
    const unreadyCodes = detail.unreadyColleges.map((c) => c.collegeCode);
    expect(unreadyCodes).toContain('CSS');
    expect(unreadyCodes).toContain('LAW');
    expect(unreadyCodes).not.toContain('CNCS');

    const cssEntry = detail.unreadyColleges.find((c) => c.collegeCode === 'CSS');
    const deanIssue = cssEntry.missingOffices.find((m) => m.officeTypeCode === 'DEAN_OF_STUDENTS');
    expect(deanIssue?.reason).toBe('NO_ACTIVE_OFFICER');

    const lawEntry = detail.unreadyColleges.find((c) => c.collegeCode === 'LAW');
    const lawDeanIssue = lawEntry.missingOffices.find((m) => m.officeTypeCode === 'DEAN_OF_STUDENTS');
    expect(lawDeanIssue?.reason).toBe('NO_ACTIVE_OFFICE');
  });

  it('auto-wires cross_college_scope when System Admin creates a cross-college Library office', async () => {
    const [[libOt]] = await pool.query(
      "SELECT office_type_id FROM office_type WHERE type_code = 'LIBRARY' LIMIT 1"
    );
    // Deactivate existing LOST_ID cross_college_scope temporarily to prove auto-wiring
    await pool.query(
      "UPDATE cross_college_scope SET status = 'INACTIVE' WHERE office_type_id = ?",
      [Number(libOt.office_type_id)]
    );

    const created = await createAdminOffice(
      { userId: sysAdminId, primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN },
      {
        scopeType: 'CROSS_COLLEGE',
        collegeId: null,
        officeTypeId: Number(libOt.office_type_id),
        title: 'Library Chief of Circulation — 6 Kilo Main',
      }
    );

    const [scopes] = await pool.query(
      `SELECT ft.type_code, ccs.applies_to, ccs.campus
         FROM cross_college_scope ccs
         JOIN form_type ft ON ft.form_type_id = ccs.form_type_id
        WHERE ccs.office_id = ? AND ccs.status = 'ACTIVE'`,
      [created.officeId]
    );
    expect(scopes.some((s) => s.type_code === 'LOST_ID' && s.applies_to === 'ALL_COLLEGES')).toBe(true);
    expect(scopes.some((s) => s.type_code === 'GRADUATE' && s.applies_to === 'ALL_COLLEGES')).toBe(true);
  });
});
