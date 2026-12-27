import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getPool } from '../../src/db/pool.js';
import {
  listAdminOffices,
  getAdminOfficeLookups,
  createAdminOffice,
  updateAdminOffice,
  assignOfficerToAdminOffice,
} from '../../src/modules/admin/officeService.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { ensureSeededTestDatabase, isDatabaseAvailable } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('Admin Offices — Advanced Edit, Real DB Filters, and Officer Transfer (DB)', () => {
  const pool = getPool();
  const createdOfficeIds = [];
  const createdAssignmentIds = [];

  let sysAdminAuth;
  let collegeA;
  let collegeB;
  let deptInA;
  let policeTypeId;
  let libraryTypeId;
  let testOfficerId;

  beforeAll(async () => {
    await ensureSeededTestDatabase();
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
    };

    const [colleges] = await pool.query(
      "SELECT college_id FROM college WHERE status = 'ACTIVE' ORDER BY college_id ASC LIMIT 2"
    );
    collegeA = Number(colleges[0].college_id);
    collegeB = Number(colleges[1].college_id);

    const [[dept]] = await pool.query(
      "SELECT department_id FROM department WHERE college_id = ? AND status = 'ACTIVE' LIMIT 1",
      [collegeA]
    );
    deptInA = dept ? Number(dept.department_id) : null;

    const [[cp]] = await pool.query(
      "SELECT office_type_id FROM office_type WHERE type_code = 'CAMPUS_POLICE' LIMIT 1"
    );
    const [[lib]] = await pool.query(
      "SELECT office_type_id FROM office_type WHERE type_code = 'LIBRARY' LIMIT 1"
    );
    policeTypeId = Number(cp.office_type_id);
    libraryTypeId = Number(lib.office_type_id);

    // Pick an existing active non-student, non-sysadmin, non-college-admin officer in test DB
    const [[off]] = await pool.query(
      `SELECT u.user_id
         FROM user_account u
        WHERE u.status = 'ACTIVE'
          AND NOT EXISTS (SELECT 1 FROM student_profile sp WHERE sp.user_id = u.user_id)
          AND NOT EXISTS (
            SELECT 1 FROM role_assignment ra
              JOIN role r ON r.role_id = ra.role_id
             WHERE ra.user_id = u.user_id AND ra.status = 'ACTIVE'
               AND r.role_code IN ('ROLE_SYSTEM_ADMIN', 'ROLE_STUDENT', 'ROLE_COLLEGE_ADMIN')
          )
        LIMIT 1`
    );
    testOfficerId = Number(off.user_id);
  });

  afterAll(async () => {
    if (!dbReady) return;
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

  it('filters offices by real DB officeTypeId and departmentId, and supports editing scope, college, type, and department', async () => {
    const ts = Date.now();
    const o1 = await createAdminOffice(sysAdminAuth, {
      scopeType: 'COLLEGE',
      collegeId: collegeA,
      officeTypeId: policeTypeId,
      departmentId: deptInA,
      title: `AdvEdit Office ${ts}`,
    });
    createdOfficeIds.push(o1.officeId);

    const filteredByType = await listAdminOffices({
      collegeId: String(collegeA),
      officeTypeId: String(policeTypeId),
      departmentId: deptInA ? String(deptInA) : 'COLLEGE_WIDE',
    });
    expect(filteredByType.some((o) => o.officeId === o1.officeId)).toBe(true);

    // Edit office type, college, and clear department
    const updated = await updateAdminOffice(sysAdminAuth, o1.officeId, {
      scopeType: 'COLLEGE',
      collegeId: collegeB,
      officeTypeId: libraryTypeId,
      departmentId: null,
      title: `AdvEdit Library ${ts}`,
    });
    expect(updated.collegeId).toBe(collegeB);
    expect(updated.officeTypeId).toBe(libraryTypeId);
    expect(updated.departmentId).toBeNull();
  });

  it('reports current officer assignments in lookups and handles ADD vs atomic TRANSFER across colleges', async () => {
    const ts = Date.now();
    const oA = await createAdminOffice(sysAdminAuth, {
      scopeType: 'COLLEGE',
      collegeId: collegeA,
      officeTypeId: policeTypeId,
      title: `Transfer Source ${ts}`,
    });
    const oB = await createAdminOffice(sysAdminAuth, {
      scopeType: 'COLLEGE',
      collegeId: collegeB,
      officeTypeId: libraryTypeId,
      title: `Transfer Target ${ts}`,
    });
    createdOfficeIds.push(oA.officeId, oB.officeId);

    // Snapshot officer's pre-existing active assignments so we restore them cleanly at end
    const [preActive] = await pool.query(
      "SELECT assignment_id FROM role_assignment WHERE user_id = ? AND status = 'ACTIVE'",
      [testOfficerId]
    );
    const preIds = preActive.map((r) => Number(r.assignment_id));

    try {
      // Transfer officer into oA first (so they have an active assignment in collegeA)
      const first = await assignOfficerToAdminOffice(sysAdminAuth, oA.officeId, {
        userId: testOfficerId,
        assignmentMode: 'TRANSFER',
        reason: 'Setup transfer test',
      });
      createdAssignmentIds.push(first.assignmentId);

      // Lookups now report the officer's active assignment in oA
      const lookups = await getAdminOfficeLookups();
      const officerMeta = lookups.eligibleOfficers.find((u) => u.userId === testOfficerId);
      expect(officerMeta).toBeTruthy();
      expect(officerMeta.activeAssignments.some((a) => a.officeId === oA.officeId)).toBe(true);

      // ADD mode into collegeB must fail with 409 OFFICER_ASSIGNED_ELSEWHERE
      await expect(
        assignOfficerToAdminOffice(sysAdminAuth, oB.officeId, {
          userId: testOfficerId,
          assignmentMode: 'ADD',
        })
      ).rejects.toMatchObject({ status: 409, code: 'OFFICER_ASSIGNED_ELSEWHERE' });

      // TRANSFER mode into collegeB succeeds atomically and deactivates oA assignment
      const transferred = await assignOfficerToAdminOffice(sysAdminAuth, oB.officeId, {
        userId: testOfficerId,
        assignmentMode: 'TRANSFER',
        reason: 'Atomic cross-college transfer test',
      });
      createdAssignmentIds.push(transferred.assignmentId);
      expect(transferred.assignmentMode).toBe('TRANSFER');
      expect(transferred.replacedAssignments.some((r) => r.officeId === oA.officeId)).toBe(true);

      const [[oldRow]] = await pool.query(
        'SELECT status FROM role_assignment WHERE assignment_id = ?',
        [first.assignmentId]
      );
      expect(oldRow.status).toBe('INACTIVE');
    } finally {
      if (preIds.length > 0) {
        await pool.query(
          "UPDATE role_assignment SET status = 'ACTIVE' WHERE assignment_id IN (?)",
          [preIds]
        );
      }
    }
  });
});
