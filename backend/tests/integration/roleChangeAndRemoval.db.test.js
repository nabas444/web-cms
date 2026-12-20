import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { loadEnv } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { relativeDate } from '../../src/utils/dates.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';
import { runSeed } from '../../src/seed/run.js';

const dbReady = await isDatabaseAvailable();

async function loginAs(app, email) {
  const res = await request(app)
    .post('/api/v1/auth/dev-login')
    .set('X-Requested-With', 'aau-clearance')
    .send({ email });
  return res;
}

describe.skipIf(!dbReady)('Fix 7: Role Change, Access Denial & Remove Account (live MySQL)', () => {
  let app;
  let cncsId;
  let infoSciDeptId;
  let infoSciProgId;
  let campusPoliceOfficeId;
  let deptOfficeId;
  let natnaelId;
  let emiliaId;
  let nolawiId;
  let roleIdMap;

  beforeAll(async () => {
    await resetTestDatabase();
    const db = getPool();
    await runIdempotentMigrations(db);
    // Idempotency: running twice must succeed without error
    await runIdempotentMigrations(db);
    await runSeed();

    const [[cncs]] = await db.query("SELECT college_id FROM college WHERE code = 'CNCS' LIMIT 1");
    cncsId = Number(cncs.college_id);
    const [[dept]] = await db.query(
      "SELECT department_id FROM department WHERE college_id = ? AND name_en LIKE '%Information Science%' LIMIT 1",
      [cncsId]
    );
    infoSciDeptId = Number(dept.department_id);
    const [[prog]] = await db.query(
      "SELECT program_id FROM program WHERE college_id = ? AND department_id = ? AND level = 'UNDERGRADUATE' LIMIT 1",
      [cncsId, infoSciDeptId]
    );
    infoSciProgId = Number(prog.program_id);

    const [offices] = await db.query(
      `SELECT o.office_id, ot.type_code
         FROM office o JOIN office_type ot ON ot.office_type_id = o.office_type_id
        WHERE o.college_id = ? AND o.status = 'ACTIVE'`,
      [cncsId]
    );
    campusPoliceOfficeId = Number(offices.find((o) => o.type_code === 'CAMPUS_POLICE').office_id);
    deptOfficeId = Number(offices.find((o) => o.type_code === 'DEPARTMENT').office_id);

    const [roles] = await db.query('SELECT role_id, role_code FROM role');
    roleIdMap = new Map(roles.map((r) => [r.role_code, Number(r.role_id)]));

    const upsertAccount = async (email, fullName) => {
      await db.query(
        `INSERT INTO user_account (university_email, full_name, status, language)
         VALUES (?, ?, 'ACTIVE', 'en')
         ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), status = 'ACTIVE', removed_at = NULL`,
        [email.toLowerCase(), fullName]
      );
      const [[u]] = await db.query(
        'SELECT user_id FROM user_account WHERE university_email = ? LIMIT 1',
        [email.toLowerCase()]
      );
      return Number(u.user_id);
    };

    natnaelId = await upsertAccount('natnael.ugr-8142-16@aau.edu.et', 'Natnael Abebe');
    emiliaId = await upsertAccount('Emilia.ugr-0074-16@aau.edu.et', 'Emilia Student');
    nolawiId = await upsertAccount('nolawi.ugr-2438-16@aau.edu.et', 'Nolawi Officer');

    await db.query(
      "UPDATE role_assignment SET status = 'INACTIVE' WHERE user_id IN (?, ?, ?)",
      [natnaelId, emiliaId, nolawiId]
    );
    await db.query('DELETE FROM student_profile WHERE user_id IN (?, ?)', [emiliaId, nolawiId]);

    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, valid_from, status)
       VALUES (?, ?, 'GLOBAL', ?, 'ACTIVE')`,
      [natnaelId, roleIdMap.get('ROLE_SYSTEM_ADMIN'), relativeDate(0)]
    );
    // Start Emilia as Department Officer so we can test changing her to STUDENT with full validation
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, office_id, valid_from, status)
       VALUES (?, ?, 'OFFICE', ?, ?, ?, 'ACTIVE')`,
      [emiliaId, roleIdMap.get('ROLE_DEPARTMENT_OFFICER'), cncsId, deptOfficeId, relativeDate(0)]
    );
    // Start Nolawi as Campus Police Officer for soft-delete removal test
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, office_id, valid_from, status)
       VALUES (?, ?, 'OFFICE', ?, ?, ?, 'ACTIVE')`,
      [nolawiId, roleIdMap.get('ROLE_CAMPUS_POLICE_OFFICER'), cncsId, campusPoliceOfficeId, relativeDate(0)]
    );

    const env = loadEnv({
      NODE_ENV: 'test',
      DEV_LOGIN_ENABLED: 'true',
      EMAIL_MODE: 'console',
    });
    app = createApp(env);
  }, 30_000);

  it('validates all required fields on role change, rolls back on failure, revokes old session, and creates student_profile atomically', async () => {
    const adminLogin = await loginAs(app, 'natnael.ugr-8142-16@aau.edu.et');
    expect(adminLogin.status).toBe(200);
    const adminCookie = adminLogin.headers['set-cookie'];

    const emiliaLogin = await loginAs(app, 'emilia.ugr-0074-16@aau.edu.et');
    expect(emiliaLogin.status).toBe(200);
    const oldEmiliaCookie = emiliaLogin.headers['set-cookie'];

    // 1. Attempting role change to STUDENT without Student ID or Program -> 422 and old role stays intact
    const badChange = await request(app)
      .put(`/api/v1/admin/users/${emiliaId}/role`)
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ roleGroup: 'STUDENT', collegeId: cncsId });
    expect(badChange.status).toBe(422);

    const stillOfficer = await request(app).get('/api/v1/auth/me').set('Cookie', oldEmiliaCookie);
    expect(stillOfficer.status).toBe(200);
    expect(stillOfficer.body.primaryRoleCode).toBe('ROLE_DEPARTMENT_OFFICER');

    // Wait 1.1s so sessions_revoked_before is strictly greater than old JWT iat (Unix seconds)
    await new Promise((r) => setTimeout(r, 1100));

    // 2. Full valid role change to STUDENT
    const goodChange = await request(app)
      .put(`/api/v1/admin/users/${emiliaId}/role`)
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        roleGroup: 'STUDENT',
        studentNumber: 'UGR/0074/16',
        collegeId: cncsId,
        departmentId: infoSciDeptId,
        programId: infoSciProgId,
        level: 'UNDERGRADUATE',
        modality: 'REGULAR',
        yearClass: 4,
        reason: 'Assigning Emilia as 4th-year Information Science student',
      });
    expect(goodChange.status).toBe(200);
    expect(goodChange.body.primaryRoleCode).toBe('ROLE_STUDENT');
    expect(goodChange.body.studentProfile.studentNumber).toBe('UGR/0074/16');

    // 3. Old session cookie is immediately rejected with 401 SESSION_REVOKED
    const revokedCheck = await request(app).get('/api/v1/auth/me').set('Cookie', oldEmiliaCookie);
    expect(revokedCheck.status).toBe(401);
    expect(revokedCheck.body.error.code).toBe('SESSION_REVOKED');

    // 4. Fresh login succeeds with new STUDENT role
    await new Promise((r) => setTimeout(r, 1100));
    const freshLogin = await loginAs(app, 'emilia.ugr-0074-16@aau.edu.et');
    expect(freshLogin.status).toBe(200);
    expect(freshLogin.body.primaryRoleCode).toBe('ROLE_STUDENT');
  });

  it('denies sign-in when an account holds both Student and staff roles (ROLE_CONFLICT) or has an incomplete role (ROLE_INCOMPLETE)', async () => {
    const db = getPool();

    // Inject conflicting staff role alongside Emilia's active STUDENT role
    const [ins] = await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, office_id, valid_from, status)
       VALUES (?, ?, 'OFFICE', ?, ?, ?, 'ACTIVE')`,
      [emiliaId, roleIdMap.get('ROLE_DEPARTMENT_OFFICER'), cncsId, deptOfficeId, relativeDate(0)]
    );
    const conflictLogin = await loginAs(app, 'emilia.ugr-0074-16@aau.edu.et');
    expect(conflictLogin.status).toBe(403);
    expect(conflictLogin.body.error.code).toBe('ROLE_CONFLICT');
    expect(conflictLogin.body.error.message).toMatch(/System Administrator/i);

    // Clean up conflicting row
    await db.query('DELETE FROM role_assignment WHERE assignment_id = ?', [ins.insertId]);

    // Test incomplete officer role (assigned office deactivated -> ROLE_INCOMPLETE)
    await db.query("UPDATE office SET status = 'INACTIVE' WHERE office_id = ?", [campusPoliceOfficeId]);
    const incompleteLogin = await loginAs(app, 'nolawi.ugr-2438-16@aau.edu.et');
    expect(incompleteLogin.status).toBe(403);
    expect(incompleteLogin.body.error.code).toBe('ROLE_INCOMPLETE');
    expect(incompleteLogin.body.error.message).toMatch(/inactive/i);

    // Restore Nolawi's office for removal test
    await db.query("UPDATE office SET status = 'ACTIVE' WHERE office_id = ?", [campusPoliceOfficeId]);
  });

  it('soft-deletes via Remove Account, blocks self-removal, blocks sign-in & reactivation, preserves audit history, and reserves email', async () => {
    const db = getPool();
    const adminLogin = await loginAs(app, 'natnael.ugr-8142-16@aau.edu.et');
    const adminCookie = adminLogin.headers['set-cookie'];

    const nolawiLogin = await loginAs(app, 'nolawi.ugr-2438-16@aau.edu.et');
    expect(nolawiLogin.status).toBe(200);
    const nolawiCookie = nolawiLogin.headers['set-cookie'];

    // Self-removal blocked
    const selfRemove = await request(app)
      .post(`/api/v1/admin/users/${natnaelId}/remove`)
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: 'Cannot remove myself', confirmEmail: 'natnael.ugr-8142-16@aau.edu.et' });
    expect(selfRemove.status).toBe(409);
    expect(selfRemove.body.error.code).toBe('SELF_ACTION_NOT_ALLOWED');

    // Wrong confirmEmail rejected
    const badConfirm = await request(app)
      .post(`/api/v1/admin/users/${nolawiId}/remove`)
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: 'Test removal reason', confirmEmail: 'wrong@aau.edu.et' });
    expect(badConfirm.status).toBe(422);

    // Valid removal
    const removed = await request(app)
      .post(`/api/v1/admin/users/${nolawiId}/remove`)
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: 'Account closed after test handover', confirmEmail: 'nolawi.ugr-2438-16@aau.edu.et' });
    expect(removed.status).toBe(200);
    expect(removed.body.status).toBe('REMOVED');

    // Old session immediately blocked
    const oldSessionCheck = await request(app).get('/api/v1/auth/me').set('Cookie', nolawiCookie);
    expect(oldSessionCheck.status).toBe(403);
    expect(oldSessionCheck.body.error.code).toBe('ACCOUNT_REMOVED');

    // New sign-in blocked
    const newLoginCheck = await loginAs(app, 'nolawi.ugr-2438-16@aau.edu.et');
    expect(newLoginCheck.status).toBe(403);
    expect(newLoginCheck.body.error.code).toBe('ACCOUNT_REMOVED');

    // Reactivation blocked
    const reactivateCheck = await request(app)
      .post(`/api/v1/admin/users/${nolawiId}/status`)
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ status: 'ACTIVE' });
    expect(reactivateCheck.status).toBe(409);

    // Email cannot be reused on Add User
    const reuseEmail = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        roleGroup: 'OFFICER',
        fullName: 'Duplicate Nolawi',
        email: 'nolawi.ugr-2438-16@aau.edu.et',
        officeId: campusPoliceOfficeId,
        sendInvite: false,
      });
    expect(reuseEmail.status).toBe(409);

    // Audit log row preserved
    const [[auditRow]] = await db.query(
      "SELECT action FROM audit_log WHERE entity_type = 'USER_ACCOUNT' AND entity_id = ? AND action = 'USER_REMOVED' LIMIT 1",
      [nolawiId]
    );
    expect(auditRow?.action).toBe('USER_REMOVED');

    // Restore account requires reason >= 5 chars
    const shortReason = await request(app)
      .post(`/api/v1/admin/users/${nolawiId}/restore`)
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: 'ok' });
    expect(shortReason.status).toBe(422);

    // Valid restore reactivates account and previous Campus Police role
    const restored = await request(app)
      .post(`/api/v1/admin/users/${nolawiId}/restore`)
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: 'Restoring accidentally removed officer account', restorePreviousRole: true });
    expect(restored.status).toBe(200);
    expect(restored.body.status).toBe('ACTIVE');
    expect(restored.body.restoredRoleCode).toBe('ROLE_CAMPUS_POLICE_OFFICER');

    // Restored user can sign in again
    const relogin = await loginAs(app, 'nolawi.ugr-2438-16@aau.edu.et');
    expect(relogin.status).toBe(200);
    expect(relogin.body.primaryRoleCode).toBe('ROLE_CAMPUS_POLICE_OFFICER');

    // Restoring an already-active user is rejected (409)
    const doubleRestore = await request(app)
      .post(`/api/v1/admin/users/${nolawiId}/restore`)
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: 'Second restore attempt should fail' });
    expect(doubleRestore.status).toBe(409);

    const [[restoreAudit]] = await db.query(
      "SELECT action FROM audit_log WHERE entity_type = 'USER_ACCOUNT' AND entity_id = ? AND action = 'USER_RESTORED' LIMIT 1",
      [nolawiId]
    );
    expect(restoreAudit?.action).toBe('USER_RESTORED');
  });
});
