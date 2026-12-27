import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { ROLE_CODE } from '../../src/config/constants.js';
import { getPool } from '../../src/db/pool.js';
import { runIdempotentMigrations } from '../../src/db/migrations.js';
import { runSeed } from '../../src/seed/run.js';
import { validateMappedUserRows } from '../../src/modules/admin/userImportService.js';
import { isDatabaseAvailable, resetTestDatabase } from '../helpers/dbTestHelper.js';

const dbReady = await isDatabaseAvailable();

async function buildXlsxBuffer(headers, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Import');
  ws.addRow(headers);
  for (const r of rows) {
    ws.addRow(headers.map((h) => (r[h] !== undefined && r[h] !== null ? r[h] : '')));
  }
  const arrayBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

describe.skipIf(!dbReady)('Bulk Import E2E (CSV & XLSX via HTTP API against local MySQL)', () => {
  const pool = getPool();
  let app;
  let sysAdminId;

  beforeAll(async () => {
    await resetTestDatabase();
    await runIdempotentMigrations(pool);
    await runSeed();

    const [[admin]] = await pool.query(
      `SELECT u.user_id
         FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id AND r.role_code = 'ROLE_SYSTEM_ADMIN'
        LIMIT 1`
    );
    sysAdminId = Number(admin.user_id);

    const env = loadEnv({ NODE_ENV: 'test', DEV_LOGIN_ENABLED: 'false' });
    app = createApp(env, {
      sessionMiddleware: (req, _res, next) => {
        req.auth = {
          userId: sysAdminId,
          primaryRoleCode: ROLE_CODE.SYSTEM_ADMIN,
          actingRoleCode: ROLE_CODE.SYSTEM_ADMIN,
          roleCodes: [ROLE_CODE.SYSTEM_ADMIN],
          assignments: [],
        };
        next();
      },
    });
  });

  it('rejects blank program, unknown program, and wrong level/modality in validateMappedUserRows (no silent fallback)', () => {
    const lookups = {
      colleges: [{ collegeId: 1, code: 'CNCS', name: 'Natural Sciences' }],
      programs: [
        {
          programId: 10,
          collegeId: 1,
          departmentId: 100,
          name: 'Information Science',
          level: 'UNDERGRADUATE',
          modality: 'REGULAR',
        },
      ],
      offices: [],
    };
    const mapping = {
      role: 'role',
      fullName: 'full_name',
      email: 'email',
      studentNumber: 'student_id',
      collegeCode: 'college_code',
      program: 'program',
      level: 'level',
      modality: 'modality',
    };
    const res = validateMappedUserRows({
      rawRows: [
        {
          role: 'STUDENT',
          full_name: 'Blank Prog',
          email: 'blank.prog@aau.edu.et',
          student_id: 'UGR/8001/16',
          college_code: 'CNCS',
          program: '',
          level: 'UNDERGRADUATE',
          modality: 'REGULAR',
        },
        {
          role: 'STUDENT',
          full_name: 'Unknown Prog',
          email: 'unknown.prog@aau.edu.et',
          student_id: 'UGR/8002/16',
          college_code: 'CNCS',
          program: 'Astrobiology',
          level: 'UNDERGRADUATE',
          modality: 'REGULAR',
        },
        {
          role: 'STUDENT',
          full_name: 'Wrong Modality',
          email: 'wrong.mod@aau.edu.et',
          student_id: 'UGR/8003/16',
          college_code: 'CNCS',
          program: 'Information Science',
          level: 'UNDERGRADUATE',
          modality: 'EVENING',
        },
        {
          role: 'STUDENT',
          full_name: 'Wrong Level',
          email: 'wrong.lvl@aau.edu.et',
          student_id: 'UGR/8004/16',
          college_code: 'CNCS',
          program: 'Information Science',
          level: 'GRADUATE',
          modality: 'REGULAR',
        },
        {
          role: 'STUDENT',
          full_name: 'Exact Match',
          email: 'exact.match@aau.edu.et',
          student_id: 'UGR/8005/16',
          college_code: 'CNCS',
          program: 'Information Science',
          level: 'UNDERGRADUATE',
          modality: 'REGULAR',
        },
      ],
      mapping,
      actorId: sysAdminId,
      lookups,
    });

    expect(res.summary.errorCount).toBe(4);
    expect(res.summary.validCount).toBe(1);
    expect(res.rows[0].state).toBe('ERROR');
    expect(res.rows[0].errors.join(' ')).toMatch(/Program name is required/i);
    expect(res.rows[1].state).toBe('ERROR');
    expect(res.rows[1].errors.join(' ')).toMatch(/Unknown active program/i);
    expect(res.rows[2].state).toBe('ERROR');
    expect(res.rows[2].errors.join(' ')).toMatch(/does not match level UNDERGRADUATE and modality EVENING/i);
    expect(res.rows[3].state).toBe('ERROR');
    expect(res.rows[3].errors.join(' ')).toMatch(/does not match level GRADUATE and modality REGULAR/i);
    expect(res.rows[4].state).toBe('VALID');
    expect(res.rows[4].normalized.programId).toBe(10);
  });

  it('imports colleges, departments, and programs via CSV and XLSX with validation errors, duplicates, and idempotent re-import', async () => {
    // 1. COLLEGES (CSV: 1 valid, 1 missing campus, 1 duplicate in file)
    const collegesCsv = [
      'code,name_en,campus',
      'TESTCOL,Test College of Computing,4 Kilo',
      'BADCOL,Missing Campus College,',
      'TESTCOL,Duplicate College Row,5 Kilo',
    ].join('\n');

    const colVal = await request(app)
      .post('/api/v1/admin/imports')
      .set('X-Requested-With', 'aau-clearance')
      .field('dataset', 'COLLEGES')
      .attach('file', Buffer.from(collegesCsv, 'utf8'), 'colleges.csv');
    expect(colVal.status).toBe(201);
    expect(colVal.body.validRows).toBe(1);
    expect(colVal.body.errorRows).toBe(2);

    const colCommit = await request(app)
      .post(`/api/v1/admin/imports/${colVal.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance');
    expect(colCommit.status).toBe(200);
    expect(colCommit.body.committed).toBe(1);

    // Re-import college via XLSX with updated campus -> idempotent upsert
    const colXlsx = await buildXlsxBuffer(
      ['code', 'name_en', 'campus'],
      [{ code: 'TESTCOL', name_en: 'Test College of Computing', campus: '6 Kilo' }]
    );
    const colReVal = await request(app)
      .post('/api/v1/admin/imports')
      .set('X-Requested-With', 'aau-clearance')
      .field('dataset', 'COLLEGES')
      .attach('file', colXlsx, 'colleges.xlsx');
    expect(colReVal.status).toBe(201);
    expect(colReVal.body.validRows).toBe(1);
    const colReCommit = await request(app)
      .post(`/api/v1/admin/imports/${colReVal.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance');
    expect(colReCommit.status).toBe(200);

    const [colRows] = await pool.query("SELECT college_id, code, campus FROM college WHERE code = 'TESTCOL'");
    expect(colRows).toHaveLength(1);
    expect(colRows[0].campus).toBe('6 Kilo');
    const testCollegeId = Number(colRows[0].college_id);

    // 2. DEPARTMENTS (CSV: 1 valid, 1 unknown college -> reported in validation!, 1 duplicate in file)
    const deptsCsv = [
      'college_code,name_en',
      'TESTCOL,Data Engineering',
      'NO_SUCH_COL,Ghost Department',
      'TESTCOL,Data Engineering',
    ].join('\n');

    const deptVal = await request(app)
      .post('/api/v1/admin/imports')
      .set('X-Requested-With', 'aau-clearance')
      .field('dataset', 'DEPARTMENTS')
      .attach('file', Buffer.from(deptsCsv, 'utf8'), 'departments.csv');
    expect(deptVal.status).toBe(201);
    expect(deptVal.body.validRows).toBe(1);
    expect(deptVal.body.errorRows).toBe(2);
    expect(deptVal.body.errors.some((e) => /Unknown college code "NO_SUCH_COL"/i.test(e.message))).toBe(true);

    const deptCommit = await request(app)
      .post(`/api/v1/admin/imports/${deptVal.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance');
    expect(deptCommit.status).toBe(200);
    expect(deptCommit.body.committed).toBe(1);

    // Re-import department via XLSX -> idempotent
    const deptXlsx = await buildXlsxBuffer(
      ['college_code', 'name_en'],
      [{ college_code: 'TESTCOL', name_en: 'Data Engineering' }]
    );
    const deptReVal = await request(app)
      .post('/api/v1/admin/imports')
      .set('X-Requested-With', 'aau-clearance')
      .field('dataset', 'DEPARTMENTS')
      .attach('file', deptXlsx, 'departments.xlsx');
    expect(deptReVal.status).toBe(201);
    const deptReCommit = await request(app)
      .post(`/api/v1/admin/imports/${deptReVal.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance');
    expect(deptReCommit.status).toBe(200);

    const [deptRows] = await pool.query(
      "SELECT department_id, name_en FROM department WHERE college_id = ? AND name_en = 'Data Engineering'",
      [testCollegeId]
    );
    expect(deptRows).toHaveLength(1);

    // 3. PROGRAMS (CSV: 1 valid, 1 unknown college, 1 unknown department, 1 intra-file duplicate)
    const progsCsv = [
      'college_code,department_name,name_en,level,modality,track',
      'TESTCOL,Data Engineering,BSc in Data Engineering,UNDERGRADUATE,REGULAR,',
      'NO_SUCH_COL,Data Engineering,Bad College Prog,UNDERGRADUATE,REGULAR,',
      'TESTCOL,Missing Dept,Bad Dept Prog,UNDERGRADUATE,REGULAR,',
      'TESTCOL,Data Engineering,BSc in Data Engineering,UNDERGRADUATE,REGULAR,',
    ].join('\n');

    const progVal = await request(app)
      .post('/api/v1/admin/imports')
      .set('X-Requested-With', 'aau-clearance')
      .field('dataset', 'PROGRAMS')
      .attach('file', Buffer.from(progsCsv, 'utf8'), 'programs.csv');
    expect(progVal.status).toBe(201);
    expect(progVal.body.validRows).toBe(1);
    expect(progVal.body.errorRows).toBe(3);
    expect(progVal.body.errors.some((e) => /Unknown college code "NO_SUCH_COL"/i.test(e.message))).toBe(true);
    expect(progVal.body.errors.some((e) => /Unknown department "Missing Dept"/i.test(e.message))).toBe(true);

    const progCommit = await request(app)
      .post(`/api/v1/admin/imports/${progVal.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance');
    expect(progCommit.status).toBe(200);
    expect(progCommit.body.committed).toBe(1);

    // Re-import existing program + add a second program in one XLSX -> must NOT fail the whole file!
    const progsXlsx = await buildXlsxBuffer(
      ['college_code', 'department_name', 'name_en', 'level', 'modality', 'track'],
      [
        {
          college_code: 'TESTCOL',
          department_name: 'Data Engineering',
          name_en: 'BSc in Data Engineering',
          level: 'UNDERGRADUATE',
          modality: 'REGULAR',
          track: 'Honors',
        },
        {
          college_code: 'TESTCOL',
          department_name: 'Data Engineering',
          name_en: 'MSc in Data Engineering',
          level: 'GRADUATE',
          modality: 'EVENING',
          track: 'Thesis',
        },
      ]
    );
    const progReVal = await request(app)
      .post('/api/v1/admin/imports')
      .set('X-Requested-With', 'aau-clearance')
      .field('dataset', 'PROGRAMS')
      .attach('file', progsXlsx, 'programs.xlsx');
    expect(progReVal.status).toBe(201);
    expect(progReVal.body.validRows).toBe(2);
    expect(progReVal.body.errorRows).toBe(0);

    const progReCommit = await request(app)
      .post(`/api/v1/admin/imports/${progReVal.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance');
    expect(progReCommit.status).toBe(200);
    expect(progReCommit.body.committed).toBe(2);

    const [progRows] = await pool.query(
      'SELECT name_en, level, modality, track FROM program WHERE college_id = ? ORDER BY name_en',
      [testCollegeId]
    );
    expect(progRows).toHaveLength(2);
    expect(progRows[0]).toMatchObject({
      name_en: 'BSc in Data Engineering',
      level: 'UNDERGRADUATE',
      modality: 'REGULAR',
      track: 'Honors',
    });
    expect(progRows[1]).toMatchObject({
      name_en: 'MSc in Data Engineering',
      level: 'GRADUATE',
      modality: 'EVENING',
      track: 'Thesis',
    });
  });

  it('imports students via CSV (/admin/imports) and XLSX (/admin/users/import) with validation, SKIP, and safe UPDATE mode', async () => {
    // A. Data Import (/admin/imports) CSV for STUDENTS: 1 valid + 2 bad (unknown program, wrong modality)
    const stuDataCsv = [
      'student_number,full_name,university_email,college_code,program_name,level,modality,sponsorship_status,academic_status,year_class',
      'UGR/7701/16,Synthetic Student One,synth.stu1@aau.edu.et,TESTCOL,BSc in Data Engineering,UNDERGRADUATE,REGULAR,GOVERNMENT_SPONSORED,ACTIVE,3',
      'UGR/7702/16,Bad Program Student,synth.stu2@aau.edu.et,TESTCOL,Nonexistent Program,UNDERGRADUATE,REGULAR,GOVERNMENT_SPONSORED,ACTIVE,2',
      'UGR/7703/16,Bad Modality Student,synth.stu3@aau.edu.et,TESTCOL,BSc in Data Engineering,UNDERGRADUATE,EVENING,GOVERNMENT_SPONSORED,ACTIVE,2',
    ].join('\n');

    const dataVal = await request(app)
      .post('/api/v1/admin/imports')
      .set('X-Requested-With', 'aau-clearance')
      .field('dataset', 'STUDENTS')
      .attach('file', Buffer.from(stuDataCsv, 'utf8'), 'students.csv');
    expect(dataVal.status).toBe(201);
    expect(dataVal.body.validRows).toBe(1);
    expect(dataVal.body.errorRows).toBe(2);
    expect(dataVal.body.errors.every((e) => /Unknown program/i.test(e.message))).toBe(true);

    const dataCommit = await request(app)
      .post(`/api/v1/admin/imports/${dataVal.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance');
    expect(dataCommit.status).toBe(200);
    expect(dataCommit.body.committed).toBe(1);

    const [[stu1]] = await pool.query(
      `SELECT u.user_id, u.full_name, sp.student_number, sp.college_id, p.name_en AS program_name
         FROM user_account u
         JOIN student_profile sp ON sp.user_id = u.user_id
         JOIN program p ON p.program_id = sp.program_id
        WHERE u.university_email = 'synth.stu1@aau.edu.et'`
    );
    expect(stu1).toBeTruthy();
    expect(stu1.student_number).toBe('UGR/7701/16');
    expect(stu1.program_name).toBe('BSc in Data Engineering');

    // B. User Import (/admin/users/import) XLSX for STUDENTS: 1 new valid + 1 existing + 1 blank program + 1 wrong modality
    const stuXlsx = await buildXlsxBuffer(
      ['role', 'full_name', 'email', 'student_id', 'college_code', 'program', 'level', 'modality', 'year_class'],
      [
        {
          role: 'STUDENT',
          full_name: 'Synthetic Student Two',
          email: 'synth.stu4@aau.edu.et',
          student_id: 'UGR/7704/16',
          college_code: 'TESTCOL',
          program: 'BSc in Data Engineering',
          level: 'UNDERGRADUATE',
          modality: 'REGULAR',
          year_class: 4,
        },
        {
          role: 'STUDENT',
          full_name: 'Synthetic Student One Renamed',
          email: 'synth.stu1@aau.edu.et',
          student_id: 'UGR/7701/16',
          college_code: 'TESTCOL',
          program: 'MSc in Data Engineering',
          level: 'GRADUATE',
          modality: 'EVENING',
          year_class: 1,
        },
        {
          role: 'STUDENT',
          full_name: 'Blank Program Row',
          email: 'synth.blank@aau.edu.et',
          student_id: 'UGR/7705/16',
          college_code: 'TESTCOL',
          program: '',
          level: 'UNDERGRADUATE',
          modality: 'REGULAR',
          year_class: 2,
        },
        {
          role: 'STUDENT',
          full_name: 'Wrong Modality Row',
          email: 'synth.wrongmod@aau.edu.et',
          student_id: 'UGR/7706/16',
          college_code: 'TESTCOL',
          program: 'BSc in Data Engineering',
          level: 'UNDERGRADUATE',
          modality: 'EVENING',
          year_class: 2,
        },
      ]
    );

    const usrVal = await request(app)
      .post('/api/v1/admin/users/import/validate')
      .set('X-Requested-With', 'aau-clearance')
      .attach('file', stuXlsx, 'students.xlsx');
    expect(usrVal.status).toBe(201);
    expect(usrVal.body.summary.validCount).toBe(2);
    expect(usrVal.body.summary.errorCount).toBe(2);

    // Commit in SKIP mode first -> creates stu4, skips existing stu1
    const skipCommit = await request(app)
      .post(`/api/v1/admin/users/import/${usrVal.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance')
      .send({ onExisting: 'SKIP' });
    expect(skipCommit.status).toBe(200);
    expect(skipCommit.body.created).toBe(1);
    expect(skipCommit.body.skipped).toBe(1);
    expect(skipCommit.body.failed).toBe(2);

    // Re-validate and commit in UPDATE mode -> updates stu1 safely (name + program + college_id sync)
    const usrVal2 = await request(app)
      .post('/api/v1/admin/users/import/validate')
      .set('X-Requested-With', 'aau-clearance')
      .attach('file', stuXlsx, 'students-update.xlsx');
    expect(usrVal2.status).toBe(201);
    const updCommit = await request(app)
      .post(`/api/v1/admin/users/import/${usrVal2.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance')
      .send({ onExisting: 'UPDATE' });
    expect(updCommit.status).toBe(200);
    expect(updCommit.body.updated).toBe(2);

    const [[stu1After]] = await pool.query(
      `SELECT u.full_name, sp.level, sp.modality, p.name_en AS program_name
         FROM user_account u
         JOIN student_profile sp ON sp.user_id = u.user_id
         JOIN program p ON p.program_id = sp.program_id
        WHERE u.university_email = 'synth.stu1@aau.edu.et'`
    );
    expect(stu1After.full_name).toBe('Synthetic Student One Renamed');
    expect(stu1After.program_name).toBe('MSc in Data Engineering');
    expect(stu1After.level).toBe('GRADUATE');
    expect(stu1After.modality).toBe('EVENING');
  });

  it('imports officers via CSV and XLSX, and reports unapplied role/office changes honestly in UPDATE mode', async () => {
    // Pick two real active offices in CNCS from seeded local test DB
    const [cncsOffices] = await pool.query(
      `SELECT o.office_id, o.title_en, c.code AS college_code
         FROM office o
         JOIN college c ON c.college_id = o.college_id
        WHERE c.code = 'CNCS' AND o.status = 'ACTIVE'
        ORDER BY o.office_id ASC
        LIMIT 2`
    );
    expect(cncsOffices.length).toBeGreaterThanOrEqual(2);
    const officeA = cncsOffices[0];
    const officeB = cncsOffices[1];

    // 1. Create officer via CSV (1 valid, 1 unknown office, 1 duplicate email)
    const officersCsv = [
      'role,full_name,email,college_code,office_title,phone',
      `OFFICER,Synthetic Officer One,synth.off1@aau.edu.et,${officeA.college_code},"${officeA.title_en}",+251911000111`,
      `OFFICER,Unknown Office Officer,synth.off2@aau.edu.et,${officeA.college_code},Nonexistent Office,+251911000222`,
      `OFFICER,Duplicate Officer,synth.off1@aau.edu.et,${officeA.college_code},"${officeA.title_en}",+251911000333`,
    ].join('\n');

    const offVal = await request(app)
      .post('/api/v1/admin/users/import/validate')
      .set('X-Requested-With', 'aau-clearance')
      .attach('file', Buffer.from(officersCsv, 'utf8'), 'officers.csv');
    expect(offVal.status).toBe(201);
    expect(offVal.body.summary.validCount).toBe(1);
    expect(offVal.body.summary.errorCount).toBe(2);

    const offCommit = await request(app)
      .post(`/api/v1/admin/users/import/${offVal.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance')
      .send({ onExisting: 'SKIP' });
    expect(offCommit.status).toBe(200);
    expect(offCommit.body.created).toBe(1);
    expect(offCommit.body.failed).toBe(2);

    const [[offDb]] = await pool.query(
      `SELECT u.user_id, u.full_name, ra.office_id
         FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
        WHERE u.university_email = 'synth.off1@aau.edu.et'`
    );
    expect(offDb).toBeTruthy();
    expect(Number(offDb.office_id)).toBe(Number(officeA.office_id));

    // 2. UPDATE mode via XLSX:
    //    - Row 1: existing officer with CHANGED office (officeA -> officeB) => MUST NOT silently count as updated!
    //    - Row 2: existing student with CHANGED role (STUDENT -> OFFICER) => MUST NOT silently count as updated!
    const updateXlsx = await buildXlsxBuffer(
      ['role', 'full_name', 'email', 'college_code', 'office_title'],
      [
        {
          role: 'OFFICER',
          full_name: 'Synthetic Officer Moved',
          email: 'synth.off1@aau.edu.et',
          college_code: officeB.college_code,
          office_title: officeB.title_en,
        },
        {
          role: 'OFFICER',
          full_name: 'Student Promoted To Officer',
          email: 'synth.stu1@aau.edu.et',
          college_code: officeA.college_code,
          office_title: officeA.title_en,
        },
      ]
    );

    const updVal = await request(app)
      .post('/api/v1/admin/users/import/validate')
      .set('X-Requested-With', 'aau-clearance')
      .attach('file', updateXlsx, 'officers-update.xlsx');
    expect(updVal.status).toBe(201);
    expect(updVal.body.rows[0].warnings.join(' ')).toMatch(/office change will not be applied/i);
    expect(updVal.body.rows[1].warnings.join(' ')).toMatch(/role change.*will not be applied/i);

    const updCommit = await request(app)
      .post(`/api/v1/admin/users/import/${updVal.body.batchId}/commit`)
      .set('X-Requested-With', 'aau-clearance')
      .send({ onExisting: 'UPDATE' });
    expect(updCommit.status).toBe(200);
    expect(updCommit.body.updated).toBe(0);
    expect(updCommit.body.failed).toBe(2);
    expect(updCommit.body.notApplied).toHaveLength(2);

    // Confirm database rows were NOT partially/silently modified
    const [[offAfter]] = await pool.query(
      `SELECT u.full_name, ra.office_id
         FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
        WHERE u.university_email = 'synth.off1@aau.edu.et'`
    );
    expect(offAfter.full_name).toBe('Synthetic Officer One');
    expect(Number(offAfter.office_id)).toBe(Number(officeA.office_id));

    const [[stuRoleAfter]] = await pool.query(
      `SELECT r.role_code
         FROM user_account u
         JOIN role_assignment ra ON ra.user_id = u.user_id AND ra.status = 'ACTIVE'
         JOIN role r ON r.role_id = ra.role_id
        WHERE u.university_email = 'synth.stu1@aau.edu.et'`
    );
    expect(stuRoleAfter.role_code).toBe(ROLE_CODE.STUDENT);
  });
});
