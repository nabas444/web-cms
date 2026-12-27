import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getPool, closePool } from '../../src/db/pool.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { createCollegeAdministrator } from '../../src/modules/admin/service.js';
import { moveAdminOfficerAssignment } from '../../src/modules/admin/officeService.js';
import { isDatabaseAvailable, ensureSeededTestDatabase } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

describe.skipIf(!dbReady)('U14: Role conflict prevention (never lock out Student or Staff accounts)', () => {
  let collegeId;
  let studentUserId;
  let studentEmail;
  let adminEmail;
  let adminAuth;

  beforeAll(async () => {
    await ensureSeededTestDatabase();
    const pool = getPool();

    const [[admin]] = await pool.query(
      `SELECT u.user_id, u.university_email FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_SYSTEM_ADMIN'
        LIMIT 1`
    );
    adminAuth = { userId: Number(admin.user_id), primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN };
    adminEmail = admin.university_email;

    const [[student]] = await pool.query(
      `SELECT u.user_id, u.university_email
         FROM user_account u
         JOIN student_profile sp ON sp.user_id = u.user_id
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_STUDENT'
        WHERE u.status = 'ACTIVE'
        LIMIT 1`
    );
    studentUserId = Number(student.user_id);
    studentEmail = student.university_email;

    const code = `U14C${Date.now().toString().slice(-4)}`;
    const [ins] = await pool.query(
      "INSERT INTO college (code, name_en, campus, status) VALUES (?, 'U14 Test College', '4 Kilo', 'ACTIVE')",
      [code]
    );
    collegeId = Number(ins.insertId);
  });

  afterAll(async () => {
    const pool = getPool();
    if (collegeId) {
      await pool.query('DELETE FROM role_assignment WHERE college_id = ?', [collegeId]);
      await pool.query('DELETE FROM college WHERE college_id = ?', [collegeId]).catch(() => {});
    }
    await closePool();
  });

  it('rejects assigning an existing Student as College Administrator (409 ROLE_CONFLICT)', async () => {
    await expect(
      createCollegeAdministrator(adminAuth, collegeId, {
        email: studentEmail,
        fullName: 'Existing Student',
      })
    ).rejects.toMatchObject({
      status: 409,
      code: 'ROLE_CONFLICT',
    });

    const pool = getPool();
    const [badRows] = await pool.query(
      `SELECT ra.assignment_id
         FROM role_assignment ra
         JOIN role r ON r.role_id = ra.role_id
        WHERE ra.user_id = ? AND r.role_code = 'ROLE_COLLEGE_ADMIN' AND ra.status = 'ACTIVE'`,
      [studentUserId]
    );
    expect(badRows).toHaveLength(0);
  });

  it('rejects assigning a System Administrator as College Administrator (409)', async () => {
    await expect(
      createCollegeAdministrator(adminAuth, collegeId, {
        email: adminEmail,
        fullName: 'System Admin',
      })
    ).rejects.toMatchObject({
      status: 409,
    });
  });

  it('rejects assigning a Student as replacement officer during moveAdminOfficerAssignment (409)', async () => {
    const pool = getPool();
    // Pick an active office officer and another office of the SAME office_type_id
    const [[asgn]] = await pool.query(
      `SELECT ra.assignment_id, ra.office_id, o.office_type_id
         FROM role_assignment ra
         JOIN office o ON o.office_id = ra.office_id
        WHERE ra.status = 'ACTIVE' AND ra.scope_type = 'OFFICE'
        LIMIT 1`
    );
    const [[otherOffice]] = await pool.query(
      `SELECT office_id FROM office
        WHERE office_type_id = ? AND office_id <> ? AND status = 'ACTIVE'
        LIMIT 1`,
      [asgn.office_type_id, asgn.office_id]
    );
    if (!otherOffice) {
      // Create a second active office of the same type under our temp college
      const [oIns] = await pool.query(
        `INSERT INTO office (college_id, office_type_id, scope_type, title_en, status)
         VALUES (?, ?, 'COLLEGE', 'U14 Temp Target Office', 'ACTIVE')`,
        [collegeId, asgn.office_type_id]
      );
      await expect(
        moveAdminOfficerAssignment(adminAuth, Number(asgn.assignment_id), {
          targetOfficeId: Number(oIns.insertId),
          replacementUserId: studentUserId,
        })
      ).rejects.toMatchObject({ status: 409, code: 'ROLE_CONFLICT' });
      await pool.query('DELETE FROM office WHERE office_id = ?', [oIns.insertId]);
    } else {
      await expect(
        moveAdminOfficerAssignment(adminAuth, Number(asgn.assignment_id), {
          targetOfficeId: Number(otherOffice.office_id),
          replacementUserId: studentUserId,
        })
      ).rejects.toMatchObject({ status: 409, code: 'ROLE_CONFLICT' });
    }
  });
});
