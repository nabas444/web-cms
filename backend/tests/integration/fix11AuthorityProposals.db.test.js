import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import { buildAdminRouter } from '../../src/modules/admin/routes.js';
import { buildCollegeRouter } from '../../src/modules/college/routes.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import {
  createAdminOffice,
  updateAdminOffice,
  deactivateAdminOffice,
} from '../../src/modules/admin/officeService.js';
import {
  moveCollegeOfficerAssignment,
  removeCollegeOfficerAssignment,
} from '../../src/modules/college/service.js';
import {
  createCollegeProposal,
  withdrawCollegeProposal,
  decideAdminProposal,
  getAdminProposalsSummary,
} from '../../src/modules/proposals/service.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { ensureSeededTestDatabase, isDatabaseAvailable } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Fix 11 — College Admin authority, strand guard, and proposals inbox (DB)', () => {
  const pool = getPool();
  const createdOfficeIds = [];
  const createdAssignmentIds = [];
  const createdProposalIds = [];
  let createdRequestId = null;
  let createdTaskId = null;

  let sysAdminAuth;
  let collegeAdminAuth;
  let otherCollegeAdminAuth;
  let officerA;
  let officerB;
  let studentInCollege;
  let collegeId;
  let otherCollegeId;
  let campusPoliceTypeId;
  let departmentTypeId;
  let testOfficeA;
  let testOfficeB;
  let testOfficeDiffType;
  let otherCollegeOfficeId;
  let assignmentA;

  beforeAll(async () => {
    await ensureSeededTestDatabase();
    await runIdempotentMigrations(pool, { includeReferenceSchema: false });
    const [[sysUser]] = await pool.query(
      `SELECT u.user_id, u.university_email
         FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_SYSTEM_ADMIN'
        WHERE u.status = 'ACTIVE'
        LIMIT 1`
    );
    sysAdminAuth = {
      userId: Number(sysUser.user_id),
      email: sysUser.university_email,
      primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN,
      activeAssignment: { roleCode: ROLE_CODE.SYSTEM_ADMIN },
    };

    const [colleges] = await pool.query(
      "SELECT college_id FROM college WHERE status = 'ACTIVE' ORDER BY college_id ASC LIMIT 2"
    );
    collegeId = Number(colleges[0].college_id);
    otherCollegeId = Number(colleges[1].college_id);

    const [[caUser]] = await pool.query(
      `SELECT u.user_id, u.university_email
         FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_COLLEGE_ADMIN'
        WHERE ra.college_id = ? AND u.status = 'ACTIVE'
        LIMIT 1`,
      [collegeId]
    );
    collegeAdminAuth = {
      userId: Number(caUser?.user_id || sysAdminAuth.userId),
      email: caUser?.university_email || sysAdminAuth.email,
      primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
      primaryAssignment: { role_code: ROLE_CODE.COLLEGE_ADMIN, college_id: collegeId },
      activeAssignment: { roleCode: ROLE_CODE.COLLEGE_ADMIN, collegeId },
    };
    otherCollegeAdminAuth = {
      userId: Number(caUser?.user_id || sysAdminAuth.userId),
      email: caUser?.university_email || sysAdminAuth.email,
      primaryRoleCode: ROLE_CODE.COLLEGE_ADMIN,
      roleCodes: [ROLE_CODE.COLLEGE_ADMIN],
      primaryAssignment: { role_code: ROLE_CODE.COLLEGE_ADMIN, college_id: otherCollegeId },
      activeAssignment: { roleCode: ROLE_CODE.COLLEGE_ADMIN, collegeId: otherCollegeId },
    };

    const [[cpType]] = await pool.query(
      "SELECT office_type_id, default_role_id FROM office_type WHERE type_code = 'CAMPUS_POLICE' LIMIT 1"
    );
    const [[deptType]] = await pool.query(
      "SELECT office_type_id, default_role_id FROM office_type WHERE type_code = 'DEPARTMENT' LIMIT 1"
    );
    campusPoliceTypeId = Number(cpType.office_type_id);
    departmentTypeId = Number(deptType.office_type_id);

    // Find 2 active officers in collegeId (or any non-student/non-sysadmin active users)
    const [officers] = await pool.query(
      `SELECT DISTINCT u.user_id, u.university_email
         FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.college_id = ? AND ra.scope_type = 'OFFICE'
        WHERE u.status = 'ACTIVE'
          AND NOT EXISTS (SELECT 1 FROM student_profile sp WHERE sp.user_id = u.user_id)
        ORDER BY u.user_id ASC
        LIMIT 2`,
      [collegeId]
    );
    officerA = { userId: Number(officers[0].user_id), email: officers[0].university_email };
    officerB = { userId: Number(officers[1].user_id), email: officers[1].university_email };

    const [[stu]] = await pool.query(
      `SELECT u.user_id, sp.student_number, sp.department_id, sp.program_id, sp.level, sp.modality
         FROM user_account u
         JOIN student_profile sp ON sp.user_id = u.user_id
        WHERE sp.college_id = ? AND u.status = 'ACTIVE'
        LIMIT 1`,
      [collegeId]
    );
    studentInCollege = stu;

    // Create 3 isolated test offices in collegeId (2 same type, 1 different type) + 1 in otherCollegeId
    const suffix = Date.now();
    const oA = await createAdminOffice(sysAdminAuth, {
      scopeType: 'COLLEGE',
      collegeId,
      officeTypeId: campusPoliceTypeId,
      title: `Fix11 Test Police A ${suffix}`,
      isLockedByAdmin: false,
    });
    const oB = await createAdminOffice(sysAdminAuth, {
      scopeType: 'COLLEGE',
      collegeId,
      officeTypeId: campusPoliceTypeId,
      title: `Fix11 Test Police B ${suffix}`,
      isLockedByAdmin: false,
    });
    const oDiff = await createAdminOffice(sysAdminAuth, {
      scopeType: 'COLLEGE',
      collegeId,
      officeTypeId: departmentTypeId,
      title: `Fix11 Test Dept ${suffix}`,
      isLockedByAdmin: false,
    });
    const oOther = await createAdminOffice(sysAdminAuth, {
      scopeType: 'COLLEGE',
      collegeId: otherCollegeId,
      officeTypeId: campusPoliceTypeId,
      title: `Fix11 Other College Office ${suffix}`,
      isLockedByAdmin: false,
    });

    testOfficeA = oA.officeId;
    testOfficeB = oB.officeId;
    testOfficeDiffType = oDiff.officeId;
    otherCollegeOfficeId = oOther.officeId;
    createdOfficeIds.push(testOfficeA, testOfficeB, testOfficeDiffType, otherCollegeOfficeId);

    // Assign officerA as the SOLE active officer of testOfficeA
    const [insAsgn] = await pool.query(
      `INSERT INTO role_assignment
         (user_id, role_id, scope_type, college_id, office_id, valid_from, status, created_by)
       VALUES (?, ?, 'OFFICE', ?, ?, CURDATE(), 'ACTIVE', ?)`,
      [officerA.userId, cpType.default_role_id, collegeId, testOfficeA, sysAdminAuth.userId]
    );
    assignmentA = Number(insAsgn.insertId);
    createdAssignmentIds.push(assignmentA);
  });

  afterAll(async () => {
    if (!dbReady) return;
    if (createdTaskId) {
      await pool.query('DELETE FROM clearance_task WHERE task_id = ?', [createdTaskId]);
    }
    if (createdRequestId) {
      await pool.query('DELETE FROM clearance_request WHERE request_id = ?', [createdRequestId]);
    }
    if (createdProposalIds.length > 0) {
      await pool.query('DELETE FROM governance_proposal WHERE proposal_id IN (?)', [
        createdProposalIds,
      ]);
    }
    if (createdAssignmentIds.length > 0) {
      await pool.query('DELETE FROM role_assignment WHERE assignment_id IN (?)', [
        createdAssignmentIds,
      ]);
    }
    if (createdOfficeIds.length > 0) {
      await pool.query('DELETE FROM role_assignment WHERE office_id IN (?)', [createdOfficeIds]);
      await pool.query('DELETE FROM office WHERE office_id IN (?)', [createdOfficeIds]);
    }
  });

  it('System Admin can create, edit, and deactivate a university-wide (CROSS_COLLEGE) office', async () => {
    const suffix = Date.now();
    const created = await createAdminOffice(sysAdminAuth, {
      scopeType: 'CROSS_COLLEGE',
      collegeId: null,
      officeTypeId: campusPoliceTypeId,
      title: `Fix11 Central Police ${suffix}`,
    });
    createdOfficeIds.push(created.officeId);
    expect(created.scopeType).toBe('CROSS_COLLEGE');
    expect(created.collegeId).toBeNull();

    const updated = await updateAdminOffice(sysAdminAuth, created.officeId, {
      title: `Fix11 Central Police Updated ${suffix}`,
    });
    expect(updated.title).toContain('Updated');

    const deactivated = await deactivateAdminOffice(sysAdminAuth, created.officeId, {
      reason: 'Completed Fix 11 university-wide office test',
    });
    expect(deactivated.status).toBe('INACTIVE');
  });

  it('Rejects moving an officer to an office of a different office type (Condition #1)', async () => {
    await expect(
      moveCollegeOfficerAssignment(collegeAdminAuth, assignmentA, {
        targetOfficeId: testOfficeDiffType,
        reason: 'Mismatched office type test',
      })
    ).rejects.toMatchObject({ status: 422 });
  });

  it('Enforces strand guard on open tasks, allows removal with replacement, and returns tasks to office pool', async () => {
    // Create a minimal clearance_request + PENDING task at testOfficeA assigned to officerA
    const [[wf]] = await pool.query(
      `SELECT ft.form_type_id, wd.workflow_id, ws.stage_id
         FROM form_type ft
         JOIN workflow_definition wd ON wd.form_type_id = ft.form_type_id
         JOIN workflow_stage ws ON ws.workflow_id = wd.workflow_id
        LIMIT 1`
    );
    // Cancel any pre-existing open request for this student/form_type in test DB so open_key doesn't collide
    await pool.query(
      "UPDATE clearance_request SET status = 'CANCELLED' WHERE student_id = ? AND form_type_id = ? AND status IN ('DRAFT','IN_REVIEW','RETURNED')",
      [studentInCollege.user_id, wf.form_type_id]
    );
    const [reqIns] = await pool.query(
      `INSERT INTO clearance_request
         (reference_no, student_id, form_type_id, workflow_id, college_id, status)
       VALUES (?, ?, ?, ?, ?, 'IN_REVIEW')`,
      [
        `F11-${String(Date.now()).slice(-10)}`,
        studentInCollege.user_id,
        wf.form_type_id,
        wf.workflow_id,
        collegeId,
      ]
    );
    createdRequestId = Number(reqIns.insertId);

    const [taskIns] = await pool.query(
      `INSERT INTO clearance_task
         (request_id, stage_id, sequence_no, office_id, officer_id, task_status)
       VALUES (?, ?, 1, ?, ?, 'PENDING')`,
      [createdRequestId, wf.stage_id, testOfficeA, officerA.userId]
    );
    createdTaskId = Number(taskIns.insertId);

    // 1) Removing sole officer without replacement MUST fail with 409 OFFICE_WOULD_BE_STRANDED
    await expect(
      removeCollegeOfficerAssignment(collegeAdminAuth, assignmentA, {
        reason: 'Attempt strand without replacement',
      })
    ).rejects.toMatchObject({ status: 409, code: 'OFFICE_WOULD_BE_STRANDED' });

    // 2) Moving sole officer without replacement MUST also fail with 409 OFFICE_WOULD_BE_STRANDED
    await expect(
      moveCollegeOfficerAssignment(collegeAdminAuth, assignmentA, {
        targetOfficeId: testOfficeB,
        reason: 'Attempt move without replacement',
      })
    ).rejects.toMatchObject({ status: 409, code: 'OFFICE_WOULD_BE_STRANDED' });

    // 3) Moving with a valid replacement officer succeeds AND releases open task back to office pool (officer_id = NULL)
    const moved = await moveCollegeOfficerAssignment(collegeAdminAuth, assignmentA, {
      targetOfficeId: testOfficeB,
      replacementUserId: officerB.userId,
      reason: 'Transferring with replacement coverage',
    });
    createdAssignmentIds.push(moved.assignmentId);
    if (moved.replacementAssignmentId) createdAssignmentIds.push(moved.replacementAssignmentId);

    expect(moved.officeId).toBe(testOfficeB);
    expect(moved.releasedTasksToPool).toBe(1);

    const [[taskRow]] = await pool.query(
      'SELECT officer_id FROM clearance_task WHERE task_id = ?',
      [createdTaskId]
    );
    expect(taskRow.officer_id).toBeNull();
  });

  it('Enforces one pending proposal per target safely under simultaneous Promise.all requests (Condition #3)', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        createCollegeProposal(collegeAdminAuth, {
          proposalType: 'STUDENT_REPORT',
          targetUserId: Number(studentInCollege.user_id),
          category: 'WRONG_COLLEGE_OR_DEPARTMENT',
          reason: 'Concurrent test: student department record needs verification.',
        })
      )
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(4);
    for (const rej of rejected) {
      expect(rej.reason?.status).toBe(409);
    }

    const proposalId = fulfilled[0].value.proposalId;
    createdProposalIds.push(proposalId);

    // Summary badge reflects at least 1 pending item
    const summary = await getAdminProposalsSummary();
    expect(summary.pendingCount).toBeGreaterThanOrEqual(1);

    // Cross-college withdraw must return 404
    await expect(
      withdrawCollegeProposal(otherCollegeAdminAuth, proposalId)
    ).rejects.toMatchObject({ status: 404 });

    // Own-college withdraw succeeds and clears pending_target_key so a new proposal can be submitted
    const withdrawn = await withdrawCollegeProposal(collegeAdminAuth, proposalId);
    expect(withdrawn.status).toBe('WITHDRAWN');
  });

  it('Blocks cross-college proposals (404), enforces role guards (403), and executes office deactivation on approval', async () => {
    // Cross-college office proposal rejected with 404
    await expect(
      createCollegeProposal(collegeAdminAuth, {
        proposalType: 'OFFICE_DEACTIVATION',
        targetOfficeId: otherCollegeOfficeId,
        reason: 'Cross-college target should return 404.',
      })
    ).rejects.toMatchObject({ status: 404 });

    // Submit valid office deactivation proposal for testOfficeDiffType (0 open tasks)
    const prop = await createCollegeProposal(collegeAdminAuth, {
      proposalType: 'OFFICE_DEACTIVATION',
      targetOfficeId: testOfficeDiffType,
      reason: 'Department office consolidated and ready for deactivation.',
    });
    createdProposalIds.push(prop.proposalId);

    // System Admin approves -> office becomes INACTIVE & locked in one transaction
    const approved = await decideAdminProposal(sysAdminAuth, prop.proposalId, {
      decision: 'APPROVED',
      note: 'Approved after confirming zero open tasks.',
    });
    expect(approved.status).toBe('APPROVED');

    const [[officeRow]] = await pool.query(
      'SELECT status, is_locked_by_admin FROM office WHERE office_id = ?',
      [testOfficeDiffType]
    );
    expect(officeRow.status).toBe('INACTIVE');
    expect(Number(officeRow.is_locked_by_admin)).toBe(1);

    // HTTP route boundary checks: College Admin blocked from /admin/proposals and direct /college/staff/:id/deactivate; Student blocked from /college/proposals
    const collegeSession = (req, _res, next) => {
      req.auth = collegeAdminAuth;
      next();
    };
    const collegeApp = express();
    collegeApp.use(express.json());
    collegeApp.use('/api/v1/admin', buildAdminRouter({ sessionMiddleware: collegeSession }));
    collegeApp.use('/api/v1/college', buildCollegeRouter({ sessionMiddleware: collegeSession }));
    collegeApp.use(errorHandler);

    const resAdminInbox = await request(collegeApp).get('/api/v1/admin/proposals');
    expect(resAdminInbox.status).toBe(403);

    const resDirectDeact = await request(collegeApp)
      .post(`/api/v1/college/staff/${officerA.userId}/deactivate`)
      .set('X-Requested-With', 'aau-clearance');
    expect(resDirectDeact.status).toBe(403);

    const studentSession = (req, _res, next) => {
      req.auth = {
        userId: Number(studentInCollege.user_id),
        primaryRoleCode: ROLE_CODE.STUDENT,
        roleCodes: [ROLE_CODE.STUDENT],
        primaryAssignment: { role_code: ROLE_CODE.STUDENT, college_id: collegeId },
      };
      next();
    };
    const studentApp = express();
    studentApp.use(express.json());
    studentApp.use('/api/v1/college', buildCollegeRouter({ sessionMiddleware: studentSession }));
    studentApp.use(errorHandler);

    const resStudentProposals = await request(studentApp).get('/api/v1/college/proposals');
    expect(resStudentProposals.status).toBe(403);
  });
});
