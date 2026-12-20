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
  expect(res.status).toBe(200);
  return res.headers['set-cookie'];
}

describe.skipIf(!dbReady)('Office Management & Officer Assignment live MySQL integration (fix/office-management)', () => {
  let app;
  let cncsId;
  let infoSciDeptId;
  let deptOfficeTypeId;
  let nolawiId;
  let emiliaId;
  let natnaelId;
  let cssOfficerId;

  beforeAll(async () => {
    await resetTestDatabase();
    const db = getPool();
    await runIdempotentMigrations(db);
    // Idempotency check: running twice must succeed without error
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
      'SELECT program_id FROM program WHERE department_id = ? LIMIT 1',
      [infoSciDeptId]
    );

    const [roles] = await db.query('SELECT role_id, role_code FROM role');
    const roleId = new Map(roles.map((r) => [r.role_code, Number(r.role_id)]));

    const [offices] = await db.query(
      `SELECT o.office_id, ot.type_code, ot.office_type_id
         FROM office o JOIN office_type ot ON ot.office_type_id = o.office_type_id
        WHERE o.college_id = ? AND o.status = 'ACTIVE'`,
      [cncsId]
    );
    const findOffice = (code) => Number(offices.find((o) => o.type_code === code).office_id);
    deptOfficeTypeId = Number(offices.find((o) => o.type_code === 'DEPARTMENT').office_type_id);

    const upsertUser = async (email, fullName) => {
      await db.query(
        `INSERT INTO user_account (university_email, full_name, status, language)
         VALUES (?, ?, 'ACTIVE', 'en')
         ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), status = 'ACTIVE'`,
        [email.toLowerCase(), fullName]
      );
      const [[u]] = await db.query('SELECT user_id FROM user_account WHERE university_email = ?', [
        email.toLowerCase(),
      ]);
      return Number(u.user_id);
    };

    // Provision the exact 6 designated accounts in local test DB (never emails anyone; EMAIL_MODE=console)
    natnaelId = await upsertUser('natnael.ugr-8142-16@aau.edu.et', 'Natnael Abebe');
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, valid_from, status)
       VALUES (?, ?, 'GLOBAL', ?, 'ACTIVE')`,
      [natnaelId, roleId.get('ROLE_SYSTEM_ADMIN'), relativeDate(0)]
    );

    // Replace active CNCS College Admin with Robel (FR-010 single active CA per college)
    await db.query(
      "UPDATE role_assignment SET status = 'INACTIVE' WHERE college_id = ? AND role_id = ? AND status = 'ACTIVE'",
      [cncsId, roleId.get('ROLE_COLLEGE_ADMIN')]
    );
    const robelId = await upsertUser('robel.ugr-4552-16@aau.edu.et', 'Robel College Admin');
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status)
       VALUES (?, ?, 'COLLEGE', ?, ?, 'ACTIVE')`,
      [robelId, roleId.get('ROLE_COLLEGE_ADMIN'), cncsId, relativeDate(0)]
    );

    nolawiId = await upsertUser('nolawi.ugr-2438-16@aau.edu.et', 'Nolawi Campus Police');
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, office_id, valid_from, status)
       VALUES (?, ?, 'OFFICE', ?, ?, ?, 'ACTIVE')`,
      [nolawiId, roleId.get('ROLE_CAMPUS_POLICE_OFFICER'), cncsId, findOffice('CAMPUS_POLICE'), relativeDate(0)]
    );

    const ruhamaId = await upsertUser('ruhama.ugr-0617-16@aau.edu.et', 'Ruhama Dept Officer');
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, office_id, valid_from, status)
       VALUES (?, ?, 'OFFICE', ?, ?, ?, 'ACTIVE')`,
      [ruhamaId, roleId.get('ROLE_DEPARTMENT_OFFICER'), cncsId, findOffice('DEPARTMENT'), relativeDate(0)]
    );

    const tebibuId = await upsertUser('tebibu.ugr-6649-16@aau.edu.et', 'Tebibu Registrar Officer');
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, office_id, valid_from, status)
       VALUES (?, ?, 'OFFICE', ?, ?, ?, 'ACTIVE')`,
      [tebibuId, roleId.get('ROLE_REGISTRAR_OFFICER'), cncsId, findOffice('REGISTRAR'), relativeDate(0)]
    );

    emiliaId = await upsertUser('Emilia.ugr-0074-16@aau.edu.et', 'Emilia Student');
    await db.query(
      `INSERT INTO student_profile
         (user_id, student_number, college_id, program_id, department_id, modality, level, is_foreign, sponsorship_status, academic_status, year_class)
       VALUES (?, 'UGR/0074/16', ?, ?, ?, 'REGULAR', 'UNDERGRADUATE', 0, 'GOVERNMENT_SPONSORED', 'ACTIVE', 4)
       ON DUPLICATE KEY UPDATE year_class = 4`,
      [emiliaId, cncsId, Number(prog.program_id), infoSciDeptId]
    );
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status)
       VALUES (?, ?, 'COLLEGE', ?, ?, 'ACTIVE')`,
      [emiliaId, roleId.get('ROLE_STUDENT'), cncsId, relativeDate(0)]
    );

    // Find an existing non-CNCS staff user from seed purely for negative cross-college guard test
    const [[cssOff]] = await db.query(
      `SELECT ra.user_id FROM role_assignment ra
         JOIN college c ON c.college_id = ra.college_id
         JOIN role r ON r.role_id = ra.role_id
        WHERE c.code <> 'CNCS' AND r.role_code <> 'ROLE_STUDENT' AND ra.status = 'ACTIVE'
        LIMIT 1`
    );
    cssOfficerId = Number(cssOff.user_id);

    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'true', EMAIL_MODE: 'console' });
    app = createApp(env);
  }, 30_000);

  it('enforces BR-007 amended office CRUD, System Admin precedence lock, existing-officer-only assignment, cross-college 404, and audit diffs', async () => {
    const db = getPool();
    const natnaelCookie = await loginAs(app, 'natnael.ugr-8142-16@aau.edu.et');
    const robelCookie = await loginAs(app, 'robel.ugr-4552-16@aau.edu.et');
    const cssAdminCookie = await loginAs(app, 'almaz.negash@aau.edu.et');

    // 1. College Admin (Robel) creates a CNCS office -> 201 (effective_from strict-mode bug fixed!)
    const created = await request(app)
      .post('/api/v1/college/offices')
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        officeTypeId: deptOfficeTypeId,
        departmentId: infoSciDeptId,
        title: 'Information Science Clearance Desk',
      });
    expect(created.status).toBe(201);
    const caOfficeId = created.body.officeId;
    expect(created.body.isLockedByAdmin).toBe(false);

    // 2. College Admin (Robel) edits, deactivates (with reason), and reactivates own office
    const edited = await request(app)
      .patch(`/api/v1/college/offices/${caOfficeId}`)
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ title: 'Information Science Clearance Office', departmentId: infoSciDeptId });
    expect(edited.status).toBe(200);

    // Other College Admin (CSS) gets 404 on CNCS's office
    expect(
      (
        await request(app)
          .patch(`/api/v1/college/offices/${caOfficeId}`)
          .set('Cookie', cssAdminCookie)
          .set('X-Requested-With', 'aau-clearance')
          .send({ title: 'Tamper' })
      ).status
    ).toBe(404);

    const deact = await request(app)
      .post(`/api/v1/college/offices/${caOfficeId}/deactivate`)
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: 'Temporary reorganization during semester break' });
    expect(deact.status).toBe(200);
    expect(deact.body.status).toBe('INACTIVE');

    const react = await request(app)
      .post(`/api/v1/college/offices/${caOfficeId}/reactivate`)
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance');
    expect(react.status).toBe(200);
    expect(react.body.status).toBe('ACTIVE');

    // 3. System Admin (Natnael) creates a locked office in CNCS -> Robel cannot edit or deactivate it (403)
    const saOffice = await request(app)
      .post('/api/v1/admin/offices')
      .set('Cookie', natnaelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        collegeId: cncsId,
        officeTypeId: deptOfficeTypeId,
        departmentId: infoSciDeptId,
        title: 'Admin Managed CNCS Office',
        isLockedByAdmin: true,
      });
    expect(saOffice.status).toBe(201);
    const lockedOfficeId = saOffice.body.officeId;
    expect(saOffice.body.isLockedByAdmin).toBe(true);

    const robelEditLocked = await request(app)
      .patch(`/api/v1/college/offices/${lockedOfficeId}`)
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ title: 'Unauthorized Rename' });
    expect(robelEditLocked.status).toBe(403);
    expect(robelEditLocked.body.error.code).toBe('OFFICE_LOCKED_BY_SYSTEM_ADMIN');

    const robelDeactLocked = await request(app)
      .post(`/api/v1/college/offices/${lockedOfficeId}/deactivate`)
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: 'Trying to override System Admin' });
    expect(robelDeactLocked.status).toBe(403);

    // System Admin deactivates it with reason -> still locked against College Admin reactivation
    const saDeact = await request(app)
      .post(`/api/v1/admin/offices/${lockedOfficeId}/deactivate`)
      .set('Cookie', natnaelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: 'Consolidated by System Administrator' });
    expect(saDeact.status).toBe(200);

    const robelReactLocked = await request(app)
      .post(`/api/v1/college/offices/${lockedOfficeId}/reactivate`)
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance');
    expect(robelReactLocked.status).toBe(403);

    // 4. College Admin (Robel) can NEVER create an officer account (403)
    const robelCreateUser = await request(app)
      .post('/api/v1/college/staff')
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ email: 'new@aau.edu.et', fullName: 'Nope', officeId: caOfficeId });
    expect(robelCreateUser.status).toBe(403);

    // 5. College Admin (Robel) assigns existing CNCS officer (Nolawi) -> 201, then removes -> 200
    const assignOk = await request(app)
      .post('/api/v1/college/staff/assignments')
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ userId: nolawiId, officeId: caOfficeId });
    expect(assignOk.status).toBe(201);
    const asgnId = assignOk.body.assignmentId;

    const removeOk = await request(app)
      .post(`/api/v1/college/staff/assignments/${asgnId}/remove`)
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({ reason: 'Reassigned back to Campus Police only' });
    expect(removeOk.status).toBe(200);

    // Assigning student (Emilia), System Admin (Natnael), or other-college officer (CSS) -> MUST FAIL (403)
    expect(
      (
        await request(app)
          .post('/api/v1/college/staff/assignments')
          .set('Cookie', robelCookie)
          .set('X-Requested-With', 'aau-clearance')
          .send({ userId: emiliaId, officeId: caOfficeId })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/college/staff/assignments')
          .set('Cookie', robelCookie)
          .set('X-Requested-With', 'aau-clearance')
          .send({ userId: natnaelId, officeId: caOfficeId })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/college/staff/assignments')
          .set('Cookie', robelCookie)
          .set('X-Requested-With', 'aau-clearance')
          .send({ userId: cssOfficerId, officeId: caOfficeId })
      ).status
    ).toBe(403);

    // 6. Verify audit trail recorded before/after and reason, and no hard deletes occurred
    const [[deactAudit]] = await db.query(
      `SELECT detail FROM audit_log
        WHERE action = 'OFFICE_DEACTIVATED' AND entity_id = ?
        ORDER BY audit_id DESC LIMIT 1`,
      [lockedOfficeId]
    );
    const detail = typeof deactAudit.detail === 'string' ? JSON.parse(deactAudit.detail) : deactAudit.detail;
    expect(detail.reason).toBe('Consolidated by System Administrator');
    expect(detail.before.status).toBe('ACTIVE');
    expect(detail.after.status).toBe('INACTIVE');

    const [[stillExists]] = await db.query(
      'SELECT status FROM role_assignment WHERE assignment_id = ?',
      [asgnId]
    );
    expect(stillExists.status).toBe('INACTIVE');
  });
});
