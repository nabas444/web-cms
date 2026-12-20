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

describe.skipIf(!dbReady)('Fix 6: Add User Data Integrity & Office Uniqueness (live MySQL)', () => {
  let app;
  let cncsId;
  let otherCollegeId;
  let infoSciDeptId;
  let otherCollegeDeptId;
  let deptOfficeTypeId;
  let createdProgramId;

  beforeAll(async () => {
    await resetTestDatabase();
    const db = getPool();
    await runIdempotentMigrations(db);
    await runSeed();

    // Ensure reference classification rows exist in the test DB (matching production AAU reference data)
    await db.query(
      `INSERT IGNORE INTO ref_study_level (code, label_en, sort_order)
       VALUES ('UNDERGRADUATE', 'Undergraduate', 1),
              ('GRADUATE', 'Graduate', 2)`
    );
    await db.query(
      `INSERT IGNORE INTO ref_qualification_type (code, label_en, study_level_code, sort_order)
       VALUES ('BACHELORS', 'Bachelor''s Degree', 'UNDERGRADUATE', 1),
              ('MASTERS', 'Master''s Degree', 'GRADUATE', 2)`
    );
    await db.query(
      `INSERT IGNORE INTO ref_delivery_modality (code, label_en, legacy_modality, sort_order)
       VALUES ('REGULAR', 'Regular', 'REGULAR', 1),
              ('EXTENSION', 'Extension / Evening', 'EVENING', 2)`
    );
    await db.query(
      `INSERT IGNORE INTO ref_study_schedule (code, label_en, sort_order)
       VALUES ('DAYTIME', 'Daytime', 1),
              ('EVENING', 'Evening', 2)`
    );
    await db.query(
      `INSERT IGNORE INTO ref_academic_term_category (code, label_en, sort_order)
       VALUES ('REGULAR_SEMESTER', 'Regular Semester', 1)`
    );

    const [colleges] = await db.query(
      "SELECT college_id, code FROM college WHERE status = 'ACTIVE' ORDER BY college_id"
    );
    const cncs = colleges.find((c) => c.code === 'CNCS');
    const other = colleges.find((c) => c.code !== 'CNCS');
    cncsId = Number(cncs.college_id);
    otherCollegeId = Number(other.college_id);

    const [[dept]] = await db.query(
      "SELECT department_id FROM department WHERE college_id = ? AND name_en LIKE '%Information Science%' LIMIT 1",
      [cncsId]
    );
    infoSciDeptId = Number(dept.department_id);

    const [[otherDept]] = await db.query(
      'SELECT department_id FROM department WHERE college_id = ? LIMIT 1',
      [otherCollegeId]
    );
    otherCollegeDeptId = Number(otherDept.department_id);

    const [[deptOt]] = await db.query(
      "SELECT office_type_id FROM office_type WHERE type_code = 'DEPARTMENT' LIMIT 1"
    );
    deptOfficeTypeId = Number(deptOt.office_type_id);

    const [roles] = await db.query('SELECT role_id, role_code FROM role');
    const roleId = new Map(roles.map((r) => [r.role_code, Number(r.role_id)]));

    const upsertStaff = async (email, fullName) => {
      await db.query(
        `INSERT INTO user_account (university_email, full_name, status, language)
         VALUES (?, ?, 'ACTIVE', 'en')
         ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), status = 'ACTIVE'`,
        [email, fullName]
      );
      const [[u]] = await db.query(
        'SELECT user_id FROM user_account WHERE university_email = ? LIMIT 1',
        [email]
      );
      return Number(u.user_id);
    };

    const natnaelId = await upsertStaff('natnael.ugr-8142-16@aau.edu.et', 'Natnael Abebe');
    const robelId = await upsertStaff('robel.ugr-4552-16@aau.edu.et', 'Robel CNCS Admin');

    await db.query(
      "UPDATE role_assignment SET status = 'INACTIVE' WHERE user_id IN (?, ?) OR (college_id = ? AND role_id = ?)",
      [natnaelId, robelId, cncsId, roleId.get('ROLE_COLLEGE_ADMIN')]
    );
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, valid_from, status)
       VALUES (?, ?, 'GLOBAL', ?, 'ACTIVE')`,
      [natnaelId, roleId.get('ROLE_SYSTEM_ADMIN'), relativeDate(0)]
    );
    await db.query(
      `INSERT INTO role_assignment (user_id, role_id, scope_type, college_id, valid_from, status)
       VALUES (?, ?, 'COLLEGE', ?, ?, 'ACTIVE')`,
      [robelId, roleId.get('ROLE_COLLEGE_ADMIN'), cncsId, relativeDate(0)]
    );

    // Ensure Emilia does not exist before Add User test
    await db.query(
      "DELETE FROM student_profile WHERE user_id IN (SELECT user_id FROM user_account WHERE university_email = 'emilia.ugr-0074-16@aau.edu.et')"
    );
    await db.query(
      "DELETE FROM role_assignment WHERE user_id IN (SELECT user_id FROM user_account WHERE university_email = 'emilia.ugr-0074-16@aau.edu.et')"
    );
    await db.query(
      "DELETE FROM user_account WHERE university_email = 'emilia.ugr-0074-16@aau.edu.et'"
    );

    const env = loadEnv({
      NODE_ENV: 'test',
      DEV_LOGIN_ENABLED: 'true',
      EMAIL_MODE: 'console',
    });
    app = createApp(env);
  }, 30_000);

  it('creates a program via Academic Structure and immediately exposes it in Add User lookups with qualification and offerings', async () => {
    const adminCookie = await loginAs(app, 'natnael.ugr-8142-16@aau.edu.et');

    const createRes = await request(app)
      .post('/api/v1/admin/programs')
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        collegeId: cncsId,
        departmentId: infoSciDeptId,
        name: 'BSc in Information Science (Fix 6 Verified)',
        programCode: 'IS-BSC-F6',
        level: 'UNDERGRADUATE',
        modality: 'REGULAR',
        durationYears: 4,
      });

    expect(createRes.status).toBe(201);
    const createdProg = createRes.body.data || createRes.body;
    expect(createdProg.qualificationCode).toBe('BACHELORS');
    createdProgramId = createdProg.programId;

    const lookupsRes = await request(app)
      .get('/api/v1/admin/users/lookups')
      .set('Cookie', adminCookie);

    expect(lookupsRes.status).toBe(200);
    const lookupsBody = lookupsRes.body.data || lookupsRes.body;
    const found = lookupsBody.programs.find(
      (p) => Number(p.programId) === Number(createdProgramId)
    );
    expect(found).toBeTruthy();
    expect(found.collegeId).toBe(cncsId);
    expect(found.departmentId).toBe(infoSciDeptId);
    expect(found.level).toBe('UNDERGRADUATE');
    expect(found.qualificationCode).toBe('BACHELORS');
    expect(found.offerings.length).toBeGreaterThanOrEqual(1);
    expect(found.offerings[0].deliveryModalityCode).toBe('REGULAR');
  });

  it('validates relational integrity on Add User (rejects mismatched level and cross-college department) and creates Emilia cleanly', async () => {
    const adminCookie = await loginAs(app, 'natnael.ugr-8142-16@aau.edu.et');

    // Mismatched study level
    const badLevelRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        roleGroup: 'STUDENT',
        fullName: 'Emilia Student',
        email: 'Emilia.ugr-0074-16@aau.edu.et',
        sendInvite: false,
        studentNumber: 'UGR/0074/16',
        collegeId: cncsId,
        departmentId: infoSciDeptId,
        programId: createdProgramId,
        level: 'GRADUATE',
        yearClass: 4,
      });
    expect(badLevelRes.status).toBe(422);

    // Cross-college department
    const badDeptRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        roleGroup: 'STUDENT',
        fullName: 'Emilia Student',
        email: 'Emilia.ugr-0074-16@aau.edu.et',
        sendInvite: false,
        studentNumber: 'UGR/0074/16',
        collegeId: cncsId,
        departmentId: otherCollegeDeptId,
        programId: createdProgramId,
        level: 'UNDERGRADUATE',
        yearClass: 4,
      });
    expect(badDeptRes.status).toBe(422);

    // Valid creation with sendInvite: false
    const okRes = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        roleGroup: 'STUDENT',
        fullName: 'Emilia Student',
        email: 'Emilia.ugr-0074-16@aau.edu.et',
        sendInvite: false,
        studentNumber: 'UGR/0074/16',
        collegeId: cncsId,
        departmentId: infoSciDeptId,
        programId: createdProgramId,
        level: 'UNDERGRADUATE',
        qualificationCode: 'BACHELORS',
        modality: 'REGULAR',
        deliveryModalityCode: 'REGULAR',
        scheduleCode: 'DAYTIME',
        termCategoryCode: 'REGULAR_SEMESTER',
        yearClass: 4,
      });
    expect(okRes.status).toBe(201);
    const createdUser = okRes.body.data || okRes.body;
    expect(createdUser.status).toBe('ACTIVE');
    expect(createdUser.emailDelivery).toBeNull();
  });

  it('rejects duplicate offices on (college, office type, department, title) for both College Admin and System Admin', async () => {
    const robelCookie = await loginAs(app, 'robel.ugr-4552-16@aau.edu.et');
    const adminCookie = await loginAs(app, 'natnael.ugr-8142-16@aau.edu.et');

    const title = 'Information Science Clearance Desk F6';
    const first = await request(app)
      .post('/api/v1/college/offices')
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        officeTypeId: deptOfficeTypeId,
        departmentId: infoSciDeptId,
        title,
      });
    expect(first.status).toBe(201);

    // Same title (different case/spacing) by College Admin -> 409
    const dupCollege = await request(app)
      .post('/api/v1/college/offices')
      .set('Cookie', robelCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        officeTypeId: deptOfficeTypeId,
        departmentId: infoSciDeptId,
        title: `  ${title.toLowerCase()}  `,
      });
    expect(dupCollege.status).toBe(409);

    // Same title by System Admin -> 409
    const dupAdmin = await request(app)
      .post('/api/v1/admin/offices')
      .set('Cookie', adminCookie)
      .set('X-Requested-With', 'aau-clearance')
      .send({
        collegeId: cncsId,
        officeTypeId: deptOfficeTypeId,
        departmentId: infoSciDeptId,
        title,
      });
    expect(dupAdmin.status).toBe(409);
  });
});
